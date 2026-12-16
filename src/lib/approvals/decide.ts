/**
 * Deciding: one approver's vote on one seat, and everything that follows from
 * it — the step resolving, the next step starting, or the request completing.
 *
 * Part of the approval engine. Import from "@/lib/approval-engine", which is
 * the engine's public surface; this file is one of its internals.
 */

import { getServiceClient } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import {
  notify,
  notifyApprovalGroupMembers,
  markNotificationsReadByRef,
  clearNotificationsByRef,
} from "@/lib/notifications";
import { blocksSelfApproval, selfApprovalRefusal } from "@/lib/self-approval";
import { outcomeWarning, alertOutcomeFailed, handleRequestCompletion } from "./completion";
import {
  staleSeatRefusal,
  settleStep,
  settledElsewhere,
  closeOpenSeats,
  applied,
  addHistory,
} from "./shared";

/** Process a decision on a specific approval decision ID */
export async function processDecision({
  decisionId,
  tenantId,
  userId,
  userFullName,
  status,
  comment,
}: {
  decisionId: string;
  tenantId: string;
  userId: string;
  userFullName: string;
  status: "APPROVED" | "REJECTED";
  comment?: string;
}) {
  const db = getServiceClient();
  const now = new Date().toISOString();

  // Get the decision with its request, and the order of the step it sits on
  const { data: decision } = await db
    .from("approval_decisions")
    .select(
      "*, request:approval_requests!approval_decisions_requestId_fkey(*), step:approval_workflow_steps!approval_decisions_stepId_fkey(stepOrder)"
    )
    .eq("id", decisionId)
    .single();

  if (!decision) return { error: "Decision not found" };
  // Defense in depth: refuse cross-tenant decisions explicitly. The group
  // membership check below would also block this in practice (a user from
  // tenant A is never a member of a tenant B group), but relying on that
  // side effect is fragile — tenant scoping should be enforced directly.
  // Return the same "not found" message so we don't leak existence.
  if (decision.request?.tenantId !== tenantId) return { error: "Decision not found" };
  if (decision.status !== "PENDING") return { error: "This step has already been decided" };
  const stale = staleSeatRefusal(decision);
  if (stale) return { error: stale };

  // Verify user is in the approval group
  const { data: membership } = await db
    .from("approval_group_members")
    .select("id")
    .eq("groupId", decision.groupId)
    .eq("userId", userId)
    .single();

  if (!membership) return { error: "You are not a member of this approval group" };

  const request = decision.request;
  const requestId = decision.requestId;

  // Self-approval, if the tenant has turned it off. Checked after membership
  // so the more fundamental refusal wins, and before the compare-and-swap so a
  // refused attempt does not consume a seat. See lib/self-approval.ts — the
  // direct ECO status path needs the same check, and misses it if this one is
  // ever moved into the engine's internals.
  if (request.requestedById === userId && (await blocksSelfApproval(db, tenantId))) {
    return { error: selfApprovalRefusal() };
  }

  // One vote per person per step. ALL and MAJORITY steps now hold one row
  // per group member, and any member can claim any pending row — so without
  // this, one approver could take two seats and satisfy a step alone, which
  // is the exact thing those modes exist to prevent.
  const { data: alreadyDecided } = await db
    .from("approval_decisions")
    .select("id")
    .eq("requestId", requestId)
    .eq("stepId", decision.stepId)
    .eq("deciderId", userId)
    .maybeSingle();
  if (alreadyDecided) {
    return { error: "You have already recorded a decision on this step" };
  }

  // Atomic claim: compare-and-swap on `status = 'PENDING'`. Postgres
  // serializes UPDATEs on the same row, so if two ANY-mode approvers
  // click simultaneously the second one's UPDATE matches zero rows and
  // we bail out cleanly. This is the pessimistic gate that prevents
  // double-counting in ALL/MAJORITY mode and double-side-effects in
  // ANY mode.
  const { data: claimed } = await db
    .from("approval_decisions")
    .update({
      status,
      deciderId: userId,
      comment: comment || null,
      decidedAt: now,
    })
    .eq("id", decisionId)
    .eq("status", "PENDING")
    .select("id")
    .maybeSingle();

  if (!claimed) return { error: "This step has already been decided" };

  // The decider just handled this request — clear any still-unread
  // "Approval Required" notification for them so it doesn't nag after
  // the fact.
  await markNotificationsReadByRef({ tenantId, userId, refId: requestId });

  // History `details` is the "what" only — the UI renders the actor's
  // name separately from `user.fullName`, so prefixing it here would
  // double it up in the timeline.
  void userFullName;
  await addHistory(
    requestId,
    status,
    userId,
    `${decision.signatureLabel || "Approved"} — ${status}${comment ? ` — "${comment}"` : ""}`
  );

  // Now evaluate the step based on approvalMode
  const stepId = decision.stepId;
  const approvalMode = decision.approvalMode || "ANY";

  // Get all decisions for this same step
  // lint-conventions-allow: unpaged-read — bounded by construction: one step of one request: a
  // row per member of the step's group.
  const { data: stepDecisions } = await db
    .from("approval_decisions")
    .select("*")
    .eq("requestId", requestId)
    .eq("stepId", stepId);

  const allStepDecisions = stepDecisions || [];
  let stepResolved = false;
  let stepApproved = false;

  if (status === "REJECTED") {
    // Any rejection rejects the step immediately
    stepResolved = true;
    stepApproved = false;
  } else if (approvalMode === "ANY") {
    // One approval is enough
    stepResolved = true;
    stepApproved = true;
  } else if (approvalMode === "ALL" || approvalMode === "MAJORITY") {
    // Both count distinct approvers against the seats this step was given
    // when the workflow started — one per group member. Counting against
    // *current* group membership instead would move the goalposts under a
    // request already in flight: adding a member mid-approval would make a
    // finished ALL step unfinished again.
    //
    // Distinct `deciderId` rather than row count, because the seats are
    // interchangeable and nothing in the schema ties a row to a person. The
    // one-vote-per-person guard above is what makes the two equivalent; this
    // stays defensive in case a row is ever claimed another way.
    const seats = allStepDecisions.length;
    const approvers = new Set(
      allStepDecisions.filter((d) => d.status === "APPROVED" && d.deciderId).map((d) => d.deciderId)
    );
    const needed = approvalMode === "ALL" ? seats : Math.ceil(seats / 2);

    stepApproved = approvers.size >= needed;
    stepResolved = stepApproved;
  }

  if (!stepResolved) {
    // Step not yet resolved — return partial progress
    await logAudit({
      tenantId,
      userId,
      action: `approval.${status.toLowerCase()}`,
      entityType: request.entityType,
      entityId: request.entityId,
      details: {
        title: request.title,
        comment: comment || null,
        signatureLabel: decision.signatureLabel || null,
      },
    });

    return { success: true, requestComplete: false, requestStatus: "PENDING", stepResolved: false };
  }

  const currentStepOrder = request.currentStepOrder || 1;

  if (!stepApproved) {
    // Step rejected — reject the entire request, if it is still at this step.
    const rejected = await settleStep(
      requestId,
      currentStepOrder,
      { status: "REJECTED", updatedAt: now, completedAt: now },
      "Your rejection was recorded, but the request could not be closed"
    );
    if ("error" in rejected) return { error: rejected.error };
    if (!rejected.won) return settledElsewhere(requestId);

    // Nothing on a rejected request is waiting any more — neither this step's
    // other seats nor the steps that will now never start. Nor is anyone
    // else's "Approval Required" for it.
    await closeOpenSeats({ requestId }, ["PENDING", "WAITING"]);
    await clearNotificationsByRef({ tenantId, refId: requestId });

    await addHistory(
      requestId,
      "REJECTED",
      userId,
      `Request rejected at step: ${decision.signatureLabel}`
    );

    // Apply the outcome before telling anyone about it, so that what they are
    // told is what happened.
    const rejection = await handleRequestCompletion(request, "REJECTED", tenantId, userId);
    const rejectionEffect = outcomeWarning(rejection);

    // Notify requester
    await notify({
      tenantId,
      userIds: [request.requestedById],
      title: "Approval Rejected",
      message:
        `Your request "${request.title}" was rejected${comment ? `: "${comment}"` : ""}` +
        (rejection.applied ? "" : `. ${rejection.reason}`),
      type: "approval",
      link: "/approvals",
      refId: requestId,
      actorId: userId,
    });
    await alertOutcomeFailed(rejection, { request, requestId, status: "REJECTED", tenantId });

    await logAudit({
      tenantId,
      userId,
      action: `approval.rejected`,
      entityType: request.entityType,
      entityId: request.entityId,
      details: {
        title: request.title,
        comment: comment || null,
        effectNotApplied: rejectionEffect,
      },
    });

    return {
      success: true,
      requestComplete: true,
      requestStatus: "REJECTED",
      warning: rejectionEffect ?? undefined,
    };
  }

  // Step approved — check if there's a next step
  // lint-conventions-allow: unpaged-read — bounded by construction: one request's decisions:
  // steps × group members, both configured.
  const { data: allDecisions } = await db
    .from("approval_decisions")
    .select("*, step:approval_workflow_steps!approval_decisions_stepId_fkey(stepOrder)")
    .eq("requestId", requestId)
    .order("createdAt");

  const nextStepDecisions = (allDecisions || []).filter((d) => {
    const step = d.step as unknown as { stepOrder: number } | null;
    return step && step.stepOrder === currentStepOrder + 1;
  });

  if (nextStepDecisions.length > 0) {
    // Advance to next step
    const nextStep = nextStepDecisions[0];
    const nextStepData = nextStep.step as unknown as { stepOrder: number };

    // Claim the advance before acting on it. Two approvers landing the
    // deciding votes at the same moment both see the step as resolved; only
    // the one whose compare-and-swap moves the cursor activates the next step
    // and notifies its group.
    const advanced = await settleStep(
      requestId,
      currentStepOrder,
      { currentStepOrder: nextStepData.stepOrder, updatedAt: now },
      "Your approval was recorded, but the request could not be moved to the next step"
    );
    if ("error" in advanced) return { error: advanced.error };
    if (!advanced.won) return settledElsewhere(requestId);

    // This step is done. Its remaining seats would otherwise sit PENDING in
    // someone's inbox, and approving one used to complete the whole request.
    // The step's "Approval Required" rows go the same way: the next step's
    // group is told afresh below, and nobody on this step is still needed.
    await closeOpenSeats({ requestId, stepId }, ["PENDING"]);
    await clearNotificationsByRef({ tenantId, refId: requestId });

    // Activate next step's decisions. The deadline is already set on the
    // decision row when the workflow was started, so we only need to flip
    // the status from BLOCKED to PENDING.
    for (const nd of nextStepDecisions) {
      // A seat left WAITING is a seat nobody can act on. In ALL or MAJORITY
      // mode that is enough to stall the step permanently, since the count it
      // needs can never be reached.
      const activateFailed = await applied(
        db.from("approval_decisions").update({ status: "PENDING" }).eq("id", nd.id),
        "Your approval was recorded, but the next step could not be activated"
      );
      if (activateFailed) return { error: activateFailed };
    }

    // Look up the step's deadline
    const { data: nextStepFull } = await db
      .from("approval_workflow_steps")
      .select("*, group:approval_groups!approval_workflow_steps_groupId_fkey(id, name)")
      .eq("id", nextStep.stepId)
      .single();

    if (nextStepFull?.deadlineHours) {
      const deadlineAt = new Date(Date.now() + nextStepFull.deadlineHours * 3600000).toISOString();
      for (const nd of nextStepDecisions) {
        // The step is already active by this point, so a missing deadline is
        // a lesser fault than a missing activation — but it is the whole of
        // what the reminder job reads, so a silent miss means a step that is
        // never chased.
        const deadlineFailed = await applied(
          db.from("approval_decisions").update({ deadlineAt }).eq("id", nd.id),
          "The next step was activated, but its deadline could not be set"
        );
        if (deadlineFailed) return { error: deadlineFailed };
      }
    }

    await addHistory(
      requestId,
      "STEP_ACTIVATED",
      null,
      `Step ${nextStepData.stepOrder}: ${nextStepFull?.group?.name || "Unknown"} — ${nextStepFull?.signatureLabel || "Approved"}`
    );

    // Notify next step's group
    if (nextStepFull) {
      await notifyApprovalGroupMembers({
        tenantId,
        groupIds: [nextStepFull.groupId],
        title: "Approval Required",
        message: `Step ${nextStepData.stepOrder} now needs your approval: "${request.title}"`,
        link: "/approvals",
        refId: requestId,
        actorId: userId,
      });
    }

    await logAudit({
      tenantId,
      userId,
      action: `approval.step.approved`,
      entityType: request.entityType,
      entityId: request.entityId,
      details: {
        title: request.title,
        step: currentStepOrder,
        signatureLabel: decision.signatureLabel,
      },
    });

    return {
      success: true,
      requestComplete: false,
      requestStatus: "PENDING",
      stepResolved: true,
      nextStep: nextStepData.stepOrder,
    };
  }

  // No more steps — workflow complete, request approved
  const completed = await settleStep(
    requestId,
    currentStepOrder,
    { status: "APPROVED", updatedAt: now, completedAt: now },
    "Your approval was recorded, but the request could not be completed"
  );
  // Returned before the side effects below, deliberately. Releasing the file
  // or the ECO while the request that authorises it is still PENDING is the
  // worse of the two half-states — it is the one that changes what people
  // build from. And when the compare-and-swap matched nothing, somebody else
  // already completed (or recalled) the request: applying the effects again
  // is exactly what it exists to stop.
  if ("error" in completed) return { error: completed.error };
  if (!completed.won) return settledElsewhere(requestId);

  await closeOpenSeats({ requestId }, ["PENDING", "WAITING"]);
  await clearNotificationsByRef({ tenantId, refId: requestId });

  await addHistory(requestId, "COMPLETED", userId, "All approval steps completed — approved");

  // Apply the outcome before telling anyone about it. The requester used to be
  // told "fully approved" first, and was never told otherwise when the file or
  // the ECO then failed to move.
  const approval = await handleRequestCompletion(request, "APPROVED", tenantId, userId);
  const approvalEffect = outcomeWarning(approval);

  // Notify requester
  await notify({
    tenantId,
    userIds: [request.requestedById],
    title: approval.applied ? "Approval Complete" : "Approved, but not applied",
    message: approval.applied
      ? `Your request "${request.title}" has been fully approved` +
        (approval.note ? `. ${approval.note}` : "")
      : `Your request "${request.title}" has not taken effect. ${approval.reason}`,
    type: "approval",
    link: "/approvals",
    refId: requestId,
    actorId: userId,
  });
  await alertOutcomeFailed(approval, { request, requestId, status: "APPROVED", tenantId });

  await logAudit({
    tenantId,
    userId,
    action: `approval.completed`,
    entityType: request.entityType,
    entityId: request.entityId,
    details: {
      title: request.title,
      signatureLabel: decision.signatureLabel,
      effectNotApplied: approvalEffect,
    },
  });

  return {
    success: true,
    requestComplete: true,
    requestStatus: "APPROVED",
    warning: approvalEffect ?? undefined,
  };
}
