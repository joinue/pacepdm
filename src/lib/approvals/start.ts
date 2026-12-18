/**
 * Starting an approval: create the request, seat step 1, and close any rework
 * request the new one replaces.
 *
 * Part of the approval engine. Import from "@/lib/approval-engine", which is
 * the engine's public surface; this file is one of its internals.
 */

import { getServiceClient } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { notifyApprovalGroupMembers } from "@/lib/notifications";
import { log } from "@/lib/log";
import { blocksSelfApproval } from "@/lib/self-approval";
import { v4 as uuid } from "uuid";
import { closeOpenSeats, countActive, discardRequest, applied, addHistory } from "./shared";

interface StartWorkflowParams {
  tenantId: string;
  userId: string;
  userFullName: string;
  workflowId: string;
  type: string; // FILE_TRANSITION, ECO
  entityType: string; // file, eco
  entityId: string;
  transitionId?: string;
  title: string;
  description: string;
  /**
   * Optional idempotency token from the caller. If a request with the
   * same (tenantId, clientRequestKey) already exists, startWorkflow
   * returns that request's ID instead of creating a duplicate. Lets
   * clients safely retry on network errors and lets the UI debounce
   * double-clicked approve buttons without server-side coordination.
   */
  clientRequestKey?: string;
}

interface WorkflowStep {
  id: string;
  groupId: string;
  stepOrder: number;
  approvalMode: string;
  signatureLabel: string;
  deadlineHours: number | null;
  group: { id: string; name: string };
}

