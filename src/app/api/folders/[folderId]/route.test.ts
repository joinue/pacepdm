import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Three verbs, one lookup: each loads the folder through the scoped client
 * and the folder ACL before doing anything, so "another tenant's folder" and
 * "a folder the caller cannot see" are the same 404 on all three. Beyond
 * that, DELETE has the most to get wrong — it used to report success on a
 * delete Postgres had refused — so its emptiness rules are spelled out case
 * by case.
 */

const harness = vi.hoisted(() => {
  type Query = {
    table: string;
    filters: Record<string, unknown>;
    isNull: string[];
    head: boolean;
    updated?: Record<string, unknown>;
    deleted: boolean;
    range?: [number, number];
  };

  const tableResults: Record<string, { data: unknown; error: unknown }> = {};
  const counts = { liveFiles: 0, allFiles: 0, children: 0 };
  const writeResult = { error: null as { code?: string; message?: string } | null };
  // Rows a `.maybeSingle()` filtered by this id returns, ahead of
  // `tableResults`: the parent a rename builds its path from.
  const byId: Record<string, unknown> = {};
  // The tenant's folders, as the paged read after a rename sees them.
  const folderList: unknown[] = [];
  // Path writes to fail, by folder id.
  const failPathWrite = new Set<string>();
  const queries: Query[] = [];
  const rpc = {
    calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
    result: { data: null as unknown, error: null as unknown },
  };

  function makeChain(table: string) {
    const q: Query = { table, filters: {}, isNull: [], head: false, deleted: false };
    queries.push(q);
    const chain: Record<string, (...args: unknown[]) => unknown> = {};

    chain.order = () => chain;
    chain.range = (from: unknown, to: unknown) => {
      q.range = [from as number, to as number];
      return chain;
    };
    for (const m of ["select", "eq", "is", "update", "delete"] as const) {
      chain[m] = (...args: unknown[]) => {
        if (m === "select" && (args[1] as { head?: boolean } | undefined)?.head) q.head = true;
        if (m === "eq") q.filters[args[0] as string] = args[1];
        if (m === "is" && args[1] === null) q.isNull.push(args[0] as string);
        if (m === "update") q.updated = args[0] as Record<string, unknown>;
        if (m === "delete") q.deleted = true;
        return chain;
      };
    }

    chain.maybeSingle = () => {
      const id = q.filters.id as string | undefined;
      if (id && id in byId) return Promise.resolve({ data: byId[id], error: null });
      return Promise.resolve(tableResults[table] ?? { data: null, error: null });
    };
    chain.then = ((resolve: (v: unknown) => void) => {
      if (q.head) {
        // The three emptiness counts DELETE runs, told apart by their filters.
        const count =
          table === "folders"
            ? counts.children
            : q.isNull.includes("deletedAt")
              ? counts.liveFiles
              : counts.allFiles;
        resolve({ data: null, error: null, count });
      } else if (q.range) {
        resolve({ data: q.range[0] === 0 ? folderList : [], error: null });
      } else if (q.updated && failPathWrite.has(q.filters.id as string)) {
        resolve({ data: null, error: { message: "duplicate key value" } });
      } else if (q.updated || q.deleted) {
        resolve({ data: null, error: writeResult.error });
      } else {
        resolve(tableResults[table] ?? { data: [], error: null });
      }
    }) as unknown as (...args: unknown[]) => unknown;

    return chain;
  }

  return {
    tableResults,
    byId,
    folderList,
    failPathWrite,
    counts,
    writeResult,
    queries,
    rpc,
    mockFrom: (table: string) => makeChain(table),
    mockRpc: (fn: string, args: Record<string, unknown>) => {
      rpc.calls.push({ fn, args });
      return Promise.resolve(rpc.result);
    },
  };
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
  editable: null as string[] | null,
}));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: harness.mockFrom, rpc: harness.mockRpc }),
}));

vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
}));

vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/log", () => ({ log: { warn: vi.fn(), error: vi.fn() } }));

// The per-level walk the route falls back to while migration 070 is missing.
// Its own tests cover the walk; here it only has to be the thing called.
vi.mock("@/lib/folder-ancestors", () => ({
  getFolderAncestors: vi.fn(async () => ({
    folder: {},
    ancestors: [
      { id: "root-1", name: "Vault" },
      { id: "33333333-3333-4333-8333-333333333333", name: "Gearbox" },
    ],
  })),
}));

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
            allowed: new Set(mockScope.visible),
            editable: new Set(mockScope.editable ?? mockScope.visible),
          }
    ),
  };
});

import { GET, PUT, DELETE } from "./route";
import { logAudit } from "@/lib/audit";
import { log } from "@/lib/log";
import { getFolderAncestors } from "@/lib/folder-ancestors";

const FOLDER_ID = "33333333-3333-4333-8333-333333333333";

const gearbox = { id: FOLDER_ID, name: "Gearbox", parentId: "parent-1", path: "/Projects/Gearbox" };
const root = { id: FOLDER_ID, name: "Vault", parentId: null, path: "/" };

const admin = {
  id: "user-1",
  tenantId: "tenant-1",
  fullName: "Alice",
  role: { permissions: [PERMISSIONS.FOLDER_EDIT, PERMISSIONS.FOLDER_DELETE] },
};

const viewer = {
  id: "user-2",
  tenantId: "tenant-1",
  fullName: "Bob",
  role: { permissions: [PERMISSIONS.FILE_VIEW] },
};

type Handler = (
  request: NextRequest,
  context?: { params: Promise<Record<string, string>> }
) => Promise<Response>;

function call(
  handler: Handler,
  init: { method?: string; body?: unknown } = {},
  folderId = FOLDER_ID
) {
  const request = new NextRequest(`http://localhost/api/folders/${folderId}`, {
    method: init.method ?? "GET",
    ...(init.body !== undefined
      ? { body: JSON.stringify(init.body), headers: { "Content-Type": "application/json" } }
      : {}),
  });
  return handler(request, { params: Promise.resolve({ folderId }) });
}

const get = (folderId?: string) => call(GET, {}, folderId);
const rename = (name: unknown) => call(PUT, { method: "PUT", body: { name } });
const remove = () => call(DELETE, { method: "DELETE" });

beforeEach(() => {
  vi.clearAllMocks();
  mockTenantUser.current = admin;
  mockScope.visible = null;
  mockScope.editable = null;
  for (const key of Object.keys(harness.tableResults)) delete harness.tableResults[key];
  for (const key of Object.keys(harness.byId)) delete harness.byId[key];
  harness.byId["parent-1"] = { path: "/Projects" };
  harness.folderList.length = 0;
  harness.failPathWrite.clear();
  harness.counts.liveFiles = 0;
  harness.counts.allFiles = 0;
  harness.counts.children = 0;
  harness.writeResult.error = null;
  harness.queries.length = 0;
  harness.rpc.calls.length = 0;
  harness.rpc.result = { data: [], error: null };
});

describe("GET /api/folders/[folderId]", () => {
  it("returns 401 when not authenticated", async () => {
    mockTenantUser.current = null;
    expect((await get()).status).toBe(401);
  });

  it("rejects a malformed id before touching the database", async () => {
    expect((await get("folder-1")).status).toBe(400);
    expect(harness.queries).toHaveLength(0);
  });

  it("returns 404 when the folder is not in the caller's tenant", async () => {
    expect((await get()).status).toBe(404);
    expect(harness.queries[0]).toMatchObject({
      table: "folders",
      filters: { tenantId: "tenant-1", id: FOLDER_ID },
    });
  });

  it("returns 404, not 403, when folder access hides it", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    mockScope.visible = [];
    expect((await get()).status).toBe(404);
  });

  it("returns the folder with its ancestors, root first and named Vault", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    harness.rpc.result = {
      data: [
        { id: "root-1", name: "Root", parentId: null, depth: 2 },
        { id: "parent-1", name: "Projects", parentId: "root-1", depth: 1 },
        { id: FOLDER_ID, name: "Gearbox", parentId: "parent-1", depth: 0 },
      ],
      error: null,
    };

    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe("Gearbox");
    expect(body.ancestors).toEqual([
      { id: "root-1", name: "Vault" },
      { id: "parent-1", name: "Projects" },
      { id: FOLDER_ID, name: "Gearbox" },
    ]);
    expect(harness.rpc.calls[0]).toEqual({
      fn: "folder_ancestors",
      args: { p_tenant_id: "tenant-1", p_folder_id: FOLDER_ID },
    });
  });
});

