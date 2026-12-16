import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The listing has three jobs: return one level of the tree, drop the folders
 * the caller cannot see, and say what each folder holds — including what
 * sits beneath it, which is the part that used to be wrong ("0 files, 2
 * folders" for a folder organised into subfolders). The mock records every
 * query and RPC call so all three are observable, and the ACL scope is
 * driven per test so the visibility filter is a real filter.
 */

const harness = vi.hoisted(() => {
  type Query = {
    table: string;
    filters: Record<string, unknown>;
    isNull: string[];
    head: boolean;
    inserted?: Record<string, unknown>;
  };

  const tableResults: Record<string, { data: unknown; error: unknown }> = {};
  /** Head-count results for the fallback path, keyed `table:<parentId|folderId>`. */
  const countResults: Record<string, number> = {};
  const insertResult = { error: null as { code?: string; message?: string } | null };
  const queries: Query[] = [];
  const rpc = {
    calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
    result: { data: null as unknown, error: null as unknown },
  };

  function makeChain(table: string) {
    const q: Query = { table, filters: {}, isNull: [], head: false };
    queries.push(q);
    const chain: Record<string, (...args: unknown[]) => unknown> = {};

    for (const m of ["select", "eq", "is", "order", "insert"] as const) {
      chain[m] = (...args: unknown[]) => {
        if (m === "select" && (args[1] as { head?: boolean } | undefined)?.head) q.head = true;
        if (m === "eq") q.filters[args[0] as string] = args[1];
        if (m === "is" && args[1] === null) q.isNull.push(args[0] as string);
        if (m === "insert") q.inserted = args[0] as Record<string, unknown>;
        return chain;
      };
    }

    const one = () => {
      if (q.inserted) {
        return insertResult.error
          ? { data: null, error: insertResult.error }
          : { data: { ...q.inserted }, error: null };
      }
      return tableResults[table] ?? { data: null, error: null };
    };
    chain.maybeSingle = () => Promise.resolve(one());
    chain.single = () => Promise.resolve(one());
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
    chain.then = ((resolve: (v: unknown) => void) => {
      if (q.head) {
        const key = `${table}:${String(q.filters.parentId ?? q.filters.folderId)}`;
        resolve({ data: null, error: null, count: countResults[key] ?? 0 });
      } else {
        resolve(tableResults[table] ?? { data: [], error: null });
      }
    }) as unknown as (...args: unknown[]) => unknown;

    return chain;
  }

  return {
    tableResults,
    countResults,
    insertResult,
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
  /** null = the tenant has no ACLs, so everything is visible. */
  visible: null as string[] | null,
  /** Folders the caller may write to. Defaults to `visible`. */
  editable: null as string[] | null,
}));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: harness.mockFrom, rpc: harness.mockRpc }),
}));

vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
}));

vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    // `restrictedAny: true` is what makes `allowed` authoritative — with it
    // false, `canViewFolder` treats an unlisted folder as visible.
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

import { GET, POST } from "./route";
import { logAudit } from "@/lib/audit";

const engineer = {
  id: "user-1",
  tenantId: "tenant-1",
  fullName: "Alice",
  role: { permissions: [PERMISSIONS.FOLDER_CREATE] },
};

const viewer = {
  id: "user-2",
  tenantId: "tenant-1",
  fullName: "Bob",
  role: { permissions: [PERMISSIONS.FILE_VIEW] },
};

const drawings = { id: "d1", name: "Drawings", parentId: null, path: "/Drawings" };
const projects = { id: "d2", name: "Projects", parentId: null, path: "/Projects" };

function list(search = "") {
  return GET(new NextRequest(`http://localhost/api/folders${search}`));
}

function create(body: unknown) {
  return POST(
    new NextRequest("http://localhost/api/folders", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    })
  );
}

const listingQuery = () => harness.queries.find((q) => q.table === "folders" && !q.head);

beforeEach(() => {
  vi.clearAllMocks();
  mockTenantUser.current = engineer;
  mockScope.visible = null;
  mockScope.editable = null;
  for (const key of Object.keys(harness.tableResults)) delete harness.tableResults[key];
  for (const key of Object.keys(harness.countResults)) delete harness.countResults[key];
  harness.insertResult.error = null;
  harness.queries.length = 0;
  harness.rpc.calls.length = 0;
  harness.rpc.result = { data: [], error: null };
});

