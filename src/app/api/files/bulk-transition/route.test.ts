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
vi.mock("@/lib/notifications", () => ({
  notifyFileTransition: vi.fn().mockResolvedValue(undefined),
  sideEffect: vi.fn((promise: Promise<unknown>) => promise),
}));
vi.mock("@/lib/approval-engine", () => ({
  findTransitionWorkflow: vi.fn(async () => state.workflow),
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
import { logAudit } from "@/lib/audit";
import { notifyFileTransition } from "@/lib/notifications";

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

const post = (fileIds: string[], transitionId = TXN, extra: Record<string, unknown> = {}) =>
  POST(
    new NextRequest("http://localhost/api/files/bulk-transition", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileIds, transitionId, ...extra }),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.user = {
    id: "u1",
    tenantId: T,
    fullName: "Ana Ruiz",
    role: { permissions: ["file.transition"] },
  };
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
    state.workflow = { id: "wf-1", name: "Release sign-off", isActive: true };
    const res = await post(["a"]);
    expect(res.status).toBe(400);
    expect(stateOf("a")).toBe("In Review");
  });

  it("refuses the batch when the transition's workflow is switched off", async () => {
    state.workflow = { id: "wf-1", name: "Release sign-off", isActive: false };
    const res = await post(["a"]);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/which is switched off/);
    expect(stateOf("a")).toBe("In Review");
  });

  it("refuses a transition marked Requires approval whose workflow is gone", async () => {
    state.fake.tables["lifecycle_transitions"][0].requiresApproval = true;
    state.fake.tables["lifecycle_transitions"][0].name = "Approve & Release";
    const res = await post(["a"]);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/"Approve & Release" needs approval/);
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

/**
 * The third place a released file is reopened (after the single-file route
 * and the approval engine), and the one most easily left behind. It asks for
 * the same reason, tells the same people, and obeys the same setting.
 */
describe("POST /api/files/bulk-transition — leaving the released state", () => {
  const REVISE = "txn-revise";
  const OBSOLETE = "txn-obsolete";

  beforeEach(() => {
    state.fake.tables["lifecycle_transitions"].push(
      {
        id: REVISE,
        lifecycleId: "lc-1",
        fromState: { name: "Released" },
        toState: { name: "WIP" },
        lifecycle: { tenantId: T },
      },
      {
        id: OBSOLETE,
        lifecycleId: "lc-1",
        fromState: { name: "Released" },
        toState: { name: "Obsolete" },
        lifecycle: { tenantId: T },
      }
    );
    state.fake.tables["files"] = [
      file("r2", { lifecycleState: "Released", isFrozen: true, revision: "R2", createdById: "u9" }),
      file("z", { lifecycleState: "Released", isFrozen: true, revision: "Z" }),
    ];
    state.fake.tables["tenants"] = [{ id: T, settings: {} }];
  });

  const row = (id: string) => state.fake.tables["files"].find((f) => f.id === id)!;

  it("refuses the whole batch when no reason is given, and moves nothing", async () => {
    const res = await post(["r2"], REVISE);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/why this released file is being reopened/);
    expect(row("r2").lifecycleState).toBe("Released");
  });

  it("reopens with the reason on each audit row, and the revisions", async () => {
    const res = await post(["r2", "z"], REVISE, { reason: "Customer changed the hole pattern" });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.transitioned).toBe(1);
    // Reopened, still at R2: the letter moves at the first check-in.
    expect(row("r2")).toMatchObject({ lifecycleState: "WIP", revision: "R2", isFrozen: false });
    // Z has no revision after it: skipped with its reason, never guessed.
    expect(row("z")).toMatchObject({ lifecycleState: "Released", revision: "Z" });
    expect(body.errors).toEqual([expect.stringMatching(/z\.sldprt: cannot work out the revision/)]);
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({
      action: "file.bulk_transition",
      entityId: "r2",
      details: {
        from: "Released",
        to: "WIP",
        reason: "Customer changed the hole pattern",
        fromRevision: "R2",
        toRevision: "R3",
      },
    });
  });

  it("tells everyone who can see each reopened file", async () => {
    await post(["r2"], REVISE, { reason: "Customer changed the hole pattern" });
    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: "r2",
        folderId: "folder-1",
        actorFullName: "Ana Ruiz",
        reason: "Customer changed the hole pattern",
        reopened: { releasedRevision: "R2", nextRevision: "R3" },
      })
    );
  });

  it("asks why before making files obsolete, and tells people with the reason", async () => {
    expect((await post(["r2"], OBSOLETE)).status).toBe(400);

    const res = await post(["r2"], OBSOLETE, { reason: "Superseded by 1002" });
    expect(res.status).toBe(200);
    expect(row("r2").lifecycleState).toBe("Obsolete");
    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({ toStateName: "Obsolete", reason: "Superseded by 1002" })
    );
  });

  it("refuses a bulk reopen where the workspace reopens only from an ECO", async () => {
    state.fake.tables["tenants"] = [{ id: T, settings: { reopenRequiresEco: true } }];

    const res = await post(["r2"], REVISE, { reason: "Hole pattern changed" });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/only from an ECO/);
    expect(row("r2").lifecycleState).toBe("Released");
  });

  it("sends nothing for a transition that neither reopens nor obsoletes, as before", async () => {
    state.fake.tables["files"] = [file("a")];
    await post(["a"]);
    expect(notifyFileTransition).not.toHaveBeenCalled();
  });
});
