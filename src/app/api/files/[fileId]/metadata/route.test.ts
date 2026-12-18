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

    const resolvable = () => tableResults[table] || { data: null, error: null };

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
      updateChain.eq = () => updateChain;
      updateChain.then = ((resolve: (v: unknown) => void) =>
        resolve({ data: null, error: null })) as unknown as (...args: unknown[]) => unknown;
      return updateChain;
    };

    chain.insert = () => {
      return {
        select: () => ({ single: () => ({ data: null, error: null }) }),
        data: null,
        error: null,
      };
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

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: mockFrom }),
}));

vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
  hasPermission: (perms: string[], required: string) =>
    perms.includes("*") || perms.includes(required),
  PERMISSIONS: { FILE_EDIT: "file.edit" },
}));

vi.mock("@/lib/audit", () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("uuid", () => ({ v4: () => "mock-uuid" }));

// Only the ACL scope resolver is stubbed — `loadFile` itself runs for real.
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

import { PUT } from "./route";

// ── Helpers ─────────────────────────────────────────────────────────────

const FILE_ID = "11111111-1111-4111-8111-111111111111";

function resetMockState() {
  vi.clearAllMocks();
  updateCalls.length = 0;
  for (const key of Object.keys(tableResults)) delete tableResults[key];
}

function makeRequest(body: Record<string, unknown> = {}): NextRequest {
  return new NextRequest(`http://localhost/api/files/${FILE_ID}/metadata`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ fileId: FILE_ID });

const editor = {
  id: "user-1",
  tenantId: "tenant-1",
  fullName: "Alice",
  role: { permissions: ["file.edit"] },
};

const admin = {
  id: "admin-1",
  tenantId: "tenant-1",
  fullName: "Admin",
  role: { permissions: ["*"] },
};

const wipFile = {
  id: FILE_ID,
  tenantId: "tenant-1",
  name: "bracket.sldprt",
  isFrozen: false,
  isCheckedOut: false,
  checkedOutById: null,
  folderId: "folder-1",
};

// ── Tests ───────────────────────────────────────────────────────────────

describe("PUT /api/files/[fileId]/metadata", () => {
  beforeEach(resetMockState);

  it("returns 409 for frozen files (non-admin)", async () => {
    mockTenantUser.current = editor;
    tableResults["files"] = {
      data: { ...wipFile, isFrozen: true },
      error: null,
    };
    const res = await PUT(makeRequest({ description: "new" }), { params });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toMatch(/frozen/i);
  });

  /**
   * Part number, description and custom fields are released with the file,
   * so editing them mid-review changes what the approval releases.
   */
  it("returns 409 while a transition on the file is awaiting approval", async () => {
    mockTenantUser.current = editor;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["approval_requests"] = {
      data: [{ id: "req-1", title: "Release: bracket.sldprt" }],
      error: null,
    };
    const res = await PUT(makeRequest({ description: "new" }), { params });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/awaiting approval/i);
    expect(updateCalls).toHaveLength(0);
  });

  it("lets an admin edit during a pending approval, as it can a frozen file", async () => {
    mockTenantUser.current = admin;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["approval_requests"] = {
      data: [{ id: "req-1", title: "Release: bracket.sldprt" }],
      error: null,
    };
    const res = await PUT(makeRequest({ description: "admin edit" }), { params });
    expect(res.status).toBe(200);
  });

  it("returns 423 when file is checked out by another user", async () => {
    mockTenantUser.current = editor;
    tableResults["files"] = {
      data: { ...wipFile, isCheckedOut: true, checkedOutById: "user-other" },
      error: null,
    };
    const res = await PUT(makeRequest({ description: "new" }), { params });
    expect(res.status).toBe(423);
    const body = await res.json();
    expect(body.error).toMatch(/checked out by another user/i);
  });

  it("allows checkout owner to edit metadata", async () => {
    mockTenantUser.current = editor;
    tableResults["files"] = {
      data: { ...wipFile, isCheckedOut: true, checkedOutById: "user-1" },
      error: null,
    };
    const res = await PUT(makeRequest({ description: "updated" }), { params });
    expect(res.status).toBe(200);
  });

  it("returns 423 even for admins when file is checked out by another user", async () => {
    mockTenantUser.current = admin;
    tableResults["files"] = {
      data: { ...wipFile, isCheckedOut: true, checkedOutById: "user-other" },
      error: null,
    };
    const res = await PUT(makeRequest({ description: "admin edit" }), { params });
    expect(res.status).toBe(423);
    const body = await res.json();
    expect(body.error).toMatch(/checked out by another user/i);
  });

  it("succeeds for unlocked WIP file", async () => {
    mockTenantUser.current = editor;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    const res = await PUT(makeRequest({ partNumber: "PN-001", description: "test" }), { params });
    expect(res.status).toBe(200);

    expect(updateCalls.length).toBeGreaterThanOrEqual(1);
    const fileUpdate = updateCalls.find((c) => c.table === "files");
    expect(fileUpdate?.data).toMatchObject({
      partNumber: "PN-001",
      description: "test",
    });
  });

  it("refuses a value that does not fit its field's type, and writes nothing", async () => {
    mockTenantUser.current = editor;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["metadata_fields"] = {
      data: [{ id: "weight", name: "Weight", fieldType: "NUMBER", options: null }],
      error: null,
    };
    const res = await PUT(makeRequest({ metadata: [{ fieldId: "weight", value: "heavy" }] }), {
      params,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Weight must be a number.");
    expect(updateCalls).toHaveLength(0);
  });

  it("refuses a vendor that is not in the workspace, and writes nothing", async () => {
    mockTenantUser.current = editor;
    tableResults["files"] = { data: { ...wipFile }, error: null };
    tableResults["metadata_fields"] = {
      data: [{ id: "vendor", name: "Vendor", fieldType: "VENDOR", options: null }],
      error: null,
    };
    // The scoped client filters vendors to the caller's workspace: another
    // workspace's id comes back as no row.
    tableResults["vendors"] = { data: [], error: null };
    const res = await PUT(
      makeRequest({
        metadata: [{ fieldId: "vendor", value: "22222222-2222-4222-8222-222222222222" }],
      }),
      { params }
    );
    expect(res.status).toBe(400);
    expect(updateCalls).toHaveLength(0);
  });
});
