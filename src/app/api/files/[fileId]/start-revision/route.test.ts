import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * "Start a revision" on a released file, from the vault or from a draft ECO.
 * It is the reopen transition without the caller needing that transition's
 * id, and it runs the same function the transition route does, so the rules
 * (the reason, the ECO-only setting, approval) are that function's and are
 * tested with it. What is tested here is finding the right transition.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const transition = vi.hoisted(() => ({ transitionFile: vi.fn() }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});
vi.mock("@/lib/file-transition", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/file-transition")>("@/lib/file-transition");
  return { ...actual, transitionFile: transition.transitionFile };
});

import { POST } from "./route";

const T = "tenant-1";
const FILE = "11111111-1111-4111-8111-111111111111";
const ECO = "22222222-2222-4222-8222-222222222222";

const post = (body: Record<string, unknown> = {}) =>
  POST(
    new NextRequest(`http://localhost/api/files/${FILE}/start-revision`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ fileId: FILE }) }
  );

function setup(file: Record<string, unknown> = {}) {
  state.fake = createFakeSupabase({
    files: [
      {
        id: FILE,
        tenantId: T,
        folderId: "folder-1",
        name: "bracket-drawing.pdf",
        lifecycleId: "lc-1",
        lifecycleState: "Released",
        deletedAt: null,
        ...file,
      },
    ],
    lifecycle_transitions: [
      {
        id: "t-submit",
        lifecycleId: "lc-1",
        fromState: { name: "WIP" },
        toState: { name: "In Review" },
      },
      {
        id: "t-obsolete",
        lifecycleId: "lc-1",
        fromState: { name: "Released" },
        toState: { name: "Obsolete" },
      },
      {
        id: "t-revise",
        lifecycleId: "lc-1",
        fromState: { name: "Released" },
        toState: { name: "WIP" },
      },
      {
        id: "t-other",
        lifecycleId: "lc-OTHER",
        fromState: { name: "Released" },
        toState: { name: "WIP" },
      },
    ],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.user = {
    id: "u1",
    tenantId: T,
    fullName: "Ana Ruiz",
    role: { permissions: ["file.transition"] },
  };
  transition.transitionFile.mockResolvedValue({ success: true, newState: "WIP" });
  setup();
});

describe("POST /api/files/[fileId]/start-revision", () => {
  it("runs the file's own reopen transition, with the reason", async () => {
    const res = await post({ reason: "Customer changed the hole pattern" });

    expect(res.status).toBe(200);
    expect(transition.transitionFile).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: FILE,
        // Released → WIP in this file's lifecycle: not the obsolete one, and
        // not another lifecycle's.
        transitionId: "t-revise",
        reason: "Customer changed the hole pattern",
        ecoId: null,
      })
    );
  });

  it("passes the ECO it is for, which stands in for the reason", async () => {
    await post({ ecoId: ECO });
    expect(transition.transitionFile).toHaveBeenCalledWith(
      expect.objectContaining({ transitionId: "t-revise", ecoId: ECO, reason: null })
    );
  });

  it("refuses a file that is not released: there is no revision to start from", async () => {
    setup({ lifecycleState: "WIP" });
    const res = await post({ reason: "x" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/is WIP, not Released/);
    expect(transition.transitionFile).not.toHaveBeenCalled();
  });

  it("says so when the lifecycle has no way back from Released", async () => {
    state.fake.tables["lifecycle_transitions"] = state.fake.tables["lifecycle_transitions"].filter(
      (t) => t.id !== "t-revise"
    );
    const res = await post({ reason: "x" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(
      /no transition from Released back to work in progress/
    );
  });

  it("is a 404 for another tenant's file", async () => {
    setup({ tenantId: "tenant-OTHER" });
    expect((await post({ reason: "x" })).status).toBe(404);
    expect(transition.transitionFile).not.toHaveBeenCalled();
  });

  it("needs the permission to change a file's state", async () => {
    state.user = { id: "u2", tenantId: T, role: { permissions: ["file.view"] } };
    expect((await post({ reason: "x" })).status).toBe(403);
  });
});
