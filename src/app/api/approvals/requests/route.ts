import { withTenant, badRequest, notFound } from "@/lib/api-route";
import { recallRequest, resubmitAfterRework, getRequestTimeline } from "@/lib/approval-engine";
import { loadApprovalSubjects, withSubject, type SubjectRef } from "@/lib/approval-subject";
import { loadFile } from "@/lib/folder-access-guards";
import { z, nonEmptyString } from "@/lib/validation";

const QuerySchema = z.object({ requestId: z.string().max(100).optional() });

const RequestActionSchema = z.object({
  requestId: nonEmptyString,
  action: z.enum(["recall", "resubmit"]),
});

/**
 * GET /api/approvals/requests: the requests the caller raised, newest first.
 * With `?requestId=`, one request with its decisions and timeline.
 *
 * Each carries its `subject`: the file or ECO it is about, as a link
 * (lib/approval-subject.ts).
 */
export const GET = withTenant({ query: QuerySchema }, async ({ db, tenantUser, query }) => {
  if (query.requestId) {
    // The request first, so the caller is authorized before the timeline and
    // decisions (reviewer comments, rework reasons) are read.
    const { data: req } = await db
      .from("approval_requests")
      .select(
        `
        *,
        requestedBy:tenant_users!approval_requests_requestedById_fkey(fullName, email),
        decisions:approval_decisions(
          id, groupId, stepId, status, comment, decidedAt, signatureLabel, approvalMode, deadlineAt,
          group:approval_groups!approval_decisions_groupId_fkey(name),
          decider:tenant_users!approval_decisions_deciderId_fkey(fullName),
          step:approval_workflow_steps!approval_decisions_stepId_fkey(stepOrder, signatureLabel)
        ),
        workflow:approval_workflows!approval_requests_workflowId_fkey(name)
      `
      )
      .eq("id", query.requestId)
      .maybeSingle();
    if (!req) throw notFound("Request not found");

    // Visibility tracks the record. A file request is gated on the folder:
    // someone who cannot see the file does not see who is reviewing it, and
    // gets the same 404 as for an unknown id. An ECO is a workspace-wide
    // change record, so membership is enough. The requester always sees
    // their own request.
    const isOwnRequest = req.requestedById === tenantUser.id;
    if (!isOwnRequest && req.entityType === "file") {
      try {
        await loadFile(db, tenantUser, req.entityId, "view", "id, folderId, deletedAt");
      } catch {
        throw notFound("Request not found");
      }
    }

    const [timeline, subjects] = await Promise.all([
      getRequestTimeline(query.requestId),
      loadApprovalSubjects(db, tenantUser, [req as SubjectRef]),
    ]);
    return { ...withSubject(req as SubjectRef & Record<string, unknown>, subjects), timeline };
  }

  const { data: myRequests } = await db
    .from("approval_requests")
    .select(
      `
        id, type, entityType, entityId, title, status, currentStepOrder, createdAt, updatedAt, completedAt,
        workflow:approval_workflows!approval_requests_workflowId_fkey(name),
        decisions:approval_decisions(id, status, signatureLabel, group:approval_groups!approval_decisions_groupId_fkey(name))
      `
    )
    .eq("requestedById", tenantUser.id)
    .order("createdAt", { ascending: false })
    .limit(50);

  const requests = (myRequests ?? []) as Array<SubjectRef & Record<string, unknown>>;
  const subjects = await loadApprovalSubjects(db, tenantUser, requests);
  return requests.map((r) => withSubject(r, subjects));
});

/**
 * POST /api/approvals/requests: recall a request, or resubmit one sent back
 * for rework. The engine checks that the caller is the requester.
 */
export const POST = withTenant({ body: RequestActionSchema }, async ({ tenantUser, body }) => {
  const args = {
    requestId: body.requestId,
    tenantId: tenantUser.tenantId,
    userId: tenantUser.id,
    userFullName: tenantUser.fullName ?? tenantUser.email ?? "Unknown user",
  };
  const result =
    body.action === "recall" ? await recallRequest(args) : await resubmitAfterRework(args);
  if ("error" in result) throw badRequest(String(result.error));
  return result;
});