/** Start a new approval workflow — creates request, activates step 1 */
export async function startWorkflow(params: StartWorkflowParams) {
  const db = getServiceClient();
  const now = new Date().toISOString();
  const requestId = uuid();

  // Idempotency short-circuit: if the caller passed a key and a request
  // with that (tenantId, key) already exists, return it instead of
  // creating a duplicate. We do an explicit pre-check to avoid the
  // common-case unique-violation error path.
  if (params.clientRequestKey) {
    const { data: existing } = await db
      .from("approval_requests")
      .select("id")
      .eq("tenantId", params.tenantId)
      .eq("clientRequestKey", params.clientRequestKey)
      .maybeSingle();
    if (existing) {
      return {
        success: true,
        requestId: existing.id,
        pendingApproval: true,
        message: "Approval workflow already started",
      };
    }
  }

  // Entity-level guard: a given (entity, transition) can only have one
  // PENDING request at a time. Without this, a user who double-clicks
  // the Transition button creates two approval_requests and the group
  // gets "Approval Required" twice. The clientRequestKey guard above
  // only kicks in when the client sends a key — not all callers do.
  {
    let q = db
      .from("approval_requests")
      .select("id")
      .eq("tenantId", params.tenantId)
      .eq("entityType", params.entityType)
      .eq("entityId", params.entityId)
      .eq("status", "PENDING");
    q = params.transitionId
      ? q.eq("transitionId", params.transitionId)
      : q.is("transitionId", null);
    const { data: existing } = await q.maybeSingle();
    if (existing) {
      return {
        success: true,
        requestId: existing.id,
        pendingApproval: true,
        message: "Approval workflow already started",
      };
    }
  }

  // Get workflow steps
  const { data: steps } = await db
    .from("approval_workflow_steps")
    .select("*, group:approval_groups!approval_workflow_steps_groupId_fkey(id, name)")
    .eq("workflowId", params.workflowId)
    .order("stepOrder");

  if (!steps || steps.length === 0) {
    return { success: false, error: "Workflow has no steps" };
  }

  // Work out every step's seats before writing anything.
  //
  // **How many rows a step gets is what makes ALL and MAJORITY work.**
  // A decision row can only ever record one decider — `processDecision`
  // claims it with a compare-and-swap on `status = 'PENDING'` and stamps a
  // single `deciderId`. So a step needing several approvers needs several
  // rows, one per member of its group.
  //
  // With a single row per step regardless of mode (the previous shape),
  // ALL deadlocked with two or more members and MAJORITY with three or
  // more: the one row was claimed by the first approver, the step's
  // "everyone has approved" test could never see a second decider, and no
  // one else could act because the row was no longer PENDING. The request
  // sat PENDING forever with no way out but a recall. Both modes are
  // offered in Admin → Workflows, so the configuration was reachable.
  //
  // The approver set is frozen here rather than re-read when each decision
  // lands. Someone added to the group mid-flight does not gain a vote on a
  // request that was already out, and — more to the point — someone
  // *removed* cannot leave an ALL step permanently one approval short.
  //
  // This used to run after the request row was inserted, so an empty group
  // returned an error *and* left a PENDING request behind with no seats.
  // The entity guard above then handed that husk back to every later
  // attempt as "already started", and the ECO route refuses direct status
  // changes while a request is pending — so the entity was locked.
  //
  // The requester gets no seat while the workspace blocks self-approval.
  // `processDecision` refuses their vote then, so a seat held for them could
  // never be filled: an ALL step with the requester in its group sat PENDING
  // forever, and a MAJORITY step counted them in the total they could not
  // help reach. The setting is read once, here; a request already out when
  // an admin turns it on keeps the seats it started with.
  const multiSeat = (steps as WorkflowStep[]).some(
    (s) => s.approvalMode === "ALL" || s.approvalMode === "MAJORITY"
  );
  const requesterSeated = !(multiSeat && (await blocksSelfApproval(db, params.tenantId)));
  const seatsByStep = new Map<string, number>();
  for (const step of steps as WorkflowStep[]) {
    let seats = 1;
    if (step.approvalMode === "ALL" || step.approvalMode === "MAJORITY") {
      const { data: members } = await db
        .from("approval_group_members")
        .select("userId")
        .eq("groupId", step.groupId);
      const memberIds = (members ?? []).map((m) => m.userId);
      // Only members who can still sign. A deactivated member kept a seat,
      // and in ALL mode that seat could never be filled — the request sat
      // PENDING with one approval it could not get.
      seats = await countActive(
        db,
        params.tenantId,
        requesterSeated ? memberIds : memberIds.filter((id) => id !== params.userId)
      );

      if (seats === 0 && !requesterSeated && memberIds.includes(params.userId)) {
        return {
          success: false,
          error:
            `Approval step ${step.stepOrder} ("${step.signatureLabel || "Approved"}") needs ` +
            `someone other than you, and you are the only member of its group. Add another ` +
            `member in Admin → Approval Groups.`,
        };
      }

      // An empty group cannot satisfy either mode. Failing here beats
      // creating a request that can never complete — and the file or ECO
      // stays in its current state instead of being stranded mid-flow.
      if (seats === 0) {
        return {
          success: false,
          error:
            `Approval step ${step.stepOrder} ("${step.signatureLabel || "Approved"}") uses ` +
            `${step.approvalMode} mode but its group has no members. Add members in ` +
            `Admin → Approval Groups, or change the step to "Any one member".`,
        };
      }
    }
    seatsByStep.set(step.id, seats);
  }

  // Create the approval request. The unique partial index on
  // (tenantId, clientRequestKey) is the second line of defense against
  // a race between the pre-check above and this insert: if another
  // caller landed first, this insert hits 23505 and we re-fetch instead
  // of double-creating.
  const { error: insertErr } = await db.from("approval_requests").insert({
    id: requestId,
    tenantId: params.tenantId,
    type: params.type,
    entityType: params.entityType,
    entityId: params.entityId,
    transitionId: params.transitionId || null,
    requestedById: params.userId,
    workflowId: params.workflowId,
    currentStepOrder: 1,
    status: "PENDING",
    title: params.title,
    description: params.description,
    clientRequestKey: params.clientRequestKey || null,
    createdAt: now,
    updatedAt: now,
  });

  if (insertErr) {
    if (insertErr.code === "23505" && params.clientRequestKey) {
      const { data: existing } = await db
        .from("approval_requests")
        .select("id")
        .eq("tenantId", params.tenantId)
        .eq("clientRequestKey", params.clientRequestKey)
        .maybeSingle();
      if (existing) {
        return {
          success: true,
          requestId: existing.id,
          pendingApproval: true,
          message: "Approval workflow already started",
        };
      }
    }
    // Any other rejection used to fall through to inserting seats for a
    // request row that did not exist.
    return {
      success: false,
      error: `Could not create the approval request: ${insertErr.message}`,
    };
  }

  // Create decisions for every step (only step 1 starts active), using the
  // seat counts worked out above.
  for (const step of steps as WorkflowStep[]) {
    const deadlineAt = step.deadlineHours
      ? new Date(Date.now() + step.deadlineHours * 3600000).toISOString()
      : null;
    const isFirst = step.stepOrder === 1;
    const seats = seatsByStep.get(step.id) ?? 1;

    for (let seat = 0; seat < seats; seat++) {
      const { error } = await db.from("approval_decisions").insert({
        id: uuid(),
        requestId,
        groupId: step.groupId,
        stepId: step.id,
        signatureLabel: step.signatureLabel,
        approvalMode: step.approvalMode,
        deadlineAt: isFirst ? deadlineAt : null, // Only the active step is on the clock
        status: isFirst ? "PENDING" : "WAITING", // WAITING = not yet active
        createdAt: now,
      });

      // Hard failure, for the same reason the empty-group check above is one:
      // a request holding fewer decision rows than the step has seats can
      // never satisfy ALL or MAJORITY. It would sit PENDING with no exit but
      // a recall, and the entity would be stranded pre-transition — which is
      // finding 4 in docs/plans/functional-audit.md, arrived at by a
      // different route.
      //
      // The request row already exists by now, so it is removed on the way
      // out. Left in place it is a PENDING request the entity guard above
      // hands back to every retry as "already started".
      if (error) {
        const leftBehind = await discardRequest(requestId);
        return {
          success: false,
          error:
            `Could not create approval seat ${seat + 1} of ${seats} for step ` +
            `${step.stepOrder}: ${error.message}` +
            (leftBehind
              ? `. The half-created request could not be removed (${leftBehind}) — ` +
                `recall it from the Approvals page before trying again.`
              : ""),
        };
      }
    }
  }

  // Log history
  await addHistory(requestId, "CREATED", params.userId, `Workflow started: ${params.title}`);
  await addHistory(
    requestId,
    "STEP_ACTIVATED",
    null,
    `Step 1: ${(steps[0] as WorkflowStep).group.name} — ${(steps[0] as WorkflowStep).signatureLabel}`
  );

  // Notify step 1 group members
  await notifyApprovalGroupMembers({
    tenantId: params.tenantId,
    groupIds: [(steps[0] as WorkflowStep).groupId],
    title: "Approval Required",
    message: `${params.userFullName} requests approval: "${params.title}"`,
    link: "/approvals",
    refId: requestId,
    actorId: params.userId,
  });

  await logAudit({
    tenantId: params.tenantId,
    userId: params.userId,
    action: `${params.entityType}.approval.requested`,
    entityType: params.entityType,
    entityId: params.entityId,
    details: { title: params.title },
  });

  await supersedeReworkRequests(params, requestId);

  // Names who it went to. "Approval workflow started" told the person who
  // asked nothing about who they were now waiting on.
  return {
    success: true,
    requestId,
    pendingApproval: true,
    message: `Sent for approval to ${(steps[0] as WorkflowStep).group.name}`,
  };
}

