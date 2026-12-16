import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { EcoApprovalTab } from "./eco-approval-tab";
import type { ApprovalData, ApprovalDecision, EcoSignOff } from "../types";

/**
 * A resolved step now closes the seats it no longer needs as `NOT_NEEDED`
 * (see closeOpenSeats in lib/approval-engine.ts). The row renderer falls back
 * to the PENDING config for a status it does not know, so without a label for
 * it a closed seat read as "Pending" — the one thing it is not.
 */

function seat(id: string, status: string, decider: string | null): ApprovalDecision {
  return {
    id,
    status,
    signatureLabel: "Engineering sign-off",
    approvalMode: "MAJORITY",
    comment: null,
    decidedAt: decider ? "2026-09-10T12:00:00.000Z" : null,
    deadlineAt: null,
    group: { name: `Engineering ${id}` },
    decider: decider ? { fullName: decider } : null,
    step: { stepOrder: 1, signatureLabel: "Engineering sign-off" },
  };
}

const approval: ApprovalData = {
  id: "req-1",
  title: "ECO-0042: Bracket change",
  status: "APPROVED",
  currentStepOrder: 1,
  createdAt: "2026-09-09T12:00:00.000Z",
  completedAt: "2026-09-10T12:00:00.000Z",
  requestedBy: { fullName: "Alice", email: "alice@example.com" },
  workflow: { name: "ECO review" },
  decisions: [
    seat("a", "APPROVED", "Alice"),
    seat("b", "APPROVED", "Bob"),
    seat("c", "NOT_NEEDED", null),
  ],
  timeline: [],
};

describe("EcoApprovalTab", () => {
  it("labels a seat its step resolved without as not needed, not pending", () => {
    render(
      <EcoApprovalTab
        approval={approval}
        signOff={null}
        ecoStatus="APPROVED"
        canManageWorkflows={false}
        loading={false}
      />
    );

    const closedRow = screen.getByText("Engineering c").parentElement!;
    expect(within(closedRow).getByText("Not needed")).toBeInTheDocument();
    expect(screen.queryByText("Pending")).not.toBeInTheDocument();
  });
});

/**
 * An ECO decided without a workflow. The tab read "No approval request —
 * Submit the ECO to start an approval workflow (if one is configured)" before
 * and after it was approved, so the ECO showed no sign-off at all.
 */
describe("EcoApprovalTab — an ECO decided directly", () => {
  const signOff = (over: Partial<EcoSignOff> = {}): EcoSignOff => ({
    workflow: null,
    decisions: [],
    approvers: [
      { id: "u-ana", name: "Ana Ruiz" },
      { id: "u-ben", name: "Ben Okafor" },
    ],
    ...over,
  });
  const tab = (s: EcoSignOff | null, over: { status?: string; admin?: boolean } = {}) =>
    render(
      <EcoApprovalTab
        approval={null}
        signOff={s}
        ecoStatus={over.status ?? "APPROVED"}
        canManageWorkflows={over.admin ?? false}
        loading={false}
      />
    );

  it("shows who approved it, and their comment", () => {
    tab(
      signOff({
        decisions: [
          {
            id: "a1",
            status: "APPROVED",
            by: "Ben Okafor",
            byAuthor: false,
            at: "2026-12-16T16:34:15.000Z",
            comment: "Checked against the stack-up",
          },
        ],
      })
    );
    expect(screen.getByText(/Approved by Ben Okafor on/)).toBeInTheDocument();
    expect(screen.getByText(/Checked against the stack-up/)).toBeInTheDocument();
    expect(screen.queryByText("No approval request")).not.toBeInTheDocument();
    expect(screen.queryByText(/also the person who raised/)).not.toBeInTheDocument();
  });

  /** Recorded, not refused: docs/decisions/self-approval.md. */
  it("says when the approver is also the author", () => {
    tab(
      signOff({
        decisions: [
          {
            id: "a1",
            status: "APPROVED",
            by: "Ana Ruiz",
            byAuthor: true,
            at: "2026-12-16T16:34:15.000Z",
            comment: null,
          },
        ],
      })
    );
    expect(
      screen.getByText("The approver is also the person who raised this ECO.")
    ).toBeInTheDocument();
  });

  it("shows a rejection with its reason", () => {
    tab(
      signOff({
        decisions: [
          {
            id: "a1",
            status: "REJECTED",
            by: "Ben Okafor",
            byAuthor: false,
            at: "2026-12-16T16:34:15.000Z",
            comment: "Tolerance missing on the bore",
          },
        ],
      }),
      { status: "REJECTED" }
    );
    expect(screen.getByText(/Rejected by Ben Okafor on/)).toBeInTheDocument();
    expect(screen.getByText(/Tolerance missing on the bore/)).toBeInTheDocument();
  });

  it("says nobody has to approve through a workflow, and names who can approve", () => {
    tab(signOff(), { status: "SUBMITTED" });
    expect(screen.getByText("Waiting for a decision")).toBeInTheDocument();
    expect(
      screen.getByText(/No approval workflow is assigned to ECOs, so anyone with the Approve ECOs/)
    ).toHaveTextContent("That is 2 people: Ana Ruiz, Ben Okafor.");
  });

  it("points an admin at Admin → Workflows, and nobody else", () => {
    const { unmount } = tab(signOff(), { admin: true });
    expect(screen.getByRole("link", { name: /assign a workflow to ECOs/ })).toHaveAttribute(
      "href",
      "/admin/workflows"
    );
    unmount();
    tab(signOff());
    expect(screen.queryByRole("link", { name: /assign a workflow/ })).not.toBeInTheDocument();
  });

  it("says approvals go through the workflow when one governs", () => {
    tab(signOff({ workflow: { name: "Standard ECO Approval" } }), { status: "DRAFT" });
    expect(screen.getByText(/go through the “Standard ECO Approval” workflow/)).toBeInTheDocument();
    expect(screen.queryByText(/No approval workflow is assigned/)).not.toBeInTheDocument();
  });
});
