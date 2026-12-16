import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Where a file can go next and what it is waiting on. The shapes are built in
 * lib/file-lifecycle.ts (tested there); this checks the route gates on the
 * file and reads the file's own lifecycle and state, not ones a caller names.
 */

const state: { fake: FakeSupabase; user: unknown; visible: boolean } = {
  fake: createFakeSupabase(),
  user: null,
  visible: true,
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => actual.openScope()),
    canViewFolder: () => state.visible,
  };
});

import { GET } from "./route";

const FILE = "11111111-1111-4111-8111-111111111111";
const get = () =>
  GET(new NextRequest(`http://localhost/api/files/${FILE}/transitions`), {
    params: Promise.resolve({ fileId: FILE }),
  });

beforeEach(() => {
  state.visible = true;
  state.user = { id: "u1", tenantId: "tenant-1", role: { permissions: ["file.view"] } };
  state.fake = createFakeSupabase({
    files: [
      {
        id: FILE,
        tenantId: "tenant-1",
        folderId: "folder-1",
        deletedAt: null,
        lifecycleId: "lc-1",
        lifecycleState: "In Review",
      },
    ],
    lifecycle_transitions: [
      {
        id: "t-release",
        name: "Approve & Release",
        lifecycleId: "lc-1",
        fromState: { name: "In Review" },
        toState: { name: "Released" },
      },
      {
        id: "t-submit",
        name: "Submit for Review",
        lifecycleId: "lc-1",
        fromState: { name: "WIP" },
        toState: { name: "In Review" },
      },
    ],
    approval_workflow_assignments: [
      {
        id: "a1",
        tenantId: "tenant-1",
        transitionId: "t-release",
        workflow: { id: "wf-1", name: "Release sign-off", isActive: true },
      },
    ],
    approval_workflow_steps: [{ workflowId: "wf-1", stepOrder: 1, group: { name: "Approvers" } }],
    approval_requests: [],
  });
});

describe("GET /api/files/[fileId]/transitions", () => {
  it("gives the moves out of the file's own state, with who has to approve", async () => {
    const body = await (await get()).json();

    expect(body.fromState).toBe("In Review");
    expect(body.transitions).toEqual([
      {
        id: "t-release",
        name: "Approve & Release",
        toState: { name: "Released" },
        towardRelease: true,
        approval: { workflowName: "Release sign-off", groups: ["Approvers"] },
      },
    ]);
    expect(body.pending).toBeNull();
  });

  it("is a 404 for a file in a folder the caller cannot see", async () => {
    state.visible = false;
    expect((await get()).status).toBe(404);
  });

  it("is a 404 for another tenant's file", async () => {
    state.fake.tables.files[0].tenantId = "tenant-2";
    expect((await get()).status).toBe(404);
  });

  it("is a 401 without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });
});
