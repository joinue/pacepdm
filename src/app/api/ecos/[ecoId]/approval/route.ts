import { withTenant, notFound } from "@/lib/api-route";
import { getRequestTimeline } from "@/lib/approval-engine";
import { loadEcoSignOff } from "@/lib/eco-sign-off";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ ecoId: uuid });

/**
 * How this ECO is, or was, approved:
 *
 *   request   the most recent approval request for it, with its decision
 *             timeline. Null when no workflow has handled it.
 *   signOff   decisions made directly on the ECO, who can make one, and
 *             whether a workflow governs ECO approval at all
 *             (lib/eco-sign-off.ts).
 *
 * It used to return the request alone, so an ECO approved without a workflow
 * showed "No approval request" before and after it was approved.
 */
export const GET = withTenant({ params: ParamsSchema }, async ({ db, params }) => {
  const { data: eco } = await db
    .from("ecos")
    .select("id, createdById")
    .eq("id", params.ecoId)
    .is("deletedAt", null)
    .maybeSingle();
  if (!eco) throw notFound("ECO not found");
  const signOff = await loadEcoSignOff(db, eco as { id: string; createdById: string | null });

  const { data: requests } = await db
    .from("approval_requests")
    .select(
      `
        *,
        requestedBy:tenant_users!approval_requests_requestedById_fkey(fullName, email),
        workflow:approval_workflows!approval_requests_workflowId_fkey(name),
        decisions:approval_decisions(
          id, groupId, stepId, status, comment, decidedAt, signatureLabel, approvalMode, deadlineAt,
          group:approval_groups!approval_decisions_groupId_fkey(name),
          decider:tenant_users!approval_decisions_deciderId_fkey(fullName),
          step:approval_workflow_steps!approval_decisions_stepId_fkey(stepOrder, signatureLabel)
        )
      `
    )
    .eq("entityType", "eco")
    .eq("entityId", params.ecoId)
    .order("createdAt", { ascending: false })
    .limit(1);

  if (!requests || requests.length === 0) return { request: null, signOff };

  const request = requests[0];
  const timeline = await getRequestTimeline(request.id);

  return { request: { ...request, timeline }, signOff };
});
