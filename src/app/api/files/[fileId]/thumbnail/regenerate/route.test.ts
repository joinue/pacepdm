import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * A released file's picture is part of what was approved and never changes.
 * A released file with no picture may gain one read from its own bytes
 * (docs/plans/file-viewing.md, Stage 1).
 */

const { tableResults, writes, mockFrom, mockStorage } = vi.hoisted(() => {
  type QueryResult = { data: unknown; error: unknown };
  const tableResults: Record<string, QueryResult> = {};
  /** Every write, in order: `update:<table>`, `upload`. */
  const writes: string[] = [];

  function makeChain(table: string) {
    const chain: Record<string, (...args: unknown[]) => unknown> = {};
    const resolvable = () => tableResults[table] ?? { data: null, error: null };
    for (const m of ["select", "eq", "in", "is", "not", "order", "limit"] as const)
      chain[m] = () => chain;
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
    chain.update = () => {
      writes.push(`update:${table}`);
      const w: Record<string, (...a: unknown[]) => unknown> = {};
      w.eq = () => w;
      w.then = ((r: (v: unknown) => void) => r({ data: null, error: null })) as never;
      return w;
    };
    chain.then = ((r: (v: unknown) => void) => r(resolvable())) as never;
    return chain;
  }

  const mockStorage = {
    from: () => ({
      download: () => Promise.resolve({ data: new Blob(["sw"]), error: null }),
      upload: () => {
        writes.push("upload");
        return Promise.resolve({ error: null });
      },
    }),
  };

  return { tableResults, writes, mockFrom: (t: string) => makeChain(t), mockStorage };
});

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({ from: mockFrom, storage: mockStorage }),
}));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () =>
    Promise.resolve({
      id: "user-1",
      tenantId: "tenant-1",
      fullName: "Alice",
      role: { permissions: ["file.edit"] },
    }),
  hasPermission: (perms: string[], required: string) =>
    perms.includes("*") || perms.includes(required),
  PERMISSIONS: { FILE_EDIT: "file.edit" },
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
const { extract } = vi.hoisted(() => ({ extract: vi.fn() }));
vi.mock("@/lib/thumbnail", () => ({ extractThumbnail: extract }));
// Only the ACL scope resolver is stubbed — `loadFile` itself runs for real.
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

import { POST } from "./route";

const FILE_ID = "11111111-1111-4111-8111-111111111111";
const params = Promise.resolve({ fileId: FILE_ID });

const req = () =>
  new NextRequest(`http://localhost/api/files/${FILE_ID}/thumbnail/regenerate`, {
    method: "POST",
  });

function file(fields: { isFrozen: boolean; thumbnailKey: string | null }) {
  tableResults.files = {
    data: {
      id: FILE_ID,
      tenantId: "tenant-1",
      name: "bracket.sldprt",
      folderId: "folder-1",
      currentVersion: 2,
      ...fields,
    },
    error: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  for (const k of Object.keys(tableResults)) delete tableResults[k];
  tableResults.file_versions = { data: { storageKey: "t/files/f/v2" }, error: null };
  extract.mockResolvedValue({ data: Buffer.from("png"), ext: "png", mimeType: "image/png" });
});

describe("POST /api/files/[fileId]/thumbnail/regenerate — released files", () => {
  it("gives a released file with no picture the one inside it", async () => {
    file({ isFrozen: true, thumbnailKey: null });
    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).regenerated).toBe(true);
    expect(writes).toEqual(["upload", "update:files"]);
  });

  it("never changes a released file's picture", async () => {
    file({ isFrozen: true, thumbnailKey: "t/thumbnails/old.png" });
    const res = await POST(req(), { params });
    expect(res.status).toBe(409);
    expect(extract).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it("writes nothing to a released file when no picture is found", async () => {
    file({ isFrozen: true, thumbnailKey: null });
    extract.mockResolvedValue(null);
    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    expect((await res.json()).regenerated).toBe(false);
    expect(writes).toEqual([]);
  });

  it("still clears a broken picture on a file in work", async () => {
    file({ isFrozen: false, thumbnailKey: "t/thumbnails/broken.png" });
    extract.mockResolvedValue(null);
    const res = await POST(req(), { params });
    expect((await res.json()).cleared).toBe(true);
    expect(writes).toEqual(["update:files"]);
  });
});
