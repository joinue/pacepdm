/**
 * Helpers the engine's operations share: the compare-and-swap that settles a
 * step, closing seats, the request history, and the guards against deciding a
 * seat that no longer counts.
 *
 * Part of the approval engine. Nothing outside src/lib/approvals/ should
 * import from here.
 */

import { getServiceClient } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";
import { v4 as uuid } from "uuid";
import { ecoAwaitsApproval } from "@/lib/status-flows";

/**
 * Why a PENDING seat can no longer be decided, or null when it can.
 *
 * A seat's own status is not enough. A MAJORITY step resolves before every
 * seat has voted, and those seats used to stay PENDING: approving one after
 * step 2 had started was evaluated as the last step and completed the request
 * with step 2 never decided, and rejecting one after completion — even after
 * the ECO was implemented — rejected the request and wrote REJECTED onto the
 * ECO. Resolved steps now close their seats (`closeOpenSeats`), but rows left
 * open before that change still exist, and a race can still produce one.
 */
export function staleSeatRefusal(decision: {
  step?: { stepOrder: number } | null;
  request: { status: string; currentStepOrder: number | null };
}): string | null {
  const { request } = decision;
  if (request.status !== "PENDING") {
    return request.status === "REWORK"
      ? "This request has been sent back for rework. It can be decided again once it is resubmitted."
      : `This request is already ${request.status.toLowerCase()} and no longer needs a decision.`;
  }
  const currentStep = request.currentStepOrder || 1;
  const seatStep = decision.step?.stepOrder;
  if (seatStep === undefined) {
    return (
      "This approval's workflow step has been removed, so it cannot be decided. " +
      "Ask the requester to recall the request and submit it again."
    );
  }
  if (seatStep !== currentStep) {
    return (
      `This approval belongs to step ${seatStep}, but the request is at step ` +
      `${currentStep}, so it no longer needs a decision.`
    );
  }
  return null;
}

/**
 * Resolve the step a request is at: approve, reject, or advance it.
 *
 * A compare-and-swap on the request still being PENDING at that step. Two
 * deciding votes landing together both see the step as resolved, and a recall
 * can land between a claim and its resolution; whichever write matches the
 * row wins, and `won: false` tells the loser to stop before any side effect.
 */
export async function settleStep(
  requestId: string,
  stepOrder: number,
  changes: Record<string, unknown>,
  what: string
): Promise<{ error: string } | { won: boolean }> {
  const db = getServiceClient();
  const { data, error } = await db
    .from("approval_requests")
    .update(changes)
    .eq("id", requestId)
    .eq("status", "PENDING")
    .eq("currentStepOrder", stepOrder)
    .select("id")
    .maybeSingle();
  if (error) return { error: `${what}: ${error.message}` };
  return { won: !!data };
}

/**
 * The answer for a decision whose vote landed but whose step had already been
 * resolved by the time it tried to resolve it. The vote stands on its seat; it
 * simply changed nothing.
 */
export async function settledElsewhere(requestId: string): Promise<{
  success: true;
  requestComplete: boolean;
  requestStatus: string;
  stepResolved: boolean;
  warning: string;
  error?: undefined;
}> {
  const db = getServiceClient();
  const { data } = await db
    .from("approval_requests")
    .select("status")
    .eq("id", requestId)
    .maybeSingle();
  const requestStatus: string = data?.status ?? "PENDING";
  return {
    success: true,
    requestComplete: requestStatus !== "PENDING",
    requestStatus,
    stepResolved: true,
    warning:
      "Your decision was recorded, but this step had already been settled by another " +
      "decision, so it changed nothing.",
  };
}

/**
 * Close the seats a resolved step, or a finished request, no longer needs.
 *
 * Without this a MAJORITY step that resolved at two of three left the third
 * seat PENDING — in that approver's inbox, in the badge count, in the overdue
 * reminder sweep (all of which read `status = 'PENDING'`) and, worst, still
 * decidable. See `staleSeatRefusal` for what deciding one did.
 *
 * `NOT_NEEDED` rather than recall's `RECALLED`: nobody withdrew anything, the
 * step just stopped waiting for this vote. The column is TEXT with no CHECK.
 *
 * Logged rather than returned. By the time this runs the request has already
 * moved, and failing here would skip activating the next step or applying the
 * outcome, which is the worse half-state; a seat left open is refused by
 * `staleSeatRefusal` regardless.
 */
