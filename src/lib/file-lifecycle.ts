import type { ScopedDb } from "@/lib/tenant-db";
import { isObsoleteState, isReleasedState } from "@/lib/lifecycle-states";

/**
 * Where a file can go next in its lifecycle, and what it is waiting on.
 *
 * Releasing a file took nine clicks and no control was named for it: ⋯ →
 * Change State twice, the second choice starting an approval that the file's
 * own panel then said nothing about. The panel draws this read instead: the
 * moves out of the file's current state, the one toward release first, each
 * saying whether it needs approval and from whom, and the open request when
 * there is one.
 *
 * The approval answer comes from the same place `transitionFile` takes it
 * (the workflow assigned to the transition), so the button cannot promise one
 * thing and the click do another.
 */

export interface FileTransitionOption {
  id: string;
  name: string;
  toState: { name: string };
  /** True when this move takes the file closer to its released state. */
  towardRelease: boolean;
  /**
   * Null: the file moves at once. Otherwise the groups that sign, in step
   * order; the first is who the request goes to.
   */
  approval: { workflowName: string; groups: string[] } | null;
}

export interface PendingFileApproval {
  requestId: string;
  title: string;
  requestedBy: string | null;
  requestedAt: string;
  /** The groups whose decision is still open. */
  waitingOn: string[];
}

export interface FileLifecycle {
  fromState: string;
  transitions: FileTransitionOption[];
  pending: PendingFileApproval | null;
}

type TransitionRow = {
  id: string;
  name: string;
  fromState: { name: string } | null;
  toState: { name: string } | null;
};

/**
 * How many moves each state is from the released one, walking transitions
 * backwards from it. A state that cannot reach it is absent.
 */
export function stepsToRelease(
  transitions: Array<{ from: string; to: string }>
): Map<string, number> {
  const distance = new Map<string, number>();
  const released = [...new Set(transitions.flatMap((t) => [t.from, t.to]))].filter(isReleasedState);
  let frontier = released;
  for (const state of released) distance.set(state, 0);
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const t of transitions) {
      if (!frontier.includes(t.to) || distance.has(t.from)) continue;
      distance.set(t.from, distance.get(t.to)! + 1);
      next.push(t.from);
    }
    frontier = next;
  }
  return distance;
}

/**
 * The moves out of `fromState`, the one toward release first.
 *
 * Out of the released state nothing is "toward release": reopening and
 * obsoleting both lead away from it, and both ask for a reason.
 */
export function orderTransitions(
  all: Array<{ id: string; name: string; from: string; to: string }>,
  fromState: string
): Array<{ id: string; name: string; to: string; towardRelease: boolean }> {
  const distance = stepsToRelease(all);
  const here = distance.get(fromState);
  const rank = (to: string) => distance.get(to) ?? Number.POSITIVE_INFINITY;
  return all
    .filter((t) => t.from === fromState)
    .map((t) => ({
      id: t.id,
      name: t.name,
      to: t.to,
      towardRelease:
        !isReleasedState(fromState) &&
        !isObsoleteState(t.to) &&
        here !== undefined &&
        rank(t.to) < here,
    }))
    .sort((a, b) => Number(b.towardRelease) - Number(a.towardRelease) || rank(a.to) - rank(b.to));
}

/**
 * @param file a file the caller has already loaded through the scoped client,
 *   which is what makes its `lifecycleId` safe to query child tables by.
 */
export async function loadFileLifecycle(
  db: ScopedDb,
  file: { id: string; lifecycleId: string | null; lifecycleState: string }
): Promise<FileLifecycle> {
  const [transitions, pending] = await Promise.all([
    loadTransitions(db, file.lifecycleId, file.lifecycleState),
    loadPendingApproval(db, file.id),
  ]);
  return { fromState: file.lifecycleState, transitions, pending };
}