describe("GET /api/folders/[folderId] before migration 070", () => {
  it("falls back to the per-level walk when folder_ancestors does not exist", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    harness.rpc.result = {
      data: null,
      error: { code: "PGRST202", message: "Could not find the function folder_ancestors" },
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const res = await get();

    expect(res.status).toBe(200);
    expect((await res.json()).ancestors).toEqual([
      { id: "root-1", name: "Vault" },
      { id: FOLDER_ID, name: "Gearbox" },
    ]);
    expect(vi.mocked(getFolderAncestors)).toHaveBeenCalledWith(
      expect.anything(),
      "tenant-1",
      FOLDER_ID
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("migration 070"));
    warn.mockRestore();
  });

  it("still fails loudly on any other database error", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    harness.rpc.result = { data: null, error: { code: "57014", message: "statement timeout" } };
    expect((await get()).status).toBe(500);
    expect(vi.mocked(getFolderAncestors)).not.toHaveBeenCalled();
  });
});

describe("PUT /api/folders/[folderId]", () => {
  it("returns 403 without FOLDER_EDIT", async () => {
    mockTenantUser.current = viewer;
    expect((await rename("Drivetrain")).status).toBe(403);
  });

  it("rejects a blank name", async () => {
    expect((await rename("   ")).status).toBe(400);
  });

  it("returns 404 when the folder is not in the caller's tenant", async () => {
    expect((await rename("Drivetrain")).status).toBe(404);
    expect(harness.queries.some((q) => q.updated)).toBe(false);
  });

  it("returns 403 when the folder is view-only", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    mockScope.visible = [FOLDER_ID];
    mockScope.editable = [];
    expect((await rename("Drivetrain")).status).toBe(403);
  });

  it("refuses to rename the root", async () => {
    harness.tableResults.folders = { data: root, error: null };
    expect((await rename("Drivetrain")).status).toBe(400);
  });

  it("renames the folder and rewrites its own path, scoped to the tenant", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };

    const res = await rename("Drivetrain");
    expect(res.status).toBe(200);
    const update = harness.queries.find((q) => q.updated);
    expect(update?.updated).toMatchObject({ name: "Drivetrain", path: "/Projects/Drivetrain" });
    expect(update?.filters).toMatchObject({ tenantId: "tenant-1", id: FOLDER_ID });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "folder.rename",
        details: { oldName: "Gearbox", newName: "Drivetrain" },
      })
    );
  });

  it("builds the new path from the parent's, not from the folder's own stale path", async () => {
    harness.tableResults.folders = { data: { ...gearbox, path: "/Old/Gearbox" }, error: null };

    await rename("Drivetrain");
    const update = harness.queries.find((q) => q.updated && q.filters.id === FOLDER_ID);
    expect(update?.updated).toMatchObject({ path: "/Projects/Drivetrain" });
  });

  it("rewrites every subfolder's path, and only theirs", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    harness.folderList.push(
      { id: "parent-1", parentId: "root-1", name: "Projects", path: "/Projects" },
      { id: FOLDER_ID, parentId: "parent-1", name: "Drivetrain", path: "/Projects/Drivetrain" },
      { id: "cad", parentId: FOLDER_ID, name: "CAD", path: "/Projects/Gearbox/CAD" },
      { id: "old", parentId: "cad", name: "Old", path: "/Projects/Gearbox/CAD/Old" },
      { id: "sibling", parentId: "parent-1", name: "Other", path: "/Projects/Other" }
    );

    const res = await rename("Drivetrain");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    const pathWrites = harness.queries
      .filter((q) => q.updated && q.filters.id !== FOLDER_ID)
      .map((q) => ({ id: q.filters.id, path: q.updated?.path, tenantId: q.filters.tenantId }));
    expect(pathWrites).toEqual([
      { id: "cad", path: "/Projects/Drivetrain/CAD", tenantId: "tenant-1" },
      { id: "old", path: "/Projects/Drivetrain/CAD/Old", tenantId: "tenant-1" },
    ]);
  });

  it("keeps the rename when a subfolder's path cannot be written, and says so", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    harness.folderList.push(
      { id: FOLDER_ID, parentId: "parent-1", name: "Drivetrain", path: "/Projects/Drivetrain" },
      { id: "cad", parentId: FOLDER_ID, name: "CAD", path: "/Projects/Gearbox/CAD" }
    );
    harness.failPathWrite.add("cad");

    const res = await rename("Drivetrain");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, stalePaths: 1 });
    expect(vi.mocked(log.warn)).toHaveBeenCalledWith(
      expect.stringContaining("path was not rewritten"),
      expect.objectContaining({ folderId: "cad", tenantId: "tenant-1" })
    );
    expect(vi.mocked(logAudit)).toHaveBeenCalled();
  });

  it("returns 409 when a sibling already has that name", async () => {
    harness.tableResults.folders = { data: gearbox, error: null };
    harness.writeResult.error = { code: "23505", message: "duplicate key" };

    expect((await rename("Drivetrain")).status).toBe(409);
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/folders/[folderId]", () => {
  beforeEach(() => {
    harness.tableResults.folders = { data: gearbox, error: null };
  });

  it("returns 403 without FOLDER_DELETE", async () => {
    mockTenantUser.current = viewer;
    expect((await remove()).status).toBe(403);
  });

  it("returns 404 when the folder is not in the caller's tenant", async () => {
    delete harness.tableResults.folders;
    expect((await remove()).status).toBe(404);
    expect(harness.queries.some((q) => q.deleted)).toBe(false);
  });

  it("refuses to delete the root", async () => {
    harness.tableResults.folders = { data: root, error: null };
    expect((await remove()).status).toBe(400);
  });

  it("refuses while live files remain", async () => {
    harness.counts.liveFiles = 1;
    harness.counts.allFiles = 1;
    const res = await remove();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/not empty/i);
  });

  it("refuses while subfolders remain", async () => {
    harness.counts.children = 1;
    expect((await remove()).status).toBe(409);
  });

  /**
   * A trashed file still pins its folder through the RESTRICT foreign key.
   * The old emptiness check filtered those out, so the folder looked empty,
   * Postgres refused, and the route reported success anyway.
   */
  it("names the trashed files that still pin the folder", async () => {
    harness.counts.liveFiles = 0;
    harness.counts.allFiles = 2;
    const res = await remove();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/2 deleted files/);
    expect(harness.queries.some((q) => q.deleted)).toBe(false);
  });

  it("does not report success, or log a deletion, when the database refuses", async () => {
    harness.writeResult.error = { message: "violates foreign key constraint" };
    const res = await remove();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/violates foreign key/);
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });

  it("deletes an empty folder, scoped to the tenant, and logs it", async () => {
    const res = await remove();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    const deletion = harness.queries.find((q) => q.deleted);
    expect(deletion?.filters).toMatchObject({ tenantId: "tenant-1", id: FOLDER_ID });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "folder.delete", entityId: FOLDER_ID })
    );
  });
});
