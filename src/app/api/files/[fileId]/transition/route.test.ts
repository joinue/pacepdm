import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ── Mock setup ──────────────────────────────────────────────────────────

const { tableResults, updateCalls, mockFrom } = vi.hoisted(() => {
  type QueryResult = { data: unknown; error: unknown };

  const tableResults: Record<string, QueryResult> = {};
  const updateCalls: Array<{ table: string; data: unknown; filters: Record<string, unknown> }> = [];

  function makeChain(table: string) {
    const filters: Record<string, unknown> = {};
    const chain: Record<string, (...args: unknown[]) => unknown> = {};

    // Honours a tenantId filter the way the database would: the scoped client
    // adds one to every tenant table, and a row from another tenant is then
    // simply not found.
    const resolvable = () => {
      const result = tableResults[table] || { data: null, error: null };
      const row = result.data as { tenantId?: unknown } | null;
      if ("tenantId" in filters && row && !Array.isArray(row) && row.tenantId !== undefined) {
        if (row.tenantId !== filters.tenantId) return { data: null, error: null };
      }
      return result;
    };

    for (const m of ["select", "eq", "in", "neq", "is", "order", "limit", "match"] as const) {
      chain[m] = (...args: unknown[]) => {
        if (m === "eq" && args.length === 2) filters[args[0] as string] = args[1];
        return chain;
      };
    }
    // Pages the way PostgREST does, so `selectAll` reaches an empty page and stops.
    chain.range = (from: unknown, to: unknown) => {
      const resolveAll = chain.then as unknown as (r: (v: unknown) => void) => void;
      return {
        then: (r: (v: unknown) => void) =>
          resolveAll((v) => {
            const res = v as { data: unknown; error: unknown };
            r(
              Array.isArray(res.data)
                ? { ...res, data: res.data.slice(from as number, (to as number) + 1) }
                : res
            );
          }),
      };
    };

    chain.single = () => resolvable();
    chain.maybeSingle = () => resolvable();

    chain.update = (data: unknown) => {
      const entry = { table, data, filters: { ...filters } };
      updateCalls.push(entry);
      const updateChain: Record<string, (...args: unknown[]) => unknown> = {};
      for (const m of ["eq"] as const) {
        updateChain[m] = (...args: unknown[]) => {
          if (args.length === 2) entry.filters[args[0] as string] = args[1];
          return updateChain;
        };
      }
      updateChain.then = ((resolve: (v: unknown) => void) =>
        resolve({ data: null, error: null })) as unknown as (...args: unknown[]) => unknown;
      return updateChain;
    };

    chain.then = ((resolve: (v: unknown) => void) => resolve(resolvable())) as unknown as (
      ...args: unknown[]
    ) => unknown;

    return chain;
  }

  const mockFrom = (table: string) => makeChain(table);

  return { tableResults, updateCalls, mockFrom };
});

const mockTenantUser = vi.hoisted(() => ({
  current: null as {
    id: string;
    tenantId: string;
    fullName: string;
    role: { permissions: string[] };
  } | null,
}));

const mockStartWorkflow = vi.hoisted(() => vi.fn());
const mockFindWorkflow = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: mockFrom }),
}));

vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
  hasPermission: (perms: string[], required: string) =>
    perms.includes("*") || perms.includes(required),
  PERMISSIONS: { FILE_TRANSITION: "file.transition" },
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/notifications", () => ({
  notifyFileTransition: vi.fn().mockResolvedValue(undefined),
  sideEffect: vi.fn((promise: Promise<unknown>) => promise),
}));

vi.mock("@/lib/approval-engine", () => ({
  startWorkflow: mockStartWorkflow,
  findTransitionWorkflow: mockFindWorkflow,
}));

// Only the ACL scope resolver is stubbed — `loadFile` itself runs for real.
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

import { POST } from "./route";

const FILE_ID = "11111111-1111-4111-8111-111111111111";
import { logAudit } from "@/lib/audit";
import { notifyFileTransition } from "@/lib/notifications";

// ── Helpers ─────────────────────────────────────────────────────────────

function resetMockState() {
  vi.clearAllMocks();
  updateCalls.length = 0;
  for (const key of Object.keys(tableResults)) delete tableResults[key];
}

function makeRequest(transitionId = "trans-1", extra: Record<string, unknown> = {}): NextRequest {
  return new NextRequest(`http://localhost/api/files/${FILE_ID}/transition`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transitionId, ...extra }),
  });
}

