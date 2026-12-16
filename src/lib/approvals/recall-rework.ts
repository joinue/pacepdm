/**
 * The ways a request goes back: the requester recalls it, an approver sends it
 * back for rework, and the requester resubmits it afterwards.
 *
 * Part of the approval engine. Import from "@/lib/approval-engine", which is
 * the engine's public surface; this file is one of its internals.
 */

import { getServiceClient } from "@/lib/db";
import {
  notify,
  notifyApprovalGroupMembers,
  markNotificationsReadByRef,
  clearNotificationsByRef,
} from "@/lib/notifications";
import { blocksSelfApproval, selfApprovalRefusal } from "@/lib/self-approval";
import { staleSeatRefusal, closeOpenSeats, returnEcoToDraft, applied, addHistory } from "./shared";

/** Recall a pending approval request (by the requester) */
export async function recallRequest({
  requestId,
  tenantId,
  userId,
  userFullName,
}: {
  requestId: string;
  tenantId: string;
  userId: string;
  userFullName: string;
}) {
  const db = getServiceClient();
  const now = new Date().toISOString();

  const { data: request } = await db
    .from("approval_requests")
    .select("*")
    .eq("id", requestId)
    .eq("tenantId", tenantId)
    .single();

  if (!request) return { error: "Request not found" };
  if (request.requestedById !== userId) return { error: "Only the requester can recall" };
  // A request sent back for rework can be withdrawn too. It used to be stuck:
  // not pending, so not recallable, and only resubmittable unchanged.
  if (request.status !== "PENDING" && request.status !== "REWORK") {
    return { error: "Only a pending request, or one sent back for rework, can be recalled" };
  }

  // Conditional on the status just read: a decision landing in between must
  // not be overwritten, or recorded as recalled when it was not.
  const { data: recalled, error: recallError } = await db
    .from("approval_requests")
    .update({ status: "RECALLED", updatedAt: now, completedAt: now })
    .eq("id", requestId)
    .eq("status", request.status)
    .select("id")
    .maybeSingle();
  if (recallError) return { error: `The request could not be recalled: ${recallError.message}` };
  if (!recalled) return { error: "The request was decided before it could be recalled" };

  // Reset all pending/waiting decisions
  const clearFailed = await applied(
    db
      .from("approval_decisions")
      .update({ status: "RECALLED" })
      .eq("requestId", requestId)
      .in("status", ["PENDING", "WAITING"]),
    "The request was recalled, but its outstanding approvals are still open"
  );
  if (clearFailed) return { error: clearFailed };

  // The approvers were asked; the ask is withdrawn. Their "Approval
  // Required" rows used to stay unread with nothing left to act on.
  await clearNotificationsByRef({ tenantId, refId: requestId });

  void userFullName; // UI renders actor from user.fullName — don't double it
  await addHistory(requestId, "RECALLED", userId, `Request recalled`);

  // The ECO goes back to its author. Left in SUBMITTED or IN_REVIEW with no
  // request out, nothing stopped a Manager approving it directly from the ECO
  // page — the multi-step workflow simply never ran (AUD-003 CHG-1).
  if (request.entityType === "eco") {
    const warning = await returnEcoToDraft(tenantId, request.entityId, userId, "recalled");
    if (warning) return { success: true, warning };
  }

  return { success: true };
}

/** Reject with rework — sends request back to requester for changes, then resubmit */
export async function rejectForRework({
  decisionId,
  tenantId,
  userId,
  userFullName,
  comment,
}: {
  decisionId: string;
  tenantId: string;
  userId: string;
  userFullName: string;
  comment: string;
}) {
  const db = getServiceClient();
  const now = new Date().toISOString();

  const { data: decision } = await db
    .from("approval_decisions")
    .select(
      "*, request:approval_requests!approval_decisions_requestId_fkey(*), step:approval_workflow_steps!approval_decisions_stepId_fkey(stepOrder)"
    )
    .eq("id", decisionId)
    .single();

  if (!decision) return { error: "Decision not found" };
  // Defense in depth — see processDecision for the rationale.
  if (decision.request?.tenantId !== tenantId) return { error: "Decision not found" };
  if (decision.status !== "PENDING") return { error: "Step already decided" };
  // A leftover seat must not send a finished request back for rework either:
  // resubmitting it would reopen an approved request and apply it again.
  const stale = staleSeatRefusal(decision);
  if (stale) return { error: stale };

  // Verify membership
  const { data: membership } = await db
    .from("approval_group_members")
    .select("id")
    .eq("groupId", decision.groupId)
    .eq("userId", userId)
    .single();
  if (!membership) return { error: "Not in approval group" };

  const request = decision.request;

  // Rework is a decision on someone else's request too. Sending your own
  // request back to yourself is not separation of duties, so it is refused on
  // the same terms as an approval.
  if (request.requestedById === userId && (await blocksSelfApproval(db, tenantId))) {
    return { error: selfApprovalRefusal("decide") };
  }

  // Mark decision as rework
  const markFailed = await applied(
    db
      .from("approval_decisions")
      .update({
        status: "REWORK",
        deciderId: userId,
        comment,
        decidedAt: now,
      })
      .eq("id", decisionId),
    "The rework request could not be recorded"
  );
  if (markFailed) return { error: markFailed };

  // The request is going back to its author, so nobody else on this step
  // is needed until it is resubmitted. Their seats used to stay PENDING —
  // chased by the reminder cron for a request the approvals page no longer
  // showed — and their "Approval Required" stayed unread. Resubmitting
  // resets every seat regardless of status, so closing them here is safe.
  await closeOpenSeats({ requestId: request.id }, ["PENDING"]);
  await clearNotificationsByRef({ tenantId, refId: request.id });

  // Set request to REWORK status
  const statusFailed = await applied(
    db.from("approval_requests").update({ status: "REWORK", updatedAt: now }).eq("id", request.id),
    "Rework was recorded on the step, but the request is still marked pending"
  );
  if (statusFailed) return { error: statusFailed };

  await addHistory(request.id, "REWORK_REQUESTED", userId, `Rework requested: "${comment}"`);

  // An ECO sent back for changes has to be changeable. It used to stay in
  // SUBMITTED, where its fields and items are read-only, so the only move
  // left to the author was resubmitting it unchanged — and, with no request
  // pending, a Manager could approve it directly around the workflow.
  const isEco = request.entityType === "eco";
  const warning = isEco
    ? await returnEcoToDraft(tenantId, request.entityId, userId, "rework")
    : null;

  // Notify the requester
  await notify({
    tenantId,
    userIds: [request.requestedById],
    title: "Rework Requested",
    message: isEco
      ? `${userFullName} requested changes on "${request.title}": "${comment}". It is back in Draft — make the changes and submit it again.`
      : `${userFullName} requested changes on "${request.title}": "${comment}"`,
    type: "approval",
    link: isEco ? `/ecos/${request.entityId}` : "/approvals",
    refId: request.id,
    actorId: userId,
  });

  return warning ? { success: true, warning } : { success: true };
}

