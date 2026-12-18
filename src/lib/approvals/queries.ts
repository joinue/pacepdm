/**
 * Reads: a request's timeline, and which workflow applies to a transition or
 * an ECO.
 *
 * Part of the approval engine. Import from "@/lib/approval-engine", which is
 * the engine's public surface; this file is one of its internals.
 */

import { getServiceClient } from "@/lib/db";
import { ECO_STATUSES_AWAITING_APPROVAL } from "@/lib/status-flows";

/** Get the approval history timeline for a request */
export async function getRequestTimeline(requestId: string) {
  const db = getServiceClient();
  // lint-conventions-allow: unpaged-read — bounded by construction: one request's history: a
  // few events per step and per rework round.
  const { data } = await db
    .from("approval_history")
    .select("*, user:tenant_users!approval_history_userId_fkey(fullName)")
    .eq("requestId", requestId)
    .order("createdAt");

  return data || [];
}

/**
 * The active workflow ECO approvals go through, if the tenant has assigned one
 * to either ECO trigger. While one exists an ECO is decided by its approval
 * request, never directly from the ECO page.
 *
 * Throws on a failed lookup rather than returning null: null would read as
 * "no workflow" and let a direct approval through, which is the bypass this
 * exists to close.
 */
export async function findEcoApprovalWorkflow(
  tenantId: string
): Promise<{ id: string; name: string } | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("approval_workflow_assignments")
    .select(
      "ecoTrigger, workflow:approval_workflows!approval_workflow_assignments_workflowId_fkey(id, name, isActive)"
    )
    .eq("tenantId", tenantId)
    .in("ecoTrigger", [...ECO_STATUSES_AWAITING_APPROVAL]);
  if (error) {
    throw new Error(`Could not check whether ECOs have an approval workflow: ${error.message}`);
  }
  for (const assignment of data ?? []) {
    const workflow = assignment.workflow as unknown as {
      id: string;
      name: string;
      isActive: boolean;
    } | null;
    if (workflow?.isActive) return { id: workflow.id, name: workflow.name };
  }
  return null;
}

/** Find the workflow assigned to a transition or ECO trigger */
export async function findWorkflowForTrigger({
  tenantId,
  transitionId,
  ecoTrigger,
}: {
  tenantId: string;
  transitionId?: string;
  ecoTrigger?: string;
}) {
  const db = getServiceClient();

  let query = db
    .from("approval_workflow_assignments")
    .select(
      "*, workflow:approval_workflows!approval_workflow_assignments_workflowId_fkey(id, name, isActive)"
    )
    .eq("tenantId", tenantId);

  if (transitionId) {
    query = query.eq("transitionId", transitionId);
  } else if (ecoTrigger) {
    query = query.eq("ecoTrigger", ecoTrigger);
  } else {
    return null;
  }

  // A read failure must not read as "no workflow": the caller would run a
  // gated transition directly.
  const { data, error } = await query.limit(1);
  if (error) throw new Error(`Could not read the approval workflow: ${error.message}`);
  if (!data || data.length === 0) return null;

  const assignment = data[0];
  const workflow = assignment.workflow as unknown as {
    id: string;
    name: string;
    isActive: boolean;
  };
  if (!workflow.isActive) return null;

  return workflow;
}

/**
 * The workflow assigned to a lifecycle transition, active or not.
 *
 * `findWorkflowForTrigger` answers "is there an active workflow to start?",
 * and reads an inactive one as none. That is right for an ECO, which is then
 * decided by whoever holds the approve permission, but for a file transition
 * it failed open: deactivating the workflow let the transition run with no
 * approval at all (AUD-003 CHG-5). A file transition asks this instead, and
 * refuses when the workflow it is assigned is switched off.
 */
export async function findTransitionWorkflow({
  tenantId,
  transitionId,
}: {
  tenantId: string;
  transitionId: string;
}): Promise<{ id: string; name: string; isActive: boolean } | null> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("approval_workflow_assignments")
    .select(
      "workflow:approval_workflows!approval_workflow_assignments_workflowId_fkey(id, name, isActive)"
    )
    .eq("tenantId", tenantId)
    .eq("transitionId", transitionId)
    .limit(1);
  if (error) throw new Error(`Could not read the approval workflow: ${error.message}`);
  const workflow = (data?.[0]?.workflow ?? null) as unknown as {
    id: string;
    name: string;
    isActive: boolean;
  } | null;
  return workflow;
}