const params = Promise.resolve({ fileId: FILE_ID });

const engineer = {
  id: "user-1",
  tenantId: "tenant-1",
  fullName: "Alice",
  role: { permissions: ["file.transition"] },
};

const wipFile = {
  id: FILE_ID,
  tenantId: "tenant-1",
  name: "bracket.sldprt",
  isFrozen: false,
  isCheckedOut: false,
  lifecycleState: "WIP",
  revision: "A",
  createdById: "user-1",
  folderId: "folder-1",
};

const releaseTransition = {
  id: "trans-1",
  name: "Release",
  lifecycleId: null,
  fromState: { name: "WIP" },
  toState: { name: "Released" },
  lifecycle: { tenantId: "tenant-1" },
  requiresApproval: false,
};

const reviseTransition = {
  id: "trans-2",
  name: "Revise",
  lifecycleId: null,
  fromState: { name: "Released" },
  toState: { name: "WIP" },
  lifecycle: { tenantId: "tenant-1" },
  requiresApproval: false,
};

// ── Tests ───────────────────────────────────────────────────────────────

describe("POST /api/files/[fileId]/transition", () => {
  beforeEach(resetMockState);

  it("returns 401 when not authenticated", async () => {
    mockTenantUser.current = null;
    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(401);
  });

  it("returns 403 without FILE_TRANSITION permission", async () => {
    mockTenantUser.current = { ...engineer, role: { permissions: ["file.view"] } };
    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(403);
  });

  it("returns 409 if file is checked out", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = {
      data: { ...wipFile, isCheckedOut: true },
      error: null,
    };
    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toMatch(/checked.out/i);
  });

  it("returns 404 for file in another tenant", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = {
      data: { ...wipFile, tenantId: "tenant-OTHER" },
      error: null,
    };
    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(404);
  });

  it("returns 400 if transition doesn't match current state", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["lifecycle_transitions"] = {
      data: { ...releaseTransition, fromState: { name: "Released" } },
      error: null,
    };
    mockFindWorkflow.mockResolvedValue(null);
    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/not valid from current state/i);
  });

  it("releases file: sets isFrozen=true, lifecycleState=Released", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["lifecycle_transitions"] = {
      data: releaseTransition,
      error: null,
    };
    mockFindWorkflow.mockResolvedValue(null);

    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.newState).toBe("Released");

    // Verify DB update
    expect(updateCalls.length).toBe(1);
    expect(updateCalls[0].data).toMatchObject({
      lifecycleState: "Released",
      isFrozen: true,
    });

    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "file.transition",
        details: expect.objectContaining({
          from: "WIP",
          to: "Released",
        }),
      })
    );
  });

  it("revise: unfreezes, and leaves the letter for the first check-in", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = {
      data: { ...wipFile, lifecycleState: "Released", isFrozen: true },
      error: null,
    };
    tableResults["lifecycle_transitions"] = {
      data: reviseTransition,
      error: null,
    };
    mockFindWorkflow.mockResolvedValue(null);

    const res = await POST(makeRequest("trans-2", { reason: "Hole pattern changed" }), { params });
    expect(res.status).toBe(200);

    expect(updateCalls[0].data).toMatchObject({ lifecycleState: "WIP", isFrozen: false });
    // The letter is not touched here: it moves at the first check-in.
    expect(updateCalls[0].data).not.toHaveProperty("revision");
  });

  it("rejects a transition whose lifecycle is in another tenant", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["lifecycle_transitions"] = {
      data: { ...releaseTransition, lifecycle: { tenantId: "tenant-OTHER" } },
      error: null,
    };
    mockFindWorkflow.mockResolvedValue(null);

    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/invalid transition/i);
    expect(updateCalls.length).toBe(0);
  });

  it("rejects a transition that does not belong to the file's lifecycle", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = {
      data: { ...wipFile, lifecycleId: "lc-1" },
      error: null,
    };
    tableResults["lifecycle_transitions"] = {
      data: { ...releaseTransition, lifecycleId: "lc-2" },
      error: null,
    };
    mockFindWorkflow.mockResolvedValue(null);

    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/file's lifecycle/i);
    expect(updateCalls.length).toBe(0);
  });

  it("routes through approval engine when workflow exists", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["lifecycle_transitions"] = {
      data: releaseTransition,
      error: null,
    };
    mockFindWorkflow.mockResolvedValue({ id: "wf-1", name: "Release sign-off", isActive: true });
    mockStartWorkflow.mockResolvedValue({ success: true, requestId: "req-1" });

    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(200);

    expect(mockStartWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        workflowId: "wf-1",
        entityId: FILE_ID,
        type: "FILE_TRANSITION",
      })
    );

    // Should NOT directly update the file (approval engine handles that)
    expect(updateCalls.length).toBe(0);
  });

  /**
   * AUD-003 CHG-5: a transition gated only by its workflow assignment (not
   * marked Requires approval) ran directly once that workflow was switched
   * off. Deactivating a workflow is not a way to stop asking for approval.
   */
  it("refuses a transition whose assigned workflow is switched off, flagged or not", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["lifecycle_transitions"] = {
      data: { ...releaseTransition, requiresApproval: false },
      error: null,
    };
    mockFindWorkflow.mockResolvedValue({ id: "wf-1", name: "Release sign-off", isActive: false });

    const res = await POST(makeRequest(), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(
      /needs approval through "Release sign-off", which is switched off/
    );
    expect(mockStartWorkflow).not.toHaveBeenCalled();
    expect(updateCalls.length).toBe(0);
  });

  /**
   * An admin can deactivate or delete the workflow a gated transition had.
   * It then ran directly, releasing files with nobody's approval behind them.
   */
  it("refuses a transition marked Requires approval when no active workflow is assigned", async () => {
    mockTenantUser.current = engineer;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["lifecycle_transitions"] = {
      data: { ...releaseTransition, requiresApproval: true },
      error: null,
    };
    mockFindWorkflow.mockResolvedValue(null);

    const res = await POST(makeRequest(), { params });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/needs approval, but no active approval workflow/);
    expect(updateCalls.length).toBe(0);
    expect(logAudit).not.toHaveBeenCalled();
  });
});