/** Resubmit after rework — resets the workflow back to step 1 */
export async function resubmitAfterRework({
  requestId,
  tenantId,
  userId,
  userFullName,
}: {
  requestId: string;
  tenantId: string;
  userId: string;
  userFullName: string;
}) {
  const db = getServiceClient();
  const now = new Date().toISOString();

  const { data: request } = await db
    .from("approval_requests")
    .select("*")
    .eq("id", requestId)
    .eq("tenantId", tenantId)
    .single();

  if (!request) return { error: "Request not found" };
  if (request.requestedById !== userId) return { error: "Only the requester can resubmit" };
  if (request.status !== "REWORK") return { error: "Request must be in rework status" };
  // Rework returns the ECO to DRAFT so the changes can be made there, and
  // submitting it again starts a fresh request (closing this one). Resetting
  // this request instead would put it back in front of approvers while the
  // ECO itself sits in DRAFT.
  if (request.entityType === "eco") {
    return {
      error:
        "An ECO sent back for rework is resubmitted from the ECO itself: make the changes, " +
        "then submit it again. That starts a fresh approval.",
    };
  }

  // The requester acted on the rework notification — clear it.
  await markNotificationsReadByRef({ tenantId, userId, refId: requestId });

  // Reset all decisions — step 1 to PENDING, rest to WAITING
  // lint-conventions-allow: unpaged-read — bounded by construction: one request's decisions:
  // steps × group members, both configured.
  const { data: decisions } = await db
    .from("approval_decisions")
    .select(
      "*, step:approval_workflow_steps!approval_decisions_stepId_fkey(stepOrder, deadlineHours, groupId)"
    )
    .eq("requestId", requestId);

  for (const d of decisions || []) {
    const step = d.step as unknown as {
      stepOrder: number;
      deadlineHours: number | null;
      groupId: string;
    };
    const deadlineAt =
      step.stepOrder === 1 && step.deadlineHours
        ? new Date(Date.now() + step.deadlineHours * 3600000).toISOString()
        : null;

    // A seat that keeps its old decider and REWORK status is a seat the
    // resubmitted request can never collect again.
    const resetFailed = await applied(
      db
        .from("approval_decisions")
        .update({
          status: step.stepOrder === 1 ? "PENDING" : "WAITING",
          deciderId: null,
          comment: null,
          decidedAt: null,
          deadlineAt,
        })
        .eq("id", d.id),
      "The request could not be reset for resubmission"
    );
    if (resetFailed) return { error: resetFailed };
  }

  const resubmitFailed = await applied(
    db
      .from("approval_requests")
      .update({
        status: "PENDING",
        currentStepOrder: 1,
        updatedAt: now,
        completedAt: null,
      })
      .eq("id", requestId),
    "The approval steps were reset, but the request is still marked as rework"
  );
  if (resubmitFailed) return { error: resubmitFailed };

  void userFullName;
  await addHistory(requestId, "RESUBMITTED", userId, `Resubmitted after rework`);

  // Notify step 1 group
  const step1Decisions = (decisions || []).filter((d) => {
    const step = d.step as unknown as { stepOrder: number };
    return step.stepOrder === 1;
  });
  if (step1Decisions.length > 0) {
    const step = step1Decisions[0].step as unknown as { groupId: string };
    await notifyApprovalGroupMembers({
      tenantId,
      groupIds: [step.groupId],
      title: "Approval Re-Requested",
      message: `${userFullName} resubmitted "${request.title}" after rework`,
      link: "/approvals",
      refId: requestId,
      actorId: userId,
    });
  }

  return { success: true };
}
