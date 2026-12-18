import type { TenantUser } from "@/lib/api-route";
import { badRequest, conflict, notFound, serverError } from "@/lib/api-route";
import { logAudit } from "@/lib/audit";
import { notifyFileTransition, sideEffect } from "@/lib/notifications";
import { startWorkflow, findTransitionWorkflow } from "@/lib/approval-engine";
import { loadFile } from "@/lib/folder-access-guards";
import { lockingEcoForFile, ecoLockMessage } from "@/lib/eco-content-lock";
import { nextRevision } from "@/lib/revision";
import { isReopenTransition } from "@/lib/lifecycle-states";
import {
  ecoOnlyRefusal,
  missingReasonMessage,
  reopenRequiresEco,
  transitionNeedsReason,
  withReason,
} from "@/lib/file-reopen";
import type { ScopedDb } from "@/lib/tenant-db";
import { isReviewState, loadLifecycleShape, notifyFileInReview } from "@/lib/file-review-lock";

type FileRow = {
  name: string;
  revision: string;
  lifecycleState: string;
  lifecycleId: string | null;
  isCheckedOut: boolean;
  folderId: string | null;
  createdById: string | null;
};

type TransitionRow = {
  name: string;
  lifecycleId: string;
  requiresApproval: boolean;
  fromState: { name: string };
  toState: { name: string };
  lifecycle: { tenantId: string } | null;
};

export interface TransitionFileInput {
  db: ScopedDb;
  tenantUser: TenantUser;
  fileId: string;
  transitionId: string;
  /**
   * Why. Required when the file leaves the released state or becomes
   * Obsolete (lib/file-reopen.ts); recorded on the audit row and sent to
   * everyone who can see the file.
   */
  reason?: string | null;
  /**
   * The draft ECO this revision is being started for. It stands in for the
   * reason when none is typed, and it is the only way to reopen a released
   * file in a workspace that has turned "reopen only from an ECO" on.
   */
  ecoId?: string | null;
  /** Idempotency-Key from the request, for the approval request it may start. */
  idempotencyKey?: string;
}

/**
 * Move a file to another lifecycle state, through its approval workflow when
 * the transition has one.
 *
 * The body of `POST /api/files/[fileId]/transition`, here so that
 * `POST /api/files/[fileId]/start-revision` runs exactly the same thing
 * instead of a second copy of it.
 *
 * `loadFile` applies the tenant filter, the soft-delete exclusion and the
 * folder ACL (edit). The transition must belong to the caller's tenant and
 * to the file's own lifecycle, and start from the file's current state.
 */