/**
 * Reopening a released file, or making one obsolete, ran the moment the menu
 * item was clicked: no reason, and one person told. Both now say why, and the
 * reason is on the audit row and in the notification to everyone who can see
 * the file. A workspace can also require that a reopen comes from an ECO.
 *
 * The file is at R2 (and Z where the next revision cannot be worked out):
 * the letters arithmetic gets wrong.
 */
describe("POST /api/files/[fileId]/transition — leaving the released state", () => {
  const ECO_ID = "22222222-2222-4222-8222-222222222222";
  const released = { ...wipFile, lifecycleState: "Released", isFrozen: true, revision: "R2" };
  const obsoleteTransition = {
    ...reviseTransition,
    id: "trans-3",
    name: "Mark Obsolete",
    toState: { name: "Obsolete" },
  };

  beforeEach(() => {
    resetMockState();
    mockTenantUser.current = engineer;
    tableResults["files"] = { data: released, error: null };
    tableResults["lifecycle_transitions"] = { data: reviseTransition, error: null };
    mockFindWorkflow.mockResolvedValue(null);
  });

  const audit = () => vi.mocked(logAudit).mock.calls[0][0];

  it("refuses a reopen with no reason, and moves nothing", async () => {
    const res = await POST(makeRequest("trans-2", { reason: "   " }), { params });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/why this released file is being reopened/);
    expect(updateCalls).toHaveLength(0);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("records why, and which revision it left and which it started", async () => {
    const res = await POST(
      makeRequest("trans-2", { reason: "Customer changed the hole pattern" }),
      {
        params,
      }
    );

    expect(res.status).toBe(200);
    expect(updateCalls[0].data).toMatchObject({ lifecycleState: "WIP" });
    expect(updateCalls[0].data).not.toHaveProperty("revision");
    expect(audit()).toMatchObject({
      action: "file.transition",
      details: {
        from: "Released",
        to: "WIP",
        reason: "Customer changed the hole pattern",
        fromRevision: "R2",
        toRevision: "R3",
      },
    });
  });

  it("tells everyone who can see the file, with the revisions and the reason", async () => {
    await POST(makeRequest("trans-2", { reason: "Customer changed the hole pattern" }), { params });

    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        fileId: FILE_ID,
        folderId: "folder-1",
        reason: "Customer changed the hole pattern",
        reopened: { releasedRevision: "R2", nextRevision: "R3" },
      })
    );
  });

  it("still refuses to guess the revision after one it cannot follow", async () => {
    tableResults["files"] = { data: { ...released, revision: "Z" }, error: null };
    const res = await POST(makeRequest("trans-2", { reason: "Rework" }), { params });
    expect(res.status).toBe(409);
    expect(updateCalls).toHaveLength(0);
  });

  it("asks why before making a file obsolete, from any state", async () => {
    tableResults["lifecycle_transitions"] = { data: obsoleteTransition, error: null };

    const refused = await POST(makeRequest("trans-3"), { params });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/why this file is being made obsolete/);

    const res = await POST(makeRequest("trans-3", { reason: "Superseded by 1002" }), { params });
    expect(res.status).toBe(200);
    expect(audit().details).toMatchObject({ to: "Obsolete", reason: "Superseded by 1002" });
    expect(audit().details).not.toHaveProperty("toRevision");
    expect(notifyFileTransition).toHaveBeenCalledWith(
      expect.objectContaining({ toStateName: "Obsolete", reason: "Superseded by 1002" })
    );
  });

  it("asks for no reason on the way to release, and records none", async () => {
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["lifecycle_transitions"] = { data: releaseTransition, error: null };

    const res = await POST(makeRequest("trans-1", { reason: "ignored" }), { params });

    expect(res.status).toBe(200);
    expect(audit().details).not.toHaveProperty("reason");
  });

  it("carries the reason to the approvers when the reopen needs approval", async () => {
    mockFindWorkflow.mockResolvedValue({ id: "wf-1", name: "Release sign-off", isActive: true });
    mockStartWorkflow.mockResolvedValue({ success: true, requestId: "req-1" });

    await POST(makeRequest("trans-2", { reason: "Hole pattern changed" }), { params });

    expect(mockStartWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({
        description:
          'Transition "bracket.sldprt" from Released to WIP\nReason: Hole pattern changed',
      })
    );
    expect(updateCalls).toHaveLength(0);
  });

  describe("in a workspace that reopens released files only from an ECO", () => {
    beforeEach(() => {
      tableResults["tenants"] = { data: { settings: { reopenRequiresEco: true } }, error: null };
    });

    it("refuses a reopen from the vault, naming the way that works", async () => {
      const res = await POST(makeRequest("trans-2", { reason: "Hole pattern changed" }), {
        params,
      });

      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/only from an ECO.*Start revision/);
      expect(updateCalls).toHaveLength(0);
    });

    it("reopens for a draft ECO, which also stands in for the reason", async () => {
      tableResults["ecos"] = {
        data: {
          id: ECO_ID,
          tenantId: "tenant-1",
          ecoNumber: "ECO-0011",
          title: "Hole 6.5 -> 7.0",
          status: "DRAFT",
        },
        error: null,
      };

      const res = await POST(makeRequest("trans-2", { ecoId: ECO_ID }), { params });

      expect(res.status).toBe(200);
      expect(audit().details).toMatchObject({
        reason: "ECO-0011: Hole 6.5 -> 7.0",
        ecoId: ECO_ID,
        ecoNumber: "ECO-0011",
        toRevision: "R3",
      });
    });

    it("does not stop a file being made obsolete", async () => {
      tableResults["lifecycle_transitions"] = { data: obsoleteTransition, error: null };
      const res = await POST(makeRequest("trans-3", { reason: "Superseded" }), { params });
      expect(res.status).toBe(200);
    });
  });

  it("will not start a revision for an ECO that is no longer a draft", async () => {
    tableResults["ecos"] = {
      data: {
        id: ECO_ID,
        tenantId: "tenant-1",
        ecoNumber: "ECO-0011",
        title: "x",
        status: "SUBMITTED",
      },
      error: null,
    };
    const res = await POST(makeRequest("trans-2", { ecoId: ECO_ID }), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/no longer a draft/);
    expect(updateCalls).toHaveLength(0);
  });

  it("404s an ECO from another tenant", async () => {
    tableResults["ecos"] = {
      data: {
        id: ECO_ID,
        tenantId: "tenant-OTHER",
        ecoNumber: "ECO-9",
        title: "x",
        status: "DRAFT",
      },
      error: null,
    };
    const res = await POST(makeRequest("trans-2", { ecoId: ECO_ID }), { params });
    expect(res.status).toBe(404);
  });
});
