import { describe, expect, it } from "vitest";
import { availableTransitions } from "./constants";

const labels = (status: string, opts: Parameters<typeof availableTransitions>[1]) =>
  availableTransitions(status, opts).map((t) => t.label);

describe("availableTransitions", () => {
  const approver = { canApprove: true, workflowGoverns: false, requestPending: false };

  /**
   * Without a workflow, "Begin Review" was a second click by the author that
   * decided nothing. A submitted ECO is decided as it stands.
   */
  it("lets an approver decide a submitted ECO directly when no workflow governs", () => {
    expect(labels("SUBMITTED", approver)).toEqual(["Approve", "Reject"]);
  });

  it("keeps Begin Review where a workflow is assigned, which may start on that step", () => {
    expect(labels("SUBMITTED", { ...approver, workflowGoverns: true })).toEqual([
      "Begin Review",
      "Reject",
    ]);
  });

  it("offers nothing while an approval request is open, since the route refuses every change", () => {
    for (const status of ["SUBMITTED", "IN_REVIEW", "APPROVED"]) {
      expect(labels(status, { ...approver, workflowGoverns: true, requestPending: true })).toEqual(
        []
      );
    }
  });

  it("keeps Reject but not Approve when a workflow governs and nothing is pending", () => {
    expect(labels("IN_REVIEW", { ...approver, workflowGoverns: true })).toEqual(["Reject"]);
  });

  it("hides the decisions from someone who cannot approve", () => {
    expect(labels("SUBMITTED", { ...approver, canApprove: false })).toEqual([]);
    expect(labels("SUBMITTED", { ...approver, canApprove: false, workflowGoverns: true })).toEqual([
      "Begin Review",
    ]);
    expect(labels("IN_REVIEW", { ...approver, canApprove: false })).toEqual([]);
  });
});
