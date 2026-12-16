import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Who may touch a folder's ACL rows is the whole point of this route, so the
 * gate gets the most cases: another tenant's folder, a hidden folder, a
 * caller with neither the tenant permission nor folder-level ADMIN, and the
 * two kinds of caller who may proceed. The writes are then checked for the
 * things that would silently corrupt the ACL table — a principal from
 * outside the tenant, a row deleted from the wrong folder.
 */

const harness = vi.hoisted(() => {
  type Query = {
    table: string;
    filters: Record<string, unknown>;
    inserted?: Record<string, unknown>;
    deleted: boolean;
  };

  const tableResults: Record<string, { data: unknown; error: unknown }> = {};
  const queries: Query[] = [];

  function makeChain(table: string) {
    const q: Query = { table, filters: {}, deleted: false };
    queries.push(q);
    const chain: Record<string, (...args: unknown[]) => unknown> = {};

    for (const m of ["select", "eq", "order", "insert", "delete"] as const) {
      chain[m] = (...args: unknown[]) => {
        if (m === "eq") q.filters[args[0] as string] = args[1];
        if (m === "insert") q.inserted = args[0] as Record<string, unknown>;
        if (m === "delete") q.deleted = true;
        return chain;
      };
    }

    const one = () =>
      q.inserted
        ? { data: { ...q.inserted }, error: null }
        : (tableResults[table] ?? { data: null, error: null });
    chain.maybeSingle = () => Promise.resolve(one());
    chain.single = () => Promise.resolve(one());
    chain.then = ((resolve: (v: unknown) => void) =>
      resolve(
        q.deleted ? { data: null, error: null } : (tableResults[table] ?? { data: [], error: null })
      )) as unknown as (...args: unknown[]) => unknown;

    return chain;
  }

  return { tableResults, queries, mockFrom: (table: string) => makeChain(table) };
});

const mockTenantUser = vi.hoisted(() => ({
  current: null as {
    id: string;
    tenantId: string;
    fullName: string;
    role: { permissions: string[] };
  } | null,
}));

const mockScope = vi.hoisted(() => ({
  visible: null as string[] | null,
  admin: [] as string[],
}));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: harness.mockFrom }),
}));

vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
}));

vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () =>
      mockScope.visible === null
        ? actual.openScope()
        : {
            ...actual.openScope(),
            restrictedAny: true,
            // Every visible folder counts as restricted: folder-level ADMIN
            // only means anything on a restricted folder (see canAdminFolder).
            restricted: new Set(mockScope.visible),
            allowed: new Set(mockScope.visible),
            editable: new Set(mockScope.visible),
            admin: new Set(mockScope.admin),
          }
    ),
  };
});

import { GET, POST, DELETE } from "./route";
import { logAudit } from "@/lib/audit";

const FOLDER_ID = "33333333-3333-4333-8333-333333333333";

const manager = {
  id: "user-1",
  tenantId: "tenant-1",
  fullName: "Alice",
  role: { permissions: [PERMISSIONS.FOLDER_MANAGE_ACCESS] },
};

const engineer = {
  id: "user-2",
  tenantId: "tenant-1",
  fullName: "Bob",
  role: { permissions: [PERMISSIONS.FILE_VIEW] },
};

type Handler = (
  request: NextRequest,
  context?: { params: Promise<Record<string, string>> }
) => Promise<Response>;

function call(handler: Handler, init: { method?: string; body?: unknown; search?: string } = {}) {
  const request = new NextRequest(
    `http://localhost/api/folders/${FOLDER_ID}/access${init.search ?? ""}`,
    {
      method: init.method ?? "GET",
      ...(init.body !== undefined
        ? { body: JSON.stringify(init.body), headers: { "Content-Type": "application/json" } }
        : {}),
    }
  );
  return handler(request, { params: Promise.resolve({ folderId: FOLDER_ID }) });
}

const list = () => call(GET);
const grant = (body: unknown) => call(POST, { method: "POST", body });
const revoke = (rowId?: string) =>
  call(DELETE, { method: "DELETE", search: rowId ? `?rowId=${rowId}` : "" });

const rule = {
  principalType: "USER",
  principalId: "user-9",
  level: "EDIT",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockTenantUser.current = manager;
  mockScope.visible = null;
  mockScope.admin = [];
  for (const key of Object.keys(harness.tableResults)) delete harness.tableResults[key];
  harness.queries.length = 0;
  // The folder exists in the caller's tenant unless a test says otherwise.
  harness.tableResults.folders = { data: { id: FOLDER_ID }, error: null };
});