export async function closeOpenSeats(
  scope: { requestId: string; stepId?: string },
  statuses: string[]
) {
  const db = getServiceClient();
  let seats = db
    .from("approval_decisions")
    .update({ status: "NOT_NEEDED" })
    .eq("requestId", scope.requestId);
  if (scope.stepId) seats = seats.eq("stepId", scope.stepId);
  const { error } = await seats.in("status", statuses);
  if (error) {
    log.error("[approvals] failed to close open seats", error, { requestId: scope.requestId });
  }
}

/**
 * How many of these users are active members of the tenant. Falls back to
 * counting everyone if the read fails, which is the old behaviour rather
 * than a request that cannot start.
 */
export async function countActive(
  db: ReturnType<typeof getServiceClient>,
  tenantId: string,
  userIds: string[]
): Promise<number> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return 0;
  const { data, error } = await db
    .from("tenant_users")
    .select("id")
    .eq("tenantId", tenantId)
    .eq("isActive", true)
    .in("id", unique);
  if (error) {
    log.warn("[approvals] could not check group members", { tenantId, reason: error.message });
    return unique.length;
  }
  return (data ?? []).length;
}

/**
 * Put an ECO whose approval request was recalled or sent back for rework back
 * into DRAFT, and audit the move.
 *
 * Conditional on the ECO still being in the status it was read in, and only
 * from the statuses an approval can be out in, so an ECO that moved on
 * meanwhile is left alone. Returns null when it moved or had nothing to do,
 * or a message when the write failed — the caller's own action has already
 * landed, so this is a warning, not an error.
 */
export async function returnEcoToDraft(
  tenantId: string,
  ecoId: string,
  userId: string,
  cause: "recalled" | "rework"
): Promise<string | null> {
  const db = getServiceClient();
  const { data: eco, error: readError } = await db
    .from("ecos")
    .select("ecoNumber, status")
    .eq("id", ecoId)
    .eq("tenantId", tenantId)
    .is("deletedAt", null)
    .maybeSingle();
  if (readError) {
    return `The ECO could not be read to move it back to Draft: ${readError.message}`;
  }
  if (!eco || !ecoAwaitsApproval(eco.status)) return null;

  const { data: moved, error: moveError } = await db
    .from("ecos")
    .update({ status: "DRAFT", updatedAt: new Date().toISOString() })
    .eq("id", ecoId)
    .eq("tenantId", tenantId)
    .eq("status", eco.status)
    .select("id")
    .maybeSingle();
  if (moveError) {
    return `${eco.ecoNumber} could not be moved back to Draft: ${moveError.message}`;
  }
  if (!moved) return null;

  await logAudit({
    tenantId,
    userId,
    action: "eco.status_change",
    entityType: "eco",
    entityId: ecoId,
    details: {
      ecoNumber: eco.ecoNumber,
      from: eco.status,
      to: "DRAFT",
      reason: cause === "recalled" ? "approval_request_recalled" : "rework_requested",
    },
  });
  return null;
}

/**
 * Remove a request that failed partway through creation, seats first.
 * Returns null when it is gone, or the reason it is not.
 */
export async function discardRequest(requestId: string): Promise<string | null> {
  const db = getServiceClient();
  const { error: seatsError } = await db
    .from("approval_decisions")
    .delete()
    .eq("requestId", requestId);
  if (seatsError) return seatsError.message;
  const { error: requestError } = await db.from("approval_requests").delete().eq("id", requestId);
  return requestError ? requestError.message : null;
}

/**
 * Apply one write, and describe the failure rather than discarding it.
 *
 * Returns null when the write landed, and a message naming what did not
 * happen when it did not. Callers turn that into their own `{ error }`.
 *
 * A rejected UPDATE is the quietest of the three write failures: nothing is
 * missing afterwards, the row still reads fine, and the only symptom is that
 * it holds the value it held before. In this file that means a request that
 * reports approved and stays PENDING, or a step that reports activated while
 * every seat on it is still WAITING and nobody can act.
 */
export async function applied(
  write: PromiseLike<{ error: { message: string } | null }>,
  what: string
): Promise<string | null> {
  const { error } = await write;
  return error ? `${what}: ${error.message}` : null;
}

export async function addHistory(
  requestId: string,
  event: string,
  userId: string | null,
  details: string
) {
  const db = getServiceClient();
  const { error } = await db.from("approval_history").insert({
    id: uuid(),
    requestId,
    event,
    userId,
    details,
    createdAt: new Date().toISOString(),
  });

  // Logged rather than thrown, on the same reasoning as logAudit: every
  // caller runs this *after* the decision it describes, so throwing would
  // fail a transition that already happened. A gap in the timeline is bad;
  // an approval that reports failure after approving is worse.
  if (error) {
    log.error(`[approvals] failed to record ${event} in the request history`, error, { requestId });
  }
}
