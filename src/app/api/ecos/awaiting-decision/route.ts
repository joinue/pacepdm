import { withTenant } from "@/lib/api-route";
import { ecosAwaitingDirectDecision } from "@/lib/eco-sign-off";

/**
 * GET /api/ecos/awaiting-decision: ECOs waiting for a decision the caller can
 * make directly on the ECO.
 *
 * In a workspace with no approval workflow assigned to ECOs there are no
 * approval requests for them, so the Approvals page said "All caught up" with
 * an ECO sitting in Submitted. These are listed there under "Needs My Review".
 *
 * Empty for someone without "Approve ECOs", and empty while a workflow governs
 * ECO approval: those ECOs are approval requests, already in the inbox. The
 * permission is read inside the helper because the answer for someone without
 * it is an empty list, not a refusal.
 */
export const GET = withTenant({}, async ({ db, permissions }) =>
  ecosAwaitingDirectDecision(db, permissions)
);