describe("folder access — who may manage it", () => {
  it("returns 401 when not authenticated", async () => {
    mockTenantUser.current = null;
    expect((await list()).status).toBe(401);
  });

  it("returns 404 when the folder is not in the caller's tenant", async () => {
    delete harness.tableResults.folders;
    expect((await list()).status).toBe(404);
    expect(harness.queries[0].filters).toMatchObject({ tenantId: "tenant-1", id: FOLDER_ID });
  });

  it("returns 404, not 403, when the folder is hidden from the caller", async () => {
    mockTenantUser.current = engineer;
    mockScope.visible = [];
    expect((await list()).status).toBe(404);
  });

  it("returns 403 to a caller with neither the tenant permission nor folder ADMIN", async () => {
    mockTenantUser.current = engineer;
    mockScope.visible = [FOLDER_ID];
    expect((await list()).status).toBe(403);
  });

  it("admits a tenant access manager to any folder", async () => {
    mockScope.visible = [FOLDER_ID];
    expect((await list()).status).toBe(200);
  });

  it("refuses a plain member in a tenant with no access rules yet", async () => {
    // The open scope lists every folder as admin-able. Before the fix that
    // let anyone write the first rule — and one ALLOW on the root restricts
    // the whole vault to whoever it names.
    mockTenantUser.current = engineer;
    mockScope.visible = null;
    expect((await list()).status).toBe(403);
  });

  it("admits a folder ADMIN without the tenant permission", async () => {
    mockTenantUser.current = engineer;
    mockScope.visible = [FOLDER_ID];
    mockScope.admin = [FOLDER_ID];
    expect((await list()).status).toBe(200);
  });
});

describe("GET /api/folders/[folderId]/access", () => {
  it("lists the rows on this folder, in the caller's tenant, newest grant first", async () => {
    const rows = [{ id: "r1", principalType: "USER", principalId: "user-9", level: "EDIT" }];
    harness.tableResults.folder_access = { data: rows, error: null };

    const res = await list();
    expect(await res.json()).toEqual(rows);
    const listing = harness.queries.find((q) => q.table === "folder_access");
    expect(listing?.filters).toMatchObject({ tenantId: "tenant-1", folderId: FOLDER_ID });
  });

  it("returns an empty list rather than null", async () => {
    harness.tableResults.folder_access = { data: null, error: null };
    expect(await (await list()).json()).toEqual([]);
  });
});

describe("POST /api/folders/[folderId]/access", () => {
  it("rejects a malformed rule", async () => {
    expect((await grant({ principalType: "GROUP", principalId: "g1", level: "EDIT" })).status).toBe(
      400
    );
  });

  it("refuses a user who is not in this tenant", async () => {
    harness.tableResults.tenant_users = { data: null, error: null };
    const res = await grant(rule);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("User not found in this tenant");
    expect(harness.queries.some((q) => q.inserted)).toBe(false);
  });

  it("refuses a role that is not in this tenant", async () => {
    harness.tableResults.roles = { data: null, error: null };
    const res = await grant({ ...rule, principalType: "ROLE", principalId: "role-9" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Role not found in this tenant");
  });

  it("looks the principal up within the tenant", async () => {
    harness.tableResults.tenant_users = { data: { id: "user-9" }, error: null };
    await grant(rule);
    const lookup = harness.queries.find((q) => q.table === "tenant_users");
    expect(lookup?.filters).toMatchObject({ tenantId: "tenant-1", id: "user-9" });
  });

  it("writes the row stamped with the tenant and the granter, and logs it", async () => {
    harness.tableResults.tenant_users = { data: { id: "user-9" }, error: null };

    const res = await grant(rule);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      tenantId: "tenant-1",
      folderId: FOLDER_ID,
      principalType: "USER",
      principalId: "user-9",
      level: "EDIT",
      effect: "ALLOW",
      inherited: true,
      grantedById: "user-1",
      expiresAt: null,
    });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "folder.access.grant",
        entityId: FOLDER_ID,
        details: { principalType: "USER", principalId: "user-9", level: "EDIT", effect: "ALLOW" },
      })
    );
  });
});

describe("DELETE /api/folders/[folderId]/access", () => {
  it("requires a rowId", async () => {
    expect((await revoke()).status).toBe(400);
  });

  it("returns 404 when the row is not on this folder in this tenant", async () => {
    harness.tableResults.folder_access = { data: null, error: null };

    const res = await revoke("r1");
    expect(res.status).toBe(404);
    const lookup = harness.queries.find((q) => q.table === "folder_access");
    expect(lookup?.filters).toMatchObject({ tenantId: "tenant-1", id: "r1", folderId: FOLDER_ID });
    expect(harness.queries.some((q) => q.deleted)).toBe(false);
  });

  it("deletes the row and logs whose access was revoked", async () => {
    harness.tableResults.folder_access = {
      data: { id: "r1", principalType: "ROLE", principalId: "role-3", level: "VIEW" },
      error: null,
    };

    const res = await revoke("r1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    const deletion = harness.queries.find((q) => q.deleted);
    expect(deletion?.filters).toMatchObject({ tenantId: "tenant-1", id: "r1" });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "folder.access.revoke",
        details: { principalType: "ROLE", principalId: "role-3", level: "VIEW" },
      })
    );
  });
});
