// Display variants and human-readable labels for ECO enums.
//
// The transition list (`VALID_TRANSITIONS`) is enriched with UI metadata
// (button labels, button variants) on top of the underlying state machine
// in `src/lib/status-flows.ts` — that's why it lives here rather than in
// the shared file.

// Status tone comes from the single definition in components/ui/status-badge.tsx.
// The same ECO status renders here, in global search, and in search results;
// three copies of the map is how they drift apart.
import { STATUS_TONES } from "@/components/ui/status-badge";
import { ECO_REASON_LABELS } from "@/lib/status-flows";

export const statusVariants = STATUS_TONES.eco;
export const priorityVariants = STATUS_TONES.priority;

export const changeTypeLabels: Record<
  string,
  { label: string; variant: "info" | "warning" | "error" }
> = {
  ADD: { label: "Add", variant: "info" },
  MODIFY: { label: "Modify", variant: "warning" },
  REMOVE: { label: "Remove", variant: "error" },
};

/**
 * UI-enriched ECO state transitions. The underlying allowed-states map
 * lives in `src/lib/status-flows.ts` (`ECO_STATUS_FLOW`); this map adds
 * the human-readable button text and Button variant for each transition.
 *
 * Keep these two in sync — if you add a transition here, also add it
 * to the shared status flow.
 */
export const VALID_TRANSITIONS: Record<
  string,
  { status: string; label: string; variant?: "default" | "success" | "destructive" }[]
> = {
  DRAFT: [{ status: "SUBMITTED", label: "Submit for Review", variant: "default" }],
  SUBMITTED: [
    { status: "IN_REVIEW", label: "Begin Review", variant: "default" },
    { status: "APPROVED", label: "Approve", variant: "success" },
    { status: "REJECTED", label: "Reject", variant: "destructive" },
  ],
  IN_REVIEW: [
    { status: "APPROVED", label: "Approve", variant: "success" },
    { status: "REJECTED", label: "Reject", variant: "destructive" },
  ],
  APPROVED: [
    // Named for what it does: it releases everything the ECO carries, and the
    // ECO becomes Implemented as a result. It was "Mark Implemented", which
    // reads as ticking a box. ReleaseChangesDialog lists what it will release.
    { status: "IMPLEMENTED", label: "Release changes", variant: "success" },
    { status: "REJECTED", label: "Reject", variant: "destructive" },
  ],
  REJECTED: [{ status: "DRAFT", label: "Reopen as Draft" }],
  IMPLEMENTED: [{ status: "CLOSED", label: "Close", variant: "default" }],
  CLOSED: [],
};

/**
 * The status buttons an ECO's page offers, given who is looking. The route
 * decides (`/api/ecos/[ecoId]` PUT); this only keeps the page from offering
 * what it would refuse:
 *
 * - Approve and Reject need the "Approve ECOs" permission.
 * - With a workflow assigned to ECOs, a direct Approve is refused (409). A
 *   direct Reject stays: it releases nothing, and it is how such an ECO gets
 *   back to draft.
 * - While an approval request is open, every direct change is refused (409):
 *   the approvers decide on the Approvals page. So nothing is offered.
 * - "Begin Review" is offered only where a workflow is assigned, which may
 *   start on that step. Without one it decided nothing: a submitted ECO is
 *   already waiting on its approvers, and they decide it from where it is.
 */
export function availableTransitions(
  status: string,
  {
    canApprove,
    workflowGoverns,
    requestPending,
  }: {
    canApprove: boolean;
    workflowGoverns: boolean;
    requestPending: boolean;
  }
) {
  if (requestPending) return [];
  return (VALID_TRANSITIONS[status] || []).filter(
    (t) =>
      (canApprove || (t.status !== "APPROVED" && t.status !== "REJECTED")) &&
      !(t.status === "APPROVED" && workflowGoverns) &&
      !(t.status === "IN_REVIEW" && !workflowGoverns)
  );
}

// One definition, in lib/status-flows.ts: the release that carries an ECO's
// reason out of the ECO names it with the same words.
export const reasonLabels = ECO_REASON_LABELS;

export const changeTypeLabelsEco: Record<string, string> = {
  DOCUMENT_ONLY: "Document Only",
  COMPONENT: "Component",
  ASSEMBLY: "Assembly",
  PROCESS: "Process",
};

export const costImpactLabels: Record<string, string> = {
  NONE: "None",
  MINOR: "Minor",
  MODERATE: "Moderate",
  SIGNIFICANT: "Significant",
};

export const dispositionLabels: Record<string, string> = {
  USE_AS_IS: "Use As-Is",
  REWORK: "Rework",
  SCRAP: "Scrap",
  RETURN_TO_VENDOR: "Return to Vendor",
  NOT_APPLICABLE: "N/A",
};

/** When the Delete button shows. The rule lives in status-flows, beside the route's. */
export { ECO_DELETABLE_STATUSES as DELETABLE_STATUSES } from "@/lib/status-flows";

export const approvalStatusConfig: Record<
  string,
  { label: string; variant: "muted" | "warning" | "success" | "error" | "purple" }
> = {
  PENDING: { label: "Pending", variant: "warning" },
  APPROVED: { label: "Approved", variant: "success" },
  REJECTED: { label: "Rejected", variant: "error" },
  RECALLED: { label: "Recalled", variant: "muted" },
  REWORK: { label: "Rework", variant: "purple" },
  WAITING: { label: "Waiting", variant: "muted" },
  // A seat its step resolved without. Missing, it rendered as "Pending".
  NOT_NEEDED: { label: "Not needed", variant: "muted" },
};

export const modeLabels: Record<string, string> = {
  ANY: "Any one member",
  ALL: "All members",
  MAJORITY: "Majority",
};
