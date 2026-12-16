import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The search route answers three callers (the full search page, the ⌘K
 * palette, the pickers), so these pin what they rely on: every query is
 * tenant-scoped, the palette's `limit` reaches the database, folder ACLs
 * still hide rows (even when a small limit means reading past them), and one
 * bucket failing does not take the others down.
 */

const harness = vi.hoisted(() => {
  type Query = {
    table: string;
    eq: Record<string, unknown>;
    not: unknown[][];
    limit?: number;
    or?: string;
  };
  const queries: Query[] = [];
  const results: Record<string, { data: unknown; error: unknown }> = {};
  /** search_ranked: by default "not deployed", so the per-table path answers. */
  const rpc = {
    calls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
    result: { data: null as unknown, error: null as unknown },
  };

  function makeChain(table: string) {
    const q: Query = { table, eq: {}, not: [] };
    queries.push(q);
    const chain: Record<string, (...args: unknown[]) => unknown> = {};
    for (const m of ["select", "is", "order", "neq"]) chain[m] = () => chain;
    chain.ilike = (col, pattern) => {
      q.or = `${col as string}.ilike.${pattern as string}`;
      return chain;
    };
    chain.eq = (col, val) => {
      q.eq[col as string] = val;
      return chain;
    };
    chain.not = (...args) => {
      q.not.push(args);
      return chain;
    };
    chain.limit = (n) => {
      q.limit = n as number;
      return chain;
    };
    chain.or = (expr) => {
      q.or = expr as string;
      return chain;
    };
    chain.then = ((resolve: (v: unknown) => void) =>
      resolve(results[table] ?? { data: [], error: null })) as unknown as (
      ...args: unknown[]
    ) => unknown;
    return chain;
  }

  return {
    queries,
    results,
    rpc,
    from: (t: string) => makeChain(t),
    callRpc: (fn: string, args: Record<string, unknown>) => {
      rpc.calls.push({ fn, args });
      return Promise.resolve(rpc.result);
    },
  };
});

const mockTenantUser = vi.hoisted(() => ({
  current: null as null | {
    id: string;
    tenantId: string;
    fullName: string;
    role: { permissions: string[] };
  },
}));

const mockScope = vi.hoisted(() => ({ visible: null as string[] | null }));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: harness.from, rpc: harness.callRpc }),
}));

vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
}));

vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () =>
      mockScope.visible === null
        ? actual.openScope()
        : { ...actual.openScope(), restrictedAny: true, allowed: new Set(mockScope.visible) }
    ),
  };
});

vi.mock("@/lib/log", () => ({ log: { error: vi.fn(), warn: vi.fn() } }));

import { GET } from "./route";
import { log } from "@/lib/log";

const call = (qs: string) =>
  GET(new NextRequest(`http://localhost/api/search?${qs}`), { params: Promise.resolve({}) });

beforeEach(() => {
  harness.queries.length = 0;
  for (const k of Object.keys(harness.results)) delete harness.results[k];
  mockScope.visible = null;
  mockTenantUser.current = {
    id: "tu-1",
    tenantId: "tenant-1",
    fullName: "Alice",
    role: { permissions: [] },
  };
  harness.rpc.calls.length = 0;
  harness.rpc.result = {
    data: null,
    error: { code: "PGRST202", message: "Could not find the function public.search_ranked" },
  };
  vi.mocked(log.error).mockClear();
  vi.mocked(log.warn).mockClear();
});

describe("GET /api/search — per-table fallback (072 not applied)", () => {
  it("401s without a session", async () => {
    mockTenantUser.current = null;
    const res = await call("q=bracket");
    expect(res.status).toBe(401);
  });

  it("returns empty buckets and reads nothing for an empty query", async () => {
    const res = await call("q=");
    expect(await res.json()).toEqual({ files: [], ecos: [], parts: [], boms: [] });
    expect(harness.queries).toHaveLength(0);
  });

  it("scopes every bucket to the caller's tenant", async () => {
    await call("q=bracket");
    const tables = harness.queries.map((q) => q.table).sort();
    expect(tables).toEqual(["boms", "ecos", "files", "folders", "parts"]);
    for (const q of harness.queries) expect(q.eq.tenantId).toBe("tenant-1");
  });

  it("passes the palette's limit to the database, defaulting to 50", async () => {
    await call("q=bracket&limit=5");
    expect(harness.queries.every((q) => q.limit === 5)).toBe(true);
    harness.queries.length = 0;
    await call("q=bracket");
    expect(harness.queries.every((q) => q.limit === 50)).toBe(true);
  });

  it("rejects a limit out of range", async () => {
    const res = await call("q=bracket&limit=500");
    expect(res.status).toBe(400);
  });

  it("reads only the bucket asked for", async () => {
    const res = await call("q=bracket&type=files");
    expect(harness.queries.map((q) => q.table)).toEqual(["files"]);
    expect(Object.keys(await res.json())).toEqual(["files"]);
  });

  it("excludes the root folder with IS NOT NULL, not a string comparison", async () => {
    await call("q=mech&type=folders");
    expect(harness.queries[0].not).toEqual([["parentId", "is", null]]);
  });

  it("hides files in folders the caller cannot view, reading past them under a small limit", async () => {
    mockScope.visible = ["open"];
    harness.results.files = {
      data: [
        { id: "a", folderId: "secret" },
        { id: "b", folderId: "secret" },
        { id: "c", folderId: "open" },
      ],
      error: null,
    };
    const res = await call("q=x&type=files&limit=1");
    // A restricted caller reads the full ceiling so the filter has rows to keep…
    expect(harness.queries[0].limit).toBe(50);
    // …and gets back only what it may see, trimmed to the limit.
    expect((await res.json()).files).toEqual([{ id: "c", folderId: "open" }]);
  });

  it("keeps the other buckets when one fails, and logs the failure", async () => {
    harness.results.ecos = { data: null, error: { message: "boom" } };
    harness.results.parts = { data: [{ id: "p1" }], error: null };
    const res = await call("q=bracket");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ecos).toEqual([]);
    expect(body.parts).toEqual([{ id: "p1" }]);
    expect(log.error).toHaveBeenCalledWith(
      "search bucket failed",
      expect.any(Error),
      expect.objectContaining({ bucket: "ecos", tenantId: "tenant-1" })
    );
  });

  it("says which migration is missing", async () => {
    await call("q=bracket");
    expect(log.warn).toHaveBeenCalledWith(
      expect.stringContaining("migration 072"),
      expect.objectContaining({ tenantId: "tenant-1" })
    );
  });

  it("searches BOMs by name only: the table has no description column", async () => {
    await call("q=frame&type=boms");
    expect(harness.queries[0].or).toBe("name.ilike.%frame%");
  });

  it("quotes the term so a comma cannot split the filter", async () => {
    await call(`q=${encodeURIComponent("M6, bolt")}&type=parts`);
    expect(harness.queries[0].or).toContain('"%M6, bolt%"');
  });
});