async function loadTransitions(
  db: ScopedDb,
  lifecycleId: string | null,
  fromState: string
): Promise<FileTransitionOption[]> {
  if (!lifecycleId) return [];

  // lint-conventions-allow: child-table-direct-query — `lifecycle_transitions`
  // has no tenantId; `lifecycleId` comes from a file the caller loaded through
  // the scoped client.
  const { data } = await db
    .from("lifecycle_transitions")
    .select(
      "id, name, fromState:lifecycle_states!lifecycle_transitions_fromStateId_fkey(name), toState:lifecycle_states!lifecycle_transitions_toStateId_fkey(name)"
    )
    .eq("lifecycleId", lifecycleId)
    .order("id")
    .limit(200);
  const all = ((data ?? []) as unknown as TransitionRow[])
    .filter((t) => t.fromState && t.toState)
    .map((t) => ({ id: t.id, name: t.name, from: t.fromState!.name, to: t.toState!.name }));

  const ordered = orderTransitions(all, fromState);
  if (ordered.length === 0) return [];

  const approvals = await loadApprovals(
    db,
    ordered.map((t) => t.id)
  );
  return ordered.map((t) => ({
    id: t.id,
    name: t.name,
    toState: { name: t.to },
    towardRelease: t.towardRelease,
    approval: approvals.get(t.id) ?? null,
  }));
}

/** The active workflow assigned to each transition, with the groups that sign. */
async function loadApprovals(
  db: ScopedDb,
  transitionIds: string[]
): Promise<Map<string, { workflowName: string; groups: string[] }>> {
  const { data: assignments } = await db
    .from("approval_workflow_assignments")
    .select(
      "transitionId, workflow:approval_workflows!approval_workflow_assignments_workflowId_fkey(id, name, isActive)"
    )
    .in("transitionId", transitionIds)
    .limit(200);
  const active = (
    (assignments ?? []) as unknown as Array<{
      transitionId: string;
      workflow: { id: string; name: string; isActive: boolean } | null;
    }>
  ).filter((a) => a.workflow?.isActive);
  if (active.length === 0) return new Map();

  // lint-conventions-allow: child-table-direct-query — keyed on workflows the
  // tenant-scoped assignments read above returned.
  const { data: steps } = await db
    .from("approval_workflow_steps")
    .select(
      "workflowId, stepOrder, group:approval_groups!approval_workflow_steps_groupId_fkey(name)"
    )
    .in("workflowId", [...new Set(active.map((a) => a.workflow!.id))])
    .order("stepOrder")
    .limit(500);
  const groupsByWorkflow = new Map<string, string[]>();
  for (const step of (steps ?? []) as unknown as Array<{
    workflowId: string;
    group: { name: string } | null;
  }>) {
    if (!step.group) continue;
    const groups = groupsByWorkflow.get(step.workflowId) ?? [];
    if (!groups.includes(step.group.name)) groups.push(step.group.name);
    groupsByWorkflow.set(step.workflowId, groups);
  }

  const out = new Map<string, { workflowName: string; groups: string[] }>();
  for (const a of active) {
    // The first assignment wins, as it does in `findWorkflowForTrigger`.
    if (out.has(a.transitionId)) continue;
    out.set(a.transitionId, {
      workflowName: a.workflow!.name,
      groups: groupsByWorkflow.get(a.workflow!.id) ?? [],
    });
  }
  return out;
}

async function loadPendingApproval(
  db: ScopedDb,
  fileId: string
): Promise<PendingFileApproval | null> {
  const { data } = await db
    .from("approval_requests")
    .select(
      `
      id, title, createdAt,
      requestedBy:tenant_users!approval_requests_requestedById_fkey(fullName),
      decisions:approval_decisions(status, group:approval_groups!approval_decisions_groupId_fkey(name))
    `
    )
    .eq("entityType", "file")
    .eq("entityId", fileId)
    .eq("status", "PENDING")
    .order("createdAt", { ascending: false })
    .limit(1);
  const request = (
    (data ?? []) as unknown as Array<{
      id: string;
      title: string;
      createdAt: string;
      requestedBy: { fullName: string | null } | null;
      decisions: Array<{ status: string; group: { name: string } | null }> | null;
    }>
  )[0];
  if (!request) return null;

  const waitingOn = [
    ...new Set(
      (request.decisions ?? [])
        .filter((d) => d.status === "PENDING" && d.group)
        .map((d) => d.group!.name)
    ),
  ];
  return {
    requestId: request.id,
    title: request.title,
    requestedBy: request.requestedBy?.fullName ?? null,
    requestedAt: request.createdAt,
    waitingOn,
  };
}

/** "Approvers", "Design and Quality", "Design, Quality and Safety". */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
