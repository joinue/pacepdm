import { getServiceClient } from "@/lib/db";
import { isObsoleteState, isReleasedState } from "@/lib/lifecycle-states";
import { notifyApprovalGroupMembers, notifyPermissionHolders } from "@/lib/notifications";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * A file "in review" is waiting for the move that releases it.
 *
 * It was a label and nothing else: the file could still be checked out and
 * changed while someone was reviewing it, so what was looked at and what was
 * then released could differ, and nobody was told it was waiting. A file in a
 * review state cannot be checked out, given a new version or restored; it is
 * sent back to work in progress first. And the people who can release it are
 * told when it arrives.
 *
 * A workspace names its own states, so "review" is read from the lifecycle's
 * shape, not from a name: a state that is not where files start, and from
 * which one move releases the file. In the seeded lifecycle that is "In
 * Review". A lifecycle that releases straight from its starting state has no
 * review state, and nothing here applies to it.
 */
export interface LifecycleShape {
  states: { name: string; isInitial: boolean }[];
  transitions: { id: string; from: string; to: string }[];
}

export function isReviewState(state: string, shape: LifecycleShape): boolean {
  if (isReleasedState(state) || isObsoleteState(state)) return false;
  if (shape.states.find((s) => s.name === state)?.isInitial) return false;
  return shape.transitions.some((t) => t.from === state && isReleasedState(t.to));
}

/** The moves out of `state` that release the file. */
export function releasingTransitions(state: string, shape: LifecycleShape): string[] {
  return shape.transitions
    .filter((t) => t.from === state && isReleasedState(t.to))
    .map((t) => t.id);
}

export async function loadLifecycleShape(lifecycleId: string): Promise<LifecycleShape> {
  const db = getServiceClient();
  const [states, transitions] = await Promise.all([
    db.from("lifecycle_states").select("name, isInitial").eq("lifecycleId", lifecycleId).limit(100),
    db
      .from("lifecycle_transitions")
      .select(
        "id, fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(name), toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(name)"
      )
      .eq("lifecycleId", lifecycleId)
      .limit(200),
  ]);
  // Failing open would let a file in review be changed, which is the thing
  // this exists to stop.
  if (states.error || transitions.error) {
    throw new Error(
      `Could not read the file's lifecycle: ${(states.error ?? transitions.error)!.message}`
    );
  }
  return {
    states: ((states.data ?? []) as { name: string; isInitial: boolean | null }[]).map((s) => ({
      name: s.name,
      isInitial: s.isInitial === true,
    })),
    transitions: (
      (transitions.data ?? []) as unknown as {
        id: string;
        fromState: { name: string } | null;
        toState: { name: string } | null;
      }[]
    )
      .filter((t) => t.fromState && t.toState)
      .map((t) => ({ id: t.id, from: t.fromState!.name, to: t.toState!.name })),
  };
}

/**
 * Why this file's content may not change right now because it is in review,
 * or null. `action` follows "cannot be": "checked out", "given a new version".
 */
export async function reviewStateRefusal(
  file: { name: string; lifecycleId?: string | null; lifecycleState: string },
  action: string
): Promise<string | null> {
  if (!file.lifecycleId) return null;
  const shape = await loadLifecycleShape(file.lifecycleId);
  if (!isReviewState(file.lifecycleState, shape)) return null;
  return (
    `${file.name} is ${file.lifecycleState}, waiting to be released, so it cannot be ${action}. ` +
    `Send it back to work in progress first, then change it.`
  );
}

/**
 * Tell the people who can release a file that it has arrived in review.
 *
 * If the releasing move goes through an approval workflow, that is its first
 * step's group. Otherwise it is whoever may change a file's state. The person
 * who sent it is left out.
 */
export async function notifyFileInReview(input: {
  tenantId: string;
  fileId: string;
  fileName: string;
  state: string;
  shape: LifecycleShape;
  actorId: string;
  actorFullName: string;
}): Promise<void> {
  const db = getServiceClient();
  const title = "A file is waiting for review";
  const message = `${input.actorFullName} sent "${input.fileName}" for review. It is ${input.state}, waiting to be released.`;
  const link = `/vault?fileId=${input.fileId}`;

  const transitionIds = releasingTransitions(input.state, input.shape);
  const { data: assignments } = await db
    .from("approval_workflow_assignments")
    .select(
      "workflow:approval_workflows!approval_workflow_assignments_workflowId_fkey(id, isActive)"
    )
    .eq("tenantId", input.tenantId)
    .in("transitionId", transitionIds)
    .limit(20);
  const workflowIds = (
    (assignments ?? []) as unknown as { workflow: { id: string; isActive: boolean } | null }[]
  )
    .filter((a) => a.workflow?.isActive)
    .map((a) => a.workflow!.id);

  if (workflowIds.length > 0) {
    const { data: steps } = await db
      .from("approval_workflow_steps")
      .select("workflowId, stepOrder, groupId")
      .in("workflowId", workflowIds)
      .order("stepOrder")
      .limit(100);
    // The first step of each workflow: the group the request will go to.
    const firstGroup = new Map<string, string>();
    for (const step of (steps ?? []) as { workflowId: string; groupId: string }[]) {
      if (!firstGroup.has(step.workflowId)) firstGroup.set(step.workflowId, step.groupId);
    }
    const groupIds = [...new Set(firstGroup.values())];
    if (groupIds.length > 0) {
      await notifyApprovalGroupMembers({
        tenantId: input.tenantId,
        groupIds,
        title,
        message,
        link,
        refId: input.fileId,
        actorId: input.actorId,
      });
      return;
    }
  }

  await notifyPermissionHolders({
    tenantId: input.tenantId,
    permission: PERMISSIONS.FILE_TRANSITION,
    title,
    message,
    type: "transition",
    link,
    refId: input.fileId,
    actorId: input.actorId,
  });
}