/**
 * Close the requests a new one replaces: any for the same entity (and
 * transition) still sitting in REWORK.
 *
 * An ECO sent back for rework is resubmitted by submitting the ECO again,
 * which starts a fresh request. The old one used to stay in REWORK
 * indefinitely, with a Resubmit button on the Approvals page that would put a
 * second request for the same ECO into PENDING next to the new one. Done only
 * once the new request exists, so a start that fails leaves the rework request
 * and its comments where the requester left them.
 */
async function supersedeReworkRequests(
  params: StartWorkflowParams,
  replacedBy: string
): Promise<void> {
  const db = getServiceClient();
  // lint-conventions-allow: unpaged-read — bounded by construction: requests in REWORK for one
  // entity and transition, which is at most one or two.
  let query = db
    .from("approval_requests")
    .select("id")
    .eq("tenantId", params.tenantId)
    .eq("entityType", params.entityType)
    .eq("entityId", params.entityId)
    .eq("status", "REWORK");
  query = params.transitionId
    ? query.eq("transitionId", params.transitionId)
    : query.is("transitionId", null);
  const { data: reworked, error } = await query;
  if (error) {
    log.error(`[approvals] could not look for rework requests replaced by ${replacedBy}`, error);
    return;
  }

  const now = new Date().toISOString();
  for (const old of reworked ?? []) {
    if (old.id === replacedBy) continue;
    const closeFailed = await applied(
      db
        .from("approval_requests")
        .update({ status: "RECALLED", updatedAt: now, completedAt: now })
        .eq("id", old.id)
        .eq("status", "REWORK"),
      `The replaced rework request ${old.id} could not be closed`
    );
    if (closeFailed) {
      log.error(`[approvals] ${closeFailed}`);
      continue;
    }
    await closeOpenSeats({ requestId: old.id }, ["PENDING", "WAITING"]);
    await addHistory(
      old.id,
      "SUPERSEDED",
      params.userId,
      "Replaced by a new approval request after rework"
    );
  }
}
