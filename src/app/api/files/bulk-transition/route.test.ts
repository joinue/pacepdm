import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Moving many files through one lifecycle transition. Each refusal is
 * per-file and reported, so one file that cannot move never stops the rest
 * or is counted as moved; another tenant's file reads as "not found", like
 * an id that does not exist; and a transition with an approval workflow is
 * refused outright, because each file needs its own request.
 */

const state: {
  fake: FakeSupabase;
  user: unknown;
  workflow: unknown;
  lockedFiles: Set<string>;
} = { fake: createFakeSupabase(), user: null, workflow: null, lockedFiles: new Set() };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/approval-engine", () => ({
  findWorkflowForTrigger: vi.fn(async () => state.workflow),
}));
vi.mock("@/lib/eco-content-lock", () => ({
  lockingEcoForFile: vi.fn(async (_t: string, fileId: string) =>
    state.lockedFiles.has(fileId)
      ? { id: "eco-1", ecoNumber: "ECO-0003", status: "APPROVED" }
      : null
  ),
}));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

import { POST } from "./route";

const T = "tenant-1";
const TXN = "txn-release";

const file = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: T,
  name: `${id}.sldprt`,
  folderId: "folder-1",
  revision: "A",
  lifecycleId: "lc-1",
  lifecycleState: "In Review",
  isCheckedOut: false,
  deletedAt: null,
  ...over,
});

const post = (fileIds: string[], transitionId = TXN) =>
  POST(
    new NextRequest("http://localhost/api/files/bulk-transition", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileIds, transitionId }),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  state.user = { id: "u1", tenantId: T, role: { permissions: ["file.transition"] } };
  state.workflow = null;
  state.lockedFiles = new Set();
  state.fake = createFakeSupabase({
    lifecycle_transitions: [
      {
        id: TXN,
        lifecycleId: "lc-1",
        fromState: { name: "In Review" },
        toState: { name: "Released" },
        lifecycle: { tenantId: T },
      },
      {
        id: "txn-theirs",
        lifecycleId: "lc-x",
        fromState: { name: "In Review" },
        toState: { name: "Released" },
        lifecycle: { tenantId: "tenant-OTHER" },
      },
    ],
    files: [
      file("a"),
      file("b", { isCheckedOut: true }),
      file("c", { tenantId: "tenant-OTHER" }),
      file("d", { lifecycleState: "WIP" }),
      file("e"),
    ],
  });
});

const stateOf = (id: string) => state.fake.tables["files"].find((f) => f.id === id)?.lifecycleState;

describe("POST /api/files/bulk-transition", () => {
  it("moves the files that can move and says why each other one did not", async () => {
    state.lockedFiles = new Set(["e"]);
    const res = await post(["a", "b", "c", "d", "e"]);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.transitioned).toBe(1);
    expect(stateOf("a")).toBe("Released");
    expect(body.errors).toEqual([
      "b.sldprt: checked out",
      "File c: not found",
      "d.sldprt: not in In Review state",
      "e.sldprt: on ECO-0003, which will release it",
    ]);
    // Another tenant's file is untouched, and freezes nothing.
    expect(stateOf("c")).toBe("In Review");
  });

  it("freezes a file it releases", async () => {
    await post(["a"]);
    expect(state.fake.tables["files"].find((f) => f.id === "a")?.isFrozen).toBe(true);
  });

  it("refuses a transition that has an approval workflow", async () => {
    state.workflow = { id: "wf-1" };
    const res = await post(["a"]);
    expect(res.status).toBe(400);
    expect(stateOf("a")).toBe("In Review");
  });

  it("refuses another tenant's transition", async () => {
    const res = await post(["a"], "txn-theirs");
    expect(res.status).toBe(400);
    expect(stateOf("a")).toBe("In Review");
  });

  it("refuses a caller without file.transition", async () => {
    state.user = { id: "u2", tenantId: T, role: { permissions: ["file.edit"] } };
    expect((await post(["a"])).status).toBe(403);
  });
});
