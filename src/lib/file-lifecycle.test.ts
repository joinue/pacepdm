import { describe, it, expect } from "vitest";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { ScopedDb } from "./tenant-db";
import { listNames, loadFileLifecycle, orderTransitions, stepsToRelease } from "./file-lifecycle";

/**
 * Where a file can go next, the move toward release first, and what it is
 * waiting on. The file panel draws its buttons and its banner from this.
 */

// The lifecycle a new workspace is given.
const FLOW = [
  { id: "t-obsolete-wip", name: "Obsolete", from: "WIP", to: "Obsolete" },
  { id: "t-submit", name: "Submit for Review", from: "WIP", to: "In Review" },
  { id: "t-reject", name: "Reject", from: "In Review", to: "WIP" },
  { id: "t-release", name: "Approve & Release", from: "In Review", to: "Released" },
  { id: "t-revise", name: "Revise", from: "Released", to: "WIP" },
  { id: "t-obsolete", name: "Obsolete", from: "Released", to: "Obsolete" },
];

describe("stepsToRelease", () => {
  it("counts the moves from each state to the released one", () => {
    const steps = stepsToRelease(FLOW);
    expect(steps.get("Released")).toBe(0);
    expect(steps.get("In Review")).toBe(1);
    expect(steps.get("WIP")).toBe(2);
    expect(steps.has("Obsolete")).toBe(false);
  });

  it("is empty for a lifecycle with no released state", () => {
    expect(stepsToRelease([{ from: "Draft", to: "Final" }]).size).toBe(0);
  });
});

describe("orderTransitions", () => {
  const names = (from: string) => orderTransitions(FLOW, from).map((t) => t.name);
  const toward = (from: string) =>
    orderTransitions(FLOW, from)
      .filter((t) => t.towardRelease)
      .map((t) => t.name);

  it("puts the move toward release first, whatever order the rows came in", () => {
    expect(names("WIP")).toEqual(["Submit for Review", "Obsolete"]);
    expect(names("In Review")).toEqual(["Approve & Release", "Reject"]);
  });

  it("marks only the move that gets closer to release", () => {
    expect(toward("WIP")).toEqual(["Submit for Review"]);
    expect(toward("In Review")).toEqual(["Approve & Release"]);
  });

  it("calls nothing out of the released state a move toward release", () => {
    expect(toward("Released")).toEqual([]);
    expect(names("Released").sort()).toEqual(["Obsolete", "Revise"]);
  });

  it("has nothing for a state with no way out", () => {
    expect(orderTransitions(FLOW, "Obsolete")).toEqual([]);
  });
});

describe("loadFileLifecycle", () => {
  const LIFECYCLE = "lc-1";
  const transitionRows = FLOW.map((t) => ({
    id: t.id,
    name: t.name,
    lifecycleId: LIFECYCLE,
    fromState: { name: t.from },
    toState: { name: t.to },
  }));
  const workflow = (id: string, isActive = true) => ({ id, name: "Release sign-off", isActive });

  function setup(extra: Record<string, Record<string, unknown>[]> = {}) {
    const fake = createFakeSupabase({
      lifecycle_transitions: [
        ...transitionRows,
        // Another lifecycle's transition is never offered.
        { ...transitionRows[1], id: "t-foreign", lifecycleId: "lc-2" },
      ],
      approval_workflow_assignments: [
        { id: "a1", transitionId: "t-release", workflow: workflow("wf-1") },
      ],
      approval_workflow_steps: [
        { workflowId: "wf-1", stepOrder: 2, group: { name: "Quality" } },
        { workflowId: "wf-1", stepOrder: 1, group: { name: "Approvers" } },
      ],
      approval_requests: [],
      ...extra,
    });
    return fake.client as unknown as ScopedDb;
  }
  const file = (lifecycleState: string) => ({ id: "f1", lifecycleId: LIFECYCLE, lifecycleState });

  it("says which move needs approval, and from which groups", async () => {
    const result = await loadFileLifecycle(setup(), file("In Review"));

    expect(result.fromState).toBe("In Review");
    expect(result.transitions).toEqual([
      {
        id: "t-release",
        name: "Approve & Release",
        toState: { name: "Released" },
        towardRelease: true,
        approval: {
          workflowName: "Release sign-off",
          groups: expect.arrayContaining(["Approvers", "Quality"]),
        },
      },
      {
        id: "t-reject",
        name: "Reject",
        toState: { name: "WIP" },
        towardRelease: false,
        approval: null,
      },
    ]);
    expect(result.pending).toBeNull();
  });

  it("does not promise an approval from a workflow that is switched off", async () => {
    const db = setup({
      approval_workflow_assignments: [
        { id: "a1", transitionId: "t-release", workflow: workflow("wf-1", false) },
      ],
    });
    const result = await loadFileLifecycle(db, file("In Review"));
    expect(result.transitions[0].approval).toBeNull();
  });

  it("reports the open request: who asked, and whose decision is still open", async () => {
    const db = setup({
      approval_requests: [
        {
          id: "req-1",
          title: "Approve & Release: bracket.pdf",
          entityType: "file",
          entityId: "f1",
          status: "PENDING",
          createdAt: "2026-12-16T10:00:00Z",
          requestedBy: { fullName: "Carol" },
          decisions: [
            { status: "APPROVED", group: { name: "Design" } },
            { status: "PENDING", group: { name: "Approvers" } },
            { status: "PENDING", group: { name: "Approvers" } },
            { status: "WAITING", group: { name: "Quality" } },
          ],
        },
        // Finished, or about another file: not this file's open request.
        { id: "req-0", entityType: "file", entityId: "f1", status: "RECALLED", decisions: [] },
        { id: "req-2", entityType: "file", entityId: "f2", status: "PENDING", decisions: [] },
      ],
    });

    expect((await loadFileLifecycle(db, file("In Review"))).pending).toEqual({
      requestId: "req-1",
      title: "Approve & Release: bracket.pdf",
      requestedBy: "Carol",
      requestedAt: "2026-12-16T10:00:00Z",
      waitingOn: ["Approvers"],
    });
  });

  it("has no moves for a file with no lifecycle", async () => {
    const result = await loadFileLifecycle(setup(), {
      id: "f1",
      lifecycleId: null,
      lifecycleState: "WIP",
    });
    expect(result.transitions).toEqual([]);
  });
});

describe("listNames", () => {
  it("reads as a sentence would", () => {
    expect(listNames([])).toBe("");
    expect(listNames(["Approvers"])).toBe("Approvers");
    expect(listNames(["Design", "Quality"])).toBe("Design and Quality");
    expect(listNames(["Design", "Quality", "Safety"])).toBe("Design, Quality and Safety");
  });
});
