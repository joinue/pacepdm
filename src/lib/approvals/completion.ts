/**
 * Applying what a completed request decides: the file's lifecycle transition,
 * or the ECO's status. Also who is told when that does not land.
 *
 * Part of the approval engine. Import from "@/lib/approval-engine", which is
 * the engine's public surface; this file is one of its internals.
 */

import { reasonFrom, transitionNeedsReason } from "@/lib/file-reopen";
import { isReopenTransition } from "@/lib/lifecycle-states";
import { getServiceClient } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { notifyFileTransition, notifyPermissionHolders } from "@/lib/notifications";
import { PERMISSIONS } from "@/lib/permissions";
import { nextRevision } from "@/lib/revision";
import {
  ECO_STATUS_LABELS,
  ECO_STATUSES_AWAITING_APPROVAL,
  ecoAwaitsApproval,
} from "@/lib/status-flows";

/**
 * What became of the outcome a completed request was meant to apply.
 *
 * `skipped` and `failed` both mean the file or the ECO did not move, and both
 * reach the approver as a warning and the requester as a notification. They
 * differ in who else needs to know:
 *
 *   skipped — a precondition refused it, on purpose. The file is checked out,
 *             or the ECO has moved on. The requester can put it right.
 *   failed  — something that should have worked did not: a read or a write
 *             returned an error, or the transition is gone. Nobody involved
 *             can fix that, so settings admins are told (`alertOutcomeFailed`).
 */
type Outcome =
  | { applied: true; note: string | null }
  | { applied: false; kind: "skipped" | "failed"; reason: string };

const skipped = (reason: string): Outcome => ({ applied: false, kind: "skipped", reason });
const failed = (reason: string): Outcome => ({ applied: false, kind: "failed", reason });

/**
 * The outcome as the one string the decision response and the completion
 * audit row carry (`warning`, `effectNotApplied`): why it did not land, or a
 * note about how it did.
 */
export function outcomeWarning(outcome: Outcome): string | null {
  return outcome.applied ? outcome.note : outcome.reason;
}

/**
 * Tell the people who run the approval setup that an outcome failed.
 *
 * Only for `failed`. A `skipped` outcome is the engine working as intended and
 * the requester has already been told what to do about it.
 */
export async function alertOutcomeFailed(
  outcome: Outcome,
  context: {
    request: { title: string };
    requestId: string;
    status: "APPROVED" | "REJECTED";
    tenantId: string;
  }
) {
  if (outcome.applied || outcome.kind !== "failed") return;
  await notifyPermissionHolders({
    tenantId: context.tenantId,
    permission: PERMISSIONS.ADMIN_SETTINGS,
    title: "Approval outcome not applied",
    message:
      `"${context.request.title}" was ${context.status.toLowerCase()}, but the outcome did ` +
      `not take effect. ${outcome.reason}`,
    type: "approval",
    link: "/approvals",
    refId: context.requestId,
  });
}

/**
 * Apply what the decision actually decides — the file transition, or the ECO
 * status.
 *
 * The caller surfaces anything short of `applied` as a `warning` rather than
 * an error, because by this point the approval itself is genuinely complete
 * and telling the approver their approval failed would be false. What is not
 * complete is the effect, and that is worth saying out loud: an approved
 * request whose file never moved looks, from every screen, exactly like one
 * that did.
 */