describe("GET /api/folders", () => {
  it("returns 401 when not authenticated", async () => {
    mockTenantUser.current = null;
    expect((await list()).status).toBe(401);
  });

  it("lists the top level, scoped to the caller's tenant", async () => {
    harness.tableResults.folders = { data: [drawings, projects], error: null };

    const res = await list();
    expect(res.status).toBe(200);
    expect(listingQuery()?.filters.tenantId).toBe("tenant-1");
    expect(listingQuery()?.isNull).toContain("parentId");
    expect((await res.json()).map((f: { id: string }) => f.id)).toEqual(["d1", "d2"]);
  });

  it("lists the children of a folder", async () => {
    harness.tableResults.folders = { data: [drawings], error: null };

    await list("?parentId=root-1");
    expect(listingQuery()?.filters.parentId).toBe("root-1");
    expect(harness.rpc.calls[0]).toEqual({
      fn: "folder_child_summaries",
      args: { p_tenant_id: "tenant-1", p_parent_id: "root-1", p_visible_ids: null },
    });
  });

  /**
   * One call for every folder in the listing, the top level included. The
   * old shape was two head-count queries per folder.
   */
  it("asks for every folder's counts in a single call", async () => {
    harness.tableResults.folders = { data: [drawings, projects], error: null };

    await list();
    expect(harness.rpc.calls).toHaveLength(1);
    expect(harness.rpc.calls[0].args.p_parent_id).toBeNull();
    expect(harness.queries.filter((q) => q.head)).toHaveLength(0);
  });

  /** The bug: only direct contents were counted, so this folder read "0 files". */
  it("reports the files beneath a folder as well as those directly inside it", async () => {
    harness.tableResults.folders = { data: [drawings], error: null };
    harness.rpc.result = {
      data: [{ id: "d1", directFiles: 0, totalFiles: 12, directFolders: 2, totalFolders: 3 }],
      error: null,
    };

    const [folder] = await (await list()).json();
    expect(folder._count).toEqual({ files: 0, children: 2, totalFiles: 12, totalChildren: 3 });
  });

  it("reports nothing inside a folder the summary did not mention", async () => {
    harness.tableResults.folders = { data: [drawings], error: null };

    const [folder] = await (await list()).json();
    expect(folder._count).toEqual({ files: 0, children: 0, totalFiles: 0, totalChildren: 0 });
  });

  /**
   * Hidden folders are omitted so their existence is not leaked by name. The
   * count walk is pruned to the same set so it is not leaked by number either.
   */
  it("omits folders the caller cannot view, and counts only within the visible ones", async () => {
    harness.tableResults.folders = { data: [drawings, projects], error: null };
    mockScope.visible = ["d1"];

    const body = await (await list()).json();
    expect(body.map((f: { id: string }) => f.id)).toEqual(["d1"]);
    expect(harness.rpc.calls[0].args.p_visible_ids).toEqual(["d1"]);
  });

  it("counts nothing when nothing is visible", async () => {
    harness.tableResults.folders = { data: [drawings], error: null };
    mockScope.visible = [];

    expect(await (await list()).json()).toEqual([]);
    expect(harness.rpc.calls).toHaveLength(0);
  });

  it("marks restricted folders", async () => {
    harness.tableResults.folders = {
      data: [{ ...drawings, isRestricted: true }, projects],
      error: null,
    };

    const body: Array<{ id: string; isRestricted: boolean }> = await (await list()).json();
    expect(body.find((f) => f.id === "d1")?.isRestricted).toBe(true);
    expect(body.find((f) => f.id === "d2")?.isRestricted).toBe(false);
  });

  /**
   * Until migration 070 is pasted the function does not exist. The listing
   * must keep working — with the direct counts it used to show — rather than
   * take the vault down, and it must say why in the log.
   */
  it("falls back to direct counts when the summary function is not installed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    harness.tableResults.folders = { data: [drawings], error: null };
    harness.rpc.result = {
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    };
    harness.countResults["files:d1"] = 4;
    harness.countResults["folders:d1"] = 1;

    const [folder] = await (await list()).json();
    expect(folder._count).toEqual({ files: 4, children: 1, totalFiles: 4, totalChildren: 1 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("migration 070"));
    warn.mockRestore();
  });

  it("surfaces any other counting failure rather than showing zeros", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    harness.tableResults.folders = { data: [drawings], error: null };
    harness.rpc.result = { data: null, error: { code: "42P01", message: "relation missing" } };

    const res = await list();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/^Something went wrong on our side/);
    expect(body.error).toContain(body.ref);
    expect(body.error).not.toContain("relation");
    error.mockRestore();
  });
});

describe("POST /api/folders", () => {
  it("returns 403 without FOLDER_CREATE", async () => {
    mockTenantUser.current = viewer;
    expect((await create({ name: "Assemblies" })).status).toBe(403);
  });

  it("rejects a blank name", async () => {
    expect((await create({ name: "   " })).status).toBe(400);
  });

  it("creates a top-level folder stamped with the caller's tenant", async () => {
    const res = await create({ name: "Assemblies" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      name: "Assemblies",
      parentId: null,
      path: "/Assemblies",
      tenantId: "tenant-1",
    });
    expect(vi.mocked(logAudit)).toHaveBeenCalledWith(
      expect.objectContaining({ action: "folder.create", tenantId: "tenant-1", userId: "user-1" })
    );
  });

  it("builds the path from the parent's", async () => {
    harness.tableResults.folders = { data: { path: "/Projects" }, error: null };

    const body = await (await create({ name: "Gearbox", parentId: "parent-1" })).json();
    expect(body).toMatchObject({ parentId: "parent-1", path: "/Projects/Gearbox" });
  });

  it("does not double the slash directly under the root", async () => {
    harness.tableResults.folders = { data: { path: "/" }, error: null };

    const body = await (await create({ name: "Gearbox", parentId: "root-1" })).json();
    expect(body.path).toBe("/Gearbox");
  });

  it("returns 404 when the parent is not in the caller's tenant", async () => {
    const res = await create({ name: "Gearbox", parentId: "parent-b" });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Parent folder not found");
    const lookup = harness.queries.find((q) => q.filters.id === "parent-b");
    expect(lookup?.filters.tenantId).toBe("tenant-1");
  });

  it("returns 404, not 403, when folder access hides the parent", async () => {
    harness.tableResults.folders = { data: { path: "/Projects" }, error: null };
    mockScope.visible = [];

    expect((await create({ name: "Gearbox", parentId: "parent-1" })).status).toBe(404);
  });

  it("returns 403 when the parent is view-only", async () => {
    harness.tableResults.folders = { data: { path: "/Projects" }, error: null };
    mockScope.visible = ["parent-1"];
    mockScope.editable = [];

    expect((await create({ name: "Gearbox", parentId: "parent-1" })).status).toBe(403);
  });

  it("returns 409 when a sibling already has that name", async () => {
    harness.insertResult.error = { code: "23505", message: "duplicate key" };

    expect((await create({ name: "Assemblies" })).status).toBe(409);
    expect(vi.mocked(logAudit)).not.toHaveBeenCalled();
  });
});
