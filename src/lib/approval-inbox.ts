import { selectAllIn } from "@/lib/paged-query";
import type { ScopedDb } from "@/lib/tenant-db";

/**
 * What "waiting on me" means, for the approvals inbox, its badge and the home
 * page: one entry per open request the caller can still act on.
 *
 * Seats are rows in `approval_decisions`, and an ALL or MAJORITY step holds
 * one per member of its group (lib/approvals/start.ts). Counting seats showed
 * every member of a five-person group five cards for one request, and once
 * they had approved, the four seats left open still showed, though the
 * one-vote-per-person guard refuses a second vote. So seats are collapsed to
 * their request, and a step the caller has already decided is dropped.
 */

export interface InboxSeat {
  stepId?: string | null;
  request?: { id: string; status?: string } | null;
}

const stepKey = (requestId: string, stepId: string) => `${requestId}:${stepId}`;

/**
 * The steps, as `requestId:stepId`, on which the caller has already cast
 * their vote, among the given requests.
 */
export async function decidedSteps(
  db: ScopedDb,
  tenantUserId: string,
  requestIds: readonly string[]
): Promise<Set<string>> {
  if (requestIds.length === 0) return new Set();
  // lint-conventions-allow: child-table-direct-query — filtered by the caller's
  // own tenant_users.id, and the request ids came from a read already
  // scoped through the caller's group memberships.
  const rows = await selectAllIn<{ requestId: string; stepId: string | null }>(
    requestIds,
    (chunk, from, to) =>
      db
        .from("approval_decisions")
        .select("requestId, stepId")
        .in("requestId", chunk)
        .eq("deciderId", tenantUserId)
        .order("id")
        .range(from, to)
  );
  return new Set(rows.filter((r) => r.stepId).map((r) => stepKey(r.requestId, r.stepId!)));
}

/**
 * One seat per open request, in the order given, leaving out requests that
 * are no longer PENDING and steps the caller has already decided.
 */
export function collapseSeats<T extends InboxSeat>(
  seats: readonly T[],
  decided: ReadonlySet<string>
): Array<T & { request: NonNullable<T["request"]> }> {
  const byRequest = new Map<string, T & { request: NonNullable<T["request"]> }>();
  for (const seat of seats) {
    const request = seat.request;
    if (!request || request.status !== "PENDING") continue;
    if (seat.stepId && decided.has(stepKey(request.id, seat.stepId))) continue;
    if (!byRequest.has(request.id)) {
      byRequest.set(request.id, seat as T & { request: NonNullable<T["request"]> });
    }
  }
  return [...byRequest.values()];
}

/** `collapseSeats`, with the caller's decided steps looked up first. */
export async function openSeatsFor<T extends InboxSeat>(
  db: ScopedDb,
  tenantUserId: string,
  seats: readonly T[]
): Promise<Array<T & { request: NonNullable<T["request"]> }>> {
  const requestIds = [
    ...new Set(seats.filter((s) => s.request?.status === "PENDING").map((s) => s.request!.id)),
  ];
  return collapseSeats(seats, await decidedSteps(db, tenantUserId, requestIds));
}
