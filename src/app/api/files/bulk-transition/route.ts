import { withTenant, badRequest, conflict } from "@/lib/api-route";
import { gatedWithoutWorkflow, workflowSwitchedOff } from "@/lib/file-transition";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { findTransitionWorkflow } from "@/lib/approval-engine";
import { z, nonEmptyString, optionalString } from "@/lib/validation";
import { canEditFolder, canViewFolder, getFolderAccessScope } from "@/lib/folder-access";
import { nextRevision } from "@/lib/revision";
import { lockingEcoForFile } from "@/lib/eco-content-lock";
import { notifyFileTransition, sideEffect } from "@/lib/notifications";
import { isObsoleteState, isReopenTransition } from "@/lib/lifecycle-states";
import { missingReasonMessage, reopenRequiresEco, transitionNeedsReason } from "@/lib/file-reopen";

const BulkTransitionSchema = z.object({
  fileIds: z.array(nonEmptyString).min(1, "At least one fileId is required"),
  transitionId: nonEmptyString,
  /**
   * Why, for every file in the batch. Required when the transition takes
   * files out of the released state or makes them Obsolete, exactly as on the
   * single-file route (lib/file-reopen.ts).
   */
  reason: optionalString,
});

type TransitionRow = {
  name: string;
  lifecycleId: string;
  requiresApproval: boolean;
  fromState: { name: string };
  toState: { name: string };
  lifecycle: { tenantId: string } | null;
};

type FileRow = {
  name: string;
  folderId: string;
  revision: string;
  lifecycleId: string | null;
  lifecycleState: string;
  isCheckedOut: boolean;
  createdById: string | null;
};

