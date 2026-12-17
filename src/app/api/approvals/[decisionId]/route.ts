import { withTenant, badRequest } from "@/lib/api-route";
import { processDecision, rejectForRework } from "@/lib/approval-engine";
import { tellIssueOwnersOfRejection } from "@/lib/issue-store";
import { processMentions } from "@/lib/mentions";
import { sideEffect } from "@/lib/notifications";
import { z, uuid } from "@/lib/validation";

const ParamsSchema = z.object({ decisionId: uuid });

// A single decision body covers three flows:
//   - rework: true                 → reject-and-request-rework path
//   - status: "APPROVED"|"REJECTED" → normal decide path
// status is enforced after parse since the rework flow ignores it.
const DecisionSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]).optional(),
  comment: z.string().optional(),
  rework: z.boolean().optional(),
});

/**
 * PUT /api/approvals/[decisionId]: record the caller's decision on one step
 * of an approval request, or send it back for rework.
 *
 * No permission is declared: whether this caller may decide this step (an
 * approver on it, in the caller's tenant, not already decided) is the
 * approval engine's question, and it answers with an error message when not.
 */
export const PUT = withTenant(
  { params: ParamsSchema, body: DecisionSchema },
  async ({ tenantUser, params, body }) => {
    const { decisionId } = params;
    const { status, comment, rework } = body;
    const actorName = tenantUser.fullName ?? tenantUser.email ?? "Unknown user";

    const mention = (text: string) =>
      sideEffect(
        processMentions({
          tenantId: tenantUser.tenantId,
          mentionedById: tenantUser.id,
          mentionedByName: actorName,
          entityType: "approval_decision",
          entityId: decisionId,
          comment: text,
          link: "/approvals",
        }),
        `process mentions for approval decision ${decisionId}`
      );

    if (rework) {
      // Reject-and-rework requires saying what to rework.
      if (!comment?.trim()) throw badRequest("Comment is required for rework requests");

      const result = await rejectForRework({
        decisionId,
        tenantId: tenantUser.tenantId,
        userId: tenantUser.id,
        userFullName: actorName,
        comment: comment.trim(),
      });
      if ("error" in result) throw badRequest(result.error ?? "Could not record the decision");

      await mention(comment.trim());
      return {
        success: true,
        requestStatus: "REWORK",
        warning: "warning" in result ? result.warning : undefined,
      };
    }

    if (!status) throw badRequest("Status must be APPROVED or REJECTED");

    const result = await processDecision({
      decisionId,
      tenantId: tenantUser.tenantId,
      userId: tenantUser.id,
      userFullName: actorName,
      status,
      comment,
    });
    if ("error" in result) throw badRequest(result.error ?? "Could not record the decision");

    if (comment?.trim()) await mention(comment.trim());

    // A rejection that settled an ECO's request leaves the issues that ECO
    // answered with no work behind them: their owners are told.
    if (status === "REJECTED") {
      await sideEffect(
        tellIssueOwnersOfRejection({
          tenantId: tenantUser.tenantId,
          actorId: tenantUser.id,
          decisionId,
        }),
        `tell issue owners about the rejection in decision ${decisionId}`
      );
    }
    return result;
  }
);