describe("GET /api/search — ranked (072 applied)", () => {
  const ranked = (rows: { kind: string; score: number; data: Record<string, unknown> }[]) => {
    harness.rpc.result = {
      data: rows.map((r) => ({ id: r.data.id, ...r })),
      error: null,
    };
  };

  it("asks the database to rank, with the tenant from the session", async () => {
    ranked([]);
    await call("q=bracket&limit=5");
    expect(harness.rpc.calls).toEqual([
      {
        fn: "search_ranked",
        args: {
          p_tenant_id: "tenant-1",
          p_term: "bracket",
          p_limit: 5,
          p_kinds: null,
          p_category: null,
          p_state: null,
          p_visible_folder_ids: null,
        },
      },
    ]);
    // No per-table reads when the function answers.
    expect(harness.queries).toHaveLength(0);
  });

  it("returns each kind best match first, in the response shape callers read", async () => {
    ranked([
      { kind: "parts", score: 40, data: { id: "p-contains" } },
      { kind: "parts", score: 100, data: { id: "p-exact" } },
      { kind: "files", score: 75, data: { id: "f1", folderId: "fo1" } },
    ]);
    const body = await (await call("q=P-100")).json();
    expect(body.parts.map((p: { id: string }) => p.id)).toEqual(["p-exact", "p-contains"]);
    expect(body.files).toEqual([{ id: "f1", folderId: "fo1", searchScore: 75 }]);
    expect(body.parts.map((p: { searchScore: number }) => p.searchScore)).toEqual([100, 40]);
    expect(body.ecos).toEqual([]);
    expect(body.boms).toEqual([]);
    expect(body.folders).toEqual([]);
  });

  it("narrows to the asked-for kind and passes the page's filters", async () => {
    ranked([]);
    const body = await (await call("q=x&type=files&category=PART&state=Released")).json();
    expect(harness.rpc.calls[0].args).toMatchObject({
      p_kinds: ["files"],
      p_category: "PART",
      p_state: "Released",
    });
    expect(Object.keys(body)).toEqual(["files"]);
  });

  it("passes the folders the caller may see, and filters again on the way out", async () => {
    mockScope.visible = ["open"];
    ranked([
      { kind: "files", score: 90, data: { id: "a", folderId: "secret" } },
      { kind: "files", score: 80, data: { id: "b", folderId: "open" } },
      { kind: "folders", score: 70, data: { id: "secret" } },
    ]);
    const body = await (await call("q=x")).json();
    expect(harness.rpc.calls[0].args.p_visible_folder_ids).toEqual(["open"]);
    expect(body.files).toEqual([{ id: "b", folderId: "open", searchScore: 80 }]);
    expect(body.folders).toEqual([]);
  });

  it("falls back to the per-table search when the function errors", async () => {
    harness.rpc.result = { data: null, error: { code: "57014", message: "statement timeout" } };
    harness.results.parts = { data: [{ id: "p1" }], error: null };
    const body = await (await call("q=bracket")).json();
    expect(body.parts).toEqual([{ id: "p1" }]);
    expect(log.error).toHaveBeenCalledWith(
      expect.stringContaining("search_ranked failed"),
      expect.anything(),
      expect.objectContaining({ tenantId: "tenant-1" })
    );
  });

  it("does not rank a filter-only search: there is no term to rank by", async () => {
    await call("category=PART");
    expect(harness.rpc.calls).toHaveLength(0);
    expect(harness.queries.length).toBeGreaterThan(0);
  });
});