/**
 * POST /api/files/bulk-transition: move many files through one lifecycle
 * transition, reporting each file that could not move and why.
 *
 * Only for transitions without an approval workflow: each gated file needs
 * its own request. Whether a workflow applies is asked of the approval
 * engine, the same question the single-file route asks. This used to read
 * the assignment table itself, which also counted a deactivated workflow, so
 * the two routes could disagree about the same transition.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_TRANSITION, body: BulkTransitionSchema },
  async ({ db, tenantUser, body }) => {
    const { fileIds, transitionId } = body;
    const scope = await getFolderAccessScope(tenantUser);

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

    // Tenant scoping: see /api/files/[fileId]/transition for the
    // rationale. Without this, a foreign-tenant transition slips past
    // the workflow gate (no assignment matches in this tenant) into
    // direct bulk execution.
    if (!transition.lifecycle || transition.lifecycle.tenantId !== tenantUser.tenantId) {
      throw badRequest("Invalid transition");
    }

    // Workflow-gated transitions can't be bulk-applied — every file
    // needs its own approval request, so route the user through the
    // single-file flow instead.
    // An assigned workflow that is switched off refuses too, rather than
    // letting the whole batch through unapproved (AUD-003 CHG-5).
    const workflow = await findTransitionWorkflow({ tenantId: tenantUser.tenantId, transitionId });
    if (workflow && !workflow.isActive) {
      throw conflict(workflowSwitchedOff(transition.name, workflow.name));
    }
    if (workflow) {
      throw badRequest("This transition requires approval. Transition files individually.");
    }
    if (transition.requiresApproval) throw conflict(gatedWithoutWorkflow(transition.name));

    // The same two rules the single-file route applies, asked once for the
    // batch: a reason for leaving the released state or becoming Obsolete, and
    // the workspace's "reopen only from an ECO" setting. This is the third
    // place a reopen runs; change-control.md records what a missed one cost.
    const fromStateName = transition.fromState.name;
    const toStateName = transition.toState.name;
    const reopening = isReopenTransition(fromStateName, toStateName);
    const needsReason = transitionNeedsReason(fromStateName, toStateName);
    const reason = body.reason?.trim() || null;
    if (needsReason && !reason) {
      throw badRequest(missingReasonMessage(fromStateName, toStateName));
    }
    if (
      reopening &&
      (await reopenRequiresEco(
        db.unscoped("tenant settings are read by tenant id, which is the caller's own"),
        tenantUser.tenantId
      ))
    ) {
      throw conflict(
        "This workspace reopens released files only from an ECO, so they cannot be reopened in " +
          "bulk. Open the ECO that changes each file and use Start revision there."
      );
    }
    const actorName = tenantUser.fullName ?? tenantUser.email ?? "Unknown user";

    const now = new Date().toISOString();
    let transitioned = 0;
    const errors: string[] = [];

    for (const fileId of fileIds) {
      // Through the scoped client: another tenant's file is "not found",
      // exactly like an id that does not exist.
      const { data: fileRow } = await db
        .from("files")
        .select("*")
        .eq("id", fileId)
        .is("deletedAt", null)
        .maybeSingle();
      const file = fileRow as FileRow | null;
      if (!file) {
        errors.push(`File ${fileId}: not found`);
        continue;
      }
      // Folder ACL — silently skip files the user can't see, so bulk
      // operations from a privileged route can't be used to probe for
      // the existence of restricted files.
      if (!canViewFolder(scope, file.folderId)) {
        errors.push(`File ${fileId}: not found`);
        continue;
      }
      if (!canEditFolder(scope, file.folderId)) {
        errors.push(`${file.name}: no edit access`);
        continue;
      }
      // Lifecycle pinning — see /api/files/[fileId]/transition. A file
      // pinned to a specific lifecycle must use that lifecycle's
      // transitions, not another lifecycle's same-named one.
      if (file.lifecycleId && transition.lifecycleId !== file.lifecycleId) {
        errors.push(`${file.name}: transition does not belong to this file's lifecycle`);
        continue;
      }
      if (file.lifecycleState !== transition.fromState.name) {
        errors.push(`${file.name}: not in ${transition.fromState.name} state`);
        continue;
      }
      if (file.isCheckedOut) {
        errors.push(`${file.name}: checked out`);
        continue;
      }
      // See files/[fileId]/transition: a change order carrying the file
      // decides its release.
      const lockingEco = await lockingEcoForFile(tenantUser.tenantId, fileId);
      if (lockingEco) {
        errors.push(`${file.name}: on ${lockingEco.ecoNumber}, which will release it`);
        continue;
      }

      const updateData: Record<string, unknown> = {
        lifecycleState: transition.toState.name,
        updatedAt: now,
      };

      let nextRevisionLetter: string | null = null;
      if (transition.toState.name === "Released") updateData.isFrozen = true;
      if (reopening) {
        // The third path to reopening a released file, and the third copy of
        // the arithmetic `src/lib/revision.ts` replaced. `charCodeAt(0) + 1`
        // turns Z into "[" and R2 into "S" — a wrong value written into the
        // field a release is identified by. Skip the file rather than guess;
        // this loop already reports per-file reasons.
        const next = nextRevision(file.revision);
        if (!next) {
          errors.push(
            `${file.name}: cannot work out the revision after "${file.revision}", so it cannot be reopened`
          );
          continue;
        }
        // The letter moves at the first check-in, not here: until then the
        // file holds exactly what was released (lib/file-revision.ts).
        updateData.isFrozen = false;
        nextRevisionLetter = next.next;
      }
      if (transition.toState.name === "Obsolete") updateData.isFrozen = true;

      // Per-file, like every other refusal in this loop — one file that will
      // not move must not stop the rest, and must not be counted as moved.
      const { error: transitionError } = await db.from("files").update(updateData).eq("id", fileId);
      if (transitionError) {
        errors.push(`${file.name}: ${transitionError.message}`);
        continue;
      }

      await logAudit({
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        action: "file.bulk_transition",
        entityType: "file",
        entityId: fileId,
        details: {
          name: file.name,
          from: transition.fromState.name,
          to: transition.toState.name,
          ...(needsReason && reason ? { reason } : {}),
          ...(reopening ? { fromRevision: file.revision, toRevision: nextRevisionLetter } : {}),
        },
      });

      // A reopen or an obsolete is news for everyone who can see the file,
      // however it was done. (Other bulk transitions send nothing, as before.)
      if (reopening || isObsoleteState(toStateName)) {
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
          `notify about bulk transition of file ${fileId} to ${toStateName}`
        );
      }

      transitioned++;
    }

    return { success: true, transitioned, errors, newState: transition.toState.name };
  }
);
