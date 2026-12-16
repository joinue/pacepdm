import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * "In Review" was a label: the file could still be checked out and changed
 * while someone reviewed it, and nobody was told it was waiting.
 */

const state: { fake: FakeSupabase } = { fake: createFakeSupabase() };
const notices = vi.hoisted(() => ({
  notifyApprovalGroupMembers: vi.fn(),
  notifyPermissionHolders: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/notifications", () => notices);

import {
  isReviewState,
  notifyFileInReview,
  reviewStateRefusal,
  type LifecycleShape,
} from "./file-review-lock";

// The lifecycle a new workspace is given.
const seeded: LifecycleShape = {
  states: [
    { name: "WIP", isInitial: true },
    { name: "In Review", isInitial: false },
    { name: "Released", isInitial: false },
    { name: "Obsolete", isInitial: false },
  ],
  transitions: [
    { id: "t-submit", from: "WIP", to: "In Review" },
    { id: "t-release", from: "In Review", to: "Released" },
    { id: "t-reject", from: "In Review", to: "WIP" },
    { id: "t-revise", from: "Released", to: "WIP" },
  ],
};

describe("isReviewState", () => {
  it("is the state one move from released, whatever it is called", () => {
    expect(isReviewState("In Review", seeded)).toBe(true);
    const renamed: LifecycleShape = {
      states: [
        { name: "Draft", isInitial: true },
        { name: "Checked", isInitial: false },
        { name: "Released", isInitial: false },
      ],
      transitions: [
        { id: "a", from: "Draft", to: "Checked" },
        { id: "b", from: "Checked", to: "Released" },
      ],
    };
    expect(isReviewState("Checked", renamed)).toBe(true);
    expect(isReviewState("Draft", renamed)).toBe(false);
  });

  it("is never where files start, even when that state releases directly", () => {
    const direct: LifecycleShape = {
      states: [
        { name: "WIP", isInitial: true },
        { name: "Released", isInitial: false },
      ],
      transitions: [{ id: "a", from: "WIP", to: "Released" }],
    };
    expect(isReviewState("WIP", direct)).toBe(false);
  });

  it("is not work in progress, released or obsolete", () => {
    expect(isReviewState("WIP", seeded)).toBe(false);
    expect(isReviewState("Released", seeded)).toBe(false);
    expect(isReviewState("Obsolete", seeded)).toBe(false);
  });
});

function seedDatabase() {
  state.fake = createFakeSupabase({
    lifecycle_states: seeded.states.map((s) => ({ ...s, lifecycleId: "lc-1" })),
    lifecycle_transitions: seeded.transitions.map((t) => ({
      id: t.id,
      lifecycleId: "lc-1",
      fromState: { name: t.from },
      toState: { name: t.to },
    })),
    approval_workflow_assignments: [],
    approval_workflow_steps: [],
  });
}

describe("reviewStateRefusal", () => {
  beforeEach(seedDatabase);
  const file = (lifecycleState: string) => ({
    name: "bracket-drawing.pdf",
    lifecycleId: "lc-1",
    lifecycleState,
  });

  it("refuses a change to a file waiting to be released, and says the way out", async () => {
    expect(await reviewStateRefusal(file("In Review"), "checked out")).toBe(
      "bracket-drawing.pdf is In Review, waiting to be released, so it cannot be checked out. " +
        "Send it back to work in progress first, then change it."
    );
  });

  it("leaves work in progress alone, and a file with no lifecycle", async () => {
    expect(await reviewStateRefusal(file("WIP"), "checked out")).toBeNull();
    expect(
      await reviewStateRefusal({ ...file("In Review"), lifecycleId: null }, "checked out")
    ).toBeNull();
  });
});

describe("notifyFileInReview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    seedDatabase();
  });
  const arrived = {
    tenantId: "t1",
    fileId: "f1",
    fileName: "bracket-drawing.pdf",
    state: "In Review",
    shape: seeded,
    actorId: "u-ana",
    actorFullName: "Ana",
  };

  it("tells the group the release will go to, when a workflow governs it", async () => {
    state.fake.tables.approval_workflow_assignments = [
      {
        id: "a1",
        tenantId: "t1",
        transitionId: "t-release",
        workflow: { id: "wf", isActive: true },
      },
    ];
    state.fake.tables.approval_workflow_steps = [
      { workflowId: "wf", stepOrder: 1, groupId: "g-approvers" },
      { workflowId: "wf", stepOrder: 2, groupId: "g-quality" },
    ];

    await notifyFileInReview(arrived);

    expect(notices.notifyApprovalGroupMembers).toHaveBeenCalledWith(
      expect.objectContaining({
        groupIds: ["g-approvers"],
        actorId: "u-ana",
        link: "/vault?fileId=f1",
        message:
          'Ana sent "bracket-drawing.pdf" for review. It is In Review, waiting to be released.',
      })
    );
    expect(notices.notifyPermissionHolders).not.toHaveBeenCalled();
  });

  it("tells whoever may change a file's state, when no workflow does", async () => {
    await notifyFileInReview(arrived);

    expect(notices.notifyPermissionHolders).toHaveBeenCalledWith(
      expect.objectContaining({ permission: "file.transition", actorId: "u-ana" })
    );
    expect(notices.notifyApprovalGroupMembers).not.toHaveBeenCalled();
  });
});