export async function transitionFile({
  db,
  tenantUser,
  fileId,
  transitionId,
  reason: givenReason,
  ecoId,
  idempotencyKey,
}: TransitionFileInput) {
  const file = (await loadFile(db, tenantUser, fileId, "edit")) as FileRow;
  const actorName = tenantUser.fullName ?? tenantUser.email ?? "Unknown user";

  if (file.isCheckedOut) throw conflict("Cannot transition a checked-out file");

  // A change order carrying the file decides its release. Moving it by hand
  // meanwhile — releasing it early, sending it to review, obsoleting it —
  // changed what implement would do, and implement skipped any file it did
  // not find in WIP without saying so.
  const lockingEco = await lockingEcoForFile(tenantUser.tenantId, fileId);
  if (lockingEco) {
    throw conflict(ecoLockMessage(lockingEco, "This file", "moved to another lifecycle state"));
  }

  // lint-conventions-allow: child-table-direct-query — `lifecycle_transitions`
  // has no tenantId; the joined lifecycle's tenant is checked just below.
  const { data: transitionRow } = await db
    .from("lifecycle_transitions")
    .select(
      `
      *,
      fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(name),
      toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(name),
      lifecycle:lifecycles!lifecycle_transitions_lifecycleId_fkey(tenantId)
    `
    )
    .eq("id", transitionId)
    .maybeSingle();
  const transition = transitionRow as TransitionRow | null;
  if (!transition) throw badRequest("Invalid transition");

  // Tenant scoping: a transition's lifecycle must live in the caller's
  // tenant. Without this a user could pass a foreign tenant's
  // transition ID and — because the workflow assignment lookup is
  // keyed on (tenantId, transitionId) and would find nothing — slip
  // straight past the approval gate into direct execution.
  if (!transition.lifecycle || transition.lifecycle.tenantId !== tenantUser.tenantId) {
    throw badRequest("Invalid transition");
  }

  // Lifecycle pinning: a file tied to a specific lifecycle must use
  // that lifecycle's transitions. Otherwise a tenant with multiple
  // lifecycles (or anyone with ADMIN_LIFECYCLE who creates a "loose"
  // lifecycle) lets a user mix transitions across lifecycles to dodge
  // the approval requirement on the file's actual lifecycle.
  if (file.lifecycleId && transition.lifecycleId !== file.lifecycleId) {
    throw badRequest("Transition does not belong to this file's lifecycle");
  }

  if (transition.fromState.name !== file.lifecycleState) {
    throw badRequest("Transition not valid from current state");
  }

  const fromStateName = transition.fromState.name;
  const reopening = isReopenTransition(fromStateName, transition.toState.name);

  // The ECO this revision is being started for, when one was named. It has to
  // be the caller's own tenant's, and still a draft: a submitted ECO's files
  // are locked, so a revision started for it could never be checked in.
  let eco: { id: string; ecoNumber: string; title: string } | null = null;
  if (ecoId) {
    const { data: ecoRow } = await db
      .from("ecos")
      .select("id, ecoNumber, title, status")
      .eq("id", ecoId)
      .is("deletedAt", null)
      .maybeSingle();
    if (!ecoRow) throw notFound("ECO not found");
    if (ecoRow.status !== "DRAFT") {
      throw conflict(
        `${ecoRow.ecoNumber} is no longer a draft, so a revision cannot be started for it. ` +
          `Its files were locked when it was submitted.`
      );
    }
    eco = ecoRow as { id: string; ecoNumber: string; title: string };
  }

  // Leaving the released state, or becoming Obsolete, says why. It used to
  // run the moment the menu item was clicked.
  const reason = givenReason?.trim() || (eco ? `${eco.ecoNumber}: ${eco.title}` : null);
  if (transitionNeedsReason(fromStateName, transition.toState.name) && !reason) {
    throw badRequest(missingReasonMessage(fromStateName, transition.toState.name));
  }

  // A workspace can require that a released file is reopened only on behalf
  // of an ECO. Checked before the workflow gate, so the rule holds whether or
  // not the transition also needs approval.
  if (
    reopening &&
    !eco &&
    (await reopenRequiresEco(
      db.unscoped("tenant settings are read by tenant id, which is the caller's own"),
      tenantUser.tenantId
    ))
  ) {
    throw conflict(ecoOnlyRefusal(file.name));
  }

  // Workflow gate: if a workflow is assigned to this transition, route
  // the request through the engine. An assigned workflow that has been
  // switched off refuses rather than letting the transition run unapproved
  // (AUD-003 CHG-5), and so does a transition marked "Requires approval"
  // with no workflow at all. Only a transition with neither fires directly.
  const assigned = await findTransitionWorkflow({
    tenantId: tenantUser.tenantId,
    transitionId,
  });
  if (assigned && !assigned.isActive) {
    throw conflict(workflowSwitchedOff(transition.name, assigned.name));
  }
  const workflow = assigned;

  if (workflow) {
    // Idempotency-Key (RFC draft) — clients send the same key on
    // retries so a network blip can't create a second approval
    // request. Engine de-dupes via a unique index on
    // (tenantId, clientRequestKey).
    const result = await startWorkflow({
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      userFullName: actorName,
      workflowId: workflow.id,
      type: "FILE_TRANSITION",
      entityType: "file",
      entityId: fileId,
      transitionId,
      title: `${transition.name}: ${file.name}`,
      // The reason rides in the description: the approvers read it, and
      // lib/approvals/completion.ts puts it on the audit row when the
      // transition lands.
      description: withReason(
        `Transition "${file.name}" from ${transition.fromState.name} to ${transition.toState.name}`,
        transitionNeedsReason(fromStateName, transition.toState.name) ? reason : null
      ),
      clientRequestKey: idempotencyKey,
    });

    if (!result.success) throw badRequest(result.error ?? "Could not start the approval");
    return result;
  }

  if (transition.requiresApproval) throw conflict(gatedWithoutWorkflow(transition.name));

  // No workflow — execute immediately
  const toStateName = transition.toState.name;
  const updateData: Record<string, unknown> = {
    lifecycleState: toStateName,
    updatedAt: new Date().toISOString(),
  };

  let nextRevisionLetter: string | null = null;
  if (toStateName === "Released") updateData.isFrozen = true;
  if (reopening) {
    // Reopening a released file is for its next revision. Refuse rather
    // than guess when the current revision is not sequenceable: the old
    // `charCodeAt(0) + 1` silently turned Z into "[" and R2 into "S",
    // corrupting the field a release is identified by.
    const next = nextRevision(file.revision);
    if (!next) {
      throw conflict(
        // There is no "set it by hand" for a released file: a revision can be
        // corrected only before a first release (PUT …/revision), and a
        // starting revision is checked on upload, so this is a file from
        // before that check.
        `Cannot work out the revision after "${file.revision}": it is not letters (A, B, C), ` +
          `a number, or a prefixed number (R1, R2). A released file's revision cannot be ` +
          `edited, so this one needs correcting by support before it can be reopened.`
      );
    }
    // The letter itself moves at the first check-in, when there is something
    // new for it to describe (lib/file-revision.ts). Until then the file
    // holds exactly what was released, and the reopen can be cancelled.
    updateData.isFrozen = false;
    nextRevisionLetter = next.next;
  }
  if (toStateName === "Obsolete") updateData.isFrozen = true;

  // Refuse before the audit row and the notification. A transition that
  // reports success without moving the file leaves everyone downstream —
  // the timeline, the notification, the frozen flag a release depends on —
  // describing a state the file is not in.
  const { error: transitionError } = await db.from("files").update(updateData).eq("id", fileId);
  if (transitionError) {
    throw serverError(`Could not move the file to ${toStateName}.`, transitionError);
  }

  await logAudit({
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    action: "file.transition",
    entityType: "file",
    entityId: fileId,
    details: {
      name: file.name,
      from: transition.fromState.name,
      to: transition.toState.name,
      transition: transition.name,
      // Why, and for a reopen which revision it left and which it started.
      // The file's History reads these (lib/record-history-text.ts).
      ...(reason && transitionNeedsReason(fromStateName, toStateName) ? { reason } : {}),
      ...(reopening ? { fromRevision: file.revision, toRevision: nextRevisionLetter } : {}),
      ...(eco ? { ecoId: eco.id, ecoNumber: eco.ecoNumber } : {}),
    },
  });

  await sideEffect(
    notifyFileTransition({
      tenantId: tenantUser.tenantId,
      fileId,
      fileName: file.name,
      folderId: file.folderId ?? null,
      toStateName,
      actorId: tenantUser.id,
      actorFullName: actorName,
      createdById: file.createdById ?? null,
      reason,
      ...(reopening
        ? { reopened: { releasedRevision: file.revision, nextRevision: nextRevisionLetter } }
        : {}),
    }),
    `notify about transition of file ${fileId} to ${toStateName}`
  );

  // A file that has just arrived in review: the people who can release it
  // are told it is waiting. It used to sit there until someone noticed.
  if (file.lifecycleId) {
    await sideEffect(
      (async () => {
        const shape = await loadLifecycleShape(file.lifecycleId!);
        if (!isReviewState(toStateName, shape)) return;
        await notifyFileInReview({
          tenantId: tenantUser.tenantId,
          fileId,
          fileName: file.name,
          state: toStateName,
          shape,
          actorId: tenantUser.id,
          actorFullName: actorName,
        });
      })(),
      `notify reviewers that file ${fileId} is in ${toStateName}`
    );
  }

  return { success: true, newState: transition.toState.name };
}

