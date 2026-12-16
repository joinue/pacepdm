import { withTenant, badRequest, conflict, serverError } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { logAudit } from "@/lib/audit";
import { notifyFileTransition, sideEffect } from "@/lib/notifications";
import { startWorkflow, findWorkflowForTrigger } from "@/lib/approval-engine";
import { z, uuid, nonEmptyString } from "@/lib/validation";
import { loadFile } from "@/lib/folder-access-guards";
import { lockingEcoForFile, ecoLockMessage } from "@/lib/eco-content-lock";
import { nextRevision } from "@/lib/revision";

const ParamsSchema = z.object({ fileId: uuid });
const TransitionSchema = z.object({ transitionId: nonEmptyString });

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
  fromState: { name: string };
  toState: { name: string };
  lifecycle: { tenantId: string } | null;
};

/**
 * POST /api/files/[fileId]/transition: move a file to another lifecycle
 * state, through its approval workflow when the transition has one.
 *
 * `loadFile` applies the tenant filter, the soft-delete exclusion and the
 * folder ACL (edit). The transition must belong to the caller's tenant and
 * to the file's own lifecycle, and start from the file's current state.
 */
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_TRANSITION, params: ParamsSchema, body: TransitionSchema },
  async ({ db, tenantUser, params, body, request }) => {
    const { fileId } = params;
    const { transitionId } = body;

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

    // Workflow gate: if a workflow is assigned to this transition, route
    // the request through the engine. Otherwise the transition fires
    // directly. Every requiresApproval=true transition gets a default
    // workflow on tenant creation (see /api/tenants/route.ts) so the
    // "no workflow on a gated transition" case is essentially extinct.
    const workflow = await findWorkflowForTrigger({
      tenantId: tenantUser.tenantId,
      transitionId,
    });

    if (workflow) {
      // Idempotency-Key (RFC draft) — clients send the same key on
      // retries so a network blip can't create a second approval
      // request. Engine de-dupes via a unique index on
      // (tenantId, clientRequestKey).
      const idempotencyKey = request.headers.get("idempotency-key") || undefined;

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
        description: `Transition "${file.name}" from ${transition.fromState.name} to ${transition.toState.name}`,
        clientRequestKey: idempotencyKey,
      });

      if (!result.success) throw badRequest(result.error ?? "Could not start the approval");
      return result;
    }

    // No workflow — execute immediately
    const toStateName = transition.toState.name;
    const updateData: Record<string, unknown> = {
      lifecycleState: toStateName,
      updatedAt: new Date().toISOString(),
    };

    if (toStateName === "Released") updateData.isFrozen = true;
    if (transition.fromState.name === "Released" && toStateName === "WIP") {
      // Reopening a released file starts the next revision. Refuse rather
      // than guess when the current revision is not sequenceable: the old
      // `charCodeAt(0) + 1` silently turned Z into "[" and R2 into "S",
      // corrupting the field a release is identified by.
      const next = nextRevision(file.revision);
      if (!next) {
        throw conflict(
          `Cannot work out the revision after "${file.revision}". ` +
            `Set the next revision on the file by hand, then reopen it.`
        );
      }
      updateData.revision = next.next;
      updateData.isFrozen = false;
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
      }),
      `notify about transition of file ${fileId} to ${toStateName}`
    );

    return { success: true, newState: transition.toState.name };
  }
);