export async function handleRequestCompletion(
  request: {
    entityType: string;
    entityId: string;
    transitionId: string | null;
    requestedById?: string | null;
    /** Carries the reason given for a reopen or an obsolete (lib/file-reopen.ts). */
    description?: string | null;
  },
  status: "APPROVED" | "REJECTED",
  tenantId: string,
  userId: string
): Promise<Outcome> {
  const db = getServiceClient();
  const now = new Date().toISOString();
  let revisionNote: string | null = null;

  if (status === "APPROVED" && request.entityType === "file" && request.transitionId) {
    const { data: transition, error: transitionError } = await db
      .from("lifecycle_transitions")
      .select(
        "*, toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(name), fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(name)"
      )
      .eq("id", request.transitionId)
      .maybeSingle();

    // This used to fall straight through: a failed read, or a transition
    // deleted while the request was pending, skipped the whole block and
    // reported success. The request was approved, the file never moved, and
    // nothing anywhere said so.
    if (transitionError) {
      return failed(
        `The request was approved, but the file was not moved: its lifecycle transition ` +
          `could not be read (${transitionError.message}).`
      );
    }
    if (!transition) {
      return failed(
        `The request was approved, but the file was not moved: the lifecycle transition it ` +
          `was requested for no longer exists.`
      );
    }

    const updateData: Record<string, unknown> = {
      lifecycleState: transition.toState.name,
      updatedAt: now,
    };

    // Pull the file up-front so we have name + createdById for the
    // transition notification below, revision for the optional revision
    // bump on Released→WIP — and the state it is in *now*, which is not
    // necessarily the state it was in when approval was requested.
    const { data: file, error: fileError } = await db
      .from("files")
      .select(
        "name, revision, createdById, folderId, lifecycleState, isCheckedOut, deletedAt, checkedOutBy:tenant_users!files_checkedOutById_fkey(fullName)"
      )
      .eq("id", request.entityId)
      .eq("tenantId", tenantId)
      .maybeSingle();

    // Approval can take days, and nothing stops the file moving meanwhile.
    // The transition route refuses a checked-out file and a file not in the
    // transition's from-state; this path applied it regardless. Releasing a
    // checked-out file froze it with the lock still held, which nobody could
    // then check in. The approval stands; the move does not.
    if (fileError) {
      return failed(
        `The request was approved, but the file was not moved to ${transition.toState.name}: ` +
          `it could not be read (${fileError.message}).`
      );
    }
    const blocked = fileTransitionBlocker(file, transition.fromState.name);
    if (!file || blocked) {
      return skipped(
        `The request was approved, but the file was not moved to ${transition.toState.name}: ${blocked}`
      );
    }

    // The reason was asked for when the approval was requested, and rode here
    // in the request's description. This is one of three places a file leaves
    // the released state, and all three record why and tell the same people.
    const reopening = isReopenTransition(transition.fromState.name, transition.toState.name);
    const reason = transitionNeedsReason(transition.fromState.name, transition.toState.name)
      ? reasonFrom(request.description)
      : null;
    let nextRevisionLetter: string | null = null;

    if (transition.toState.name === "Released") updateData.isFrozen = true;
    if (reopening) {
      // This is the second path to reopening a released file, and it had
      // been left on the arithmetic `src/lib/revision.ts` exists to
      // replace: `charCodeAt(0) + 1` turns Z into "[" and R2 into "S",
      // writing a wrong value into the field a release is identified by.
      // The direct route (files/[fileId]/transition) was fixed; this one,
      // reached when the same transition requires approval, was not.
      //
      // It cannot refuse the way the route does — the approval has already
      // happened and there is nothing left to decline. So it leaves the
      // revision alone and says so, which is recoverable by hand. Guessing
      // is not.
      if (file?.revision) {
        const next = nextRevision(file.revision);
        if (next) {
          // Named for the record and the notice. The letter itself moves at
          // the first check-in (lib/file-revision.ts).
          nextRevisionLetter = next.next;
        } else {
          revisionNote =
            `The file was reopened, but "${file.revision}" is not a revision the sequence ` +
            `can continue from, so its next check-in will stay at that revision.`;
        }
      }
      updateData.isFrozen = false;
    }
    if (transition.toState.name === "Obsolete") updateData.isFrozen = true;

    // Conditional on the same three facts just checked, so a check-out or
    // a direct transition landing between the read and this write is not
    // overwritten.
    const { data: moved, error: moveError } = await db
      .from("files")
      .update(updateData)
      .eq("id", request.entityId)
      .eq("tenantId", tenantId)
      .eq("lifecycleState", transition.fromState.name)
      .eq("isCheckedOut", false)
      .is("deletedAt", null)
      .select("id")
      .maybeSingle();
    if (moveError) {
      return failed(
        `The request was approved, but the file did not move to ${transition.toState.name}: ${moveError.message}`
      );
    }
    if (!moved) {
      return skipped(
        `The request was approved, but ${file.name} changed while the approval was being ` +
          `applied, so it was not moved to ${transition.toState.name}. Check the file, then ` +
          `request the transition again.`
      );
    }

    if (file) {
      // Use the actor's display name from the completion context — the
      // decider — since they're the one who pushed the state forward.
      const { data: actor } = await db
        .from("tenant_users")
        .select("fullName")
        .eq("id", userId)
        .single();
      // The requester is told "Approval Complete" for this same event; a
      // second row saying the file moved is the same news twice.
      await notifyFileTransition({
        tenantId,
        fileId: request.entityId,
        fileName: file.name,
        folderId: file.folderId ?? null,
        toStateName: transition.toState.name,
        actorId: userId,
        actorFullName: actor?.fullName || "A reviewer",
        createdById: file.createdById ?? null,
        excludeUserIds: request.requestedById ? [request.requestedById] : [],
        reason,
        ...(reopening
          ? {
              reopened: {
                releasedRevision: file.revision ?? null,
                nextRevision: nextRevisionLetter,
              },
            }
          : {}),
      });
    }

    await logAudit({
      tenantId,
      userId,
      action: "file.transition.approved",
      entityType: "file",
      entityId: request.entityId,
      // The record's name travels with the row, so the audit log can name it
      // after the file is gone.
      details: {
        name: file?.name ?? null,
        from: transition.fromState.name,
        newState: transition.toState.name,
        transition: transition.name,
        ...(reason ? { reason } : {}),
        ...(reopening
          ? { fromRevision: file?.revision ?? null, toRevision: nextRevisionLetter }
          : {}),
      },
    });
  }

  if (request.entityType === "eco") {
    const outcome = status.toLowerCase();
    const { data: eco, error: readError } = await db
      .from("ecos")
      .select("ecoNumber, status, deletedAt")
      .eq("id", request.entityId)
      .eq("tenantId", tenantId)
      .maybeSingle();
    if (readError) {
      return failed(
        `The request was ${outcome}, but the ECO could not be read to apply it: ${readError.message}`
      );
    }
    if (!eco || eco.deletedAt) {
      return skipped(
        `The request was ${outcome}, but the ECO no longer exists, so no status was changed.`
      );
    }

    // Only an ECO still waiting on this approval takes its outcome. Anything
    // else means the ECO moved on without it, and writing the outcome anyway
    // is how a late rejection turned an implemented ECO back into REJECTED.
    if (!ecoAwaitsApproval(eco.status)) {
      return skipped(
        `The request was ${outcome}, but ${eco.ecoNumber} is now ` +
          `${ECO_STATUS_LABELS[eco.status] ?? eco.status}, so its status was left as it is.`
      );
    }

    const { data: updated, error: ecoError } = await db
      .from("ecos")
      .update({ status: status === "APPROVED" ? "APPROVED" : "REJECTED", updatedAt: now })
      .eq("id", request.entityId)
      .eq("tenantId", tenantId)
      .in("status", [...ECO_STATUSES_AWAITING_APPROVAL])
      .select("id")
      .maybeSingle();
    if (ecoError) {
      return failed(
        `The request was ${outcome}, but the ECO's status did not change: ${ecoError.message}`
      );
    }
    if (!updated) {
      return skipped(
        `The request was ${outcome}, but ${eco.ecoNumber} changed status while the approval ` +
          `was being applied, so its status was left as it is.`
      );
    }
  }

  return { applied: true, note: revisionNote };
}

/**
 * Why an approved file transition cannot be applied to the file as it stands,
 * or null when it can. Mirrors the refusals in `files/[fileId]/transition`.
 */
function fileTransitionBlocker(
  file: {
    name: string;
    lifecycleState: string;
    isCheckedOut: boolean;
    deletedAt: string | null;
    checkedOutBy?: { fullName: string | null } | { fullName: string | null }[] | null;
  } | null,
  fromStateName: string
): string | null {
  if (!file) return "the file no longer exists.";
  if (file.deletedAt) return `${file.name} was deleted while awaiting approval.`;
  if (file.isCheckedOut) {
    const holder = Array.isArray(file.checkedOutBy) ? file.checkedOutBy[0] : file.checkedOutBy;
    return (
      `${file.name} is checked out${holder?.fullName ? ` by ${holder.fullName}` : ""}. ` +
      `Once it is checked in, request the transition again.`
    );
  }
  if (file.lifecycleState !== fromStateName) {
    return (
      `${file.name} changed state to ${file.lifecycleState} while awaiting approval, ` +
      `and this transition starts from ${fromStateName}.`
    );
  }
  return null;
}