/**
 * The transition that reopens a released file in this file's lifecycle:
 * out of Released, into work in progress. Null when the lifecycle has none.
 */
export async function findReopenTransition(
  db: ScopedDb,
  lifecycleId: string | null
): Promise<string | null> {
  if (!lifecycleId) return null;
  // lint-conventions-allow: child-table-direct-query — `lifecycle_transitions`
  // has no tenantId; `lifecycleId` comes from a file the caller loaded through
  // the scoped client, and `transitionFile` checks the lifecycle's tenant.
  const { data } = await db
    .from("lifecycle_transitions")
    .select(
      "id, fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(name), toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(name)"
    )
    .eq("lifecycleId", lifecycleId)
    .limit(100);
  const rows = (data ?? []) as unknown as {
    id: string;
    fromState: { name: string } | null;
    toState: { name: string } | null;
  }[];
  const reopen = rows.find(
    (t) => t.fromState && t.toState && isReopenTransition(t.fromState.name, t.toState.name)
  );
  return reopen?.id ?? null;
}

/** A transition whose assigned workflow has been deactivated or archived. */
export function workflowSwitchedOff(transitionName: string, workflowName: string): string {
  return (
    `"${transitionName}" needs approval through "${workflowName}", which is switched off, ` +
    `so it cannot run. Someone who manages workflows can turn it back on, or remove it ` +
    `from this transition under Admin, Workflows.`
  );
}

/** A transition marked "Requires approval" with no workflow assigned. */
export function gatedWithoutWorkflow(transitionName: string): string {
  return (
    `"${transitionName}" needs approval, but no active approval workflow is assigned to it, ` +
    `so it cannot run. Someone who manages workflows can assign one under Admin, Workflows.`
  );
}
