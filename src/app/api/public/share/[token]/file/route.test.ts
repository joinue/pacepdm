import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * The file route hands one document of a share link to a stranger, signed at
 * the moment it is asked for. The suite covers:
 *
 *   - the same gates as the content route (token, password cookie)
 *   - that only a document the page shows can be fetched: the released
 *     version of a file, a document in the part's package, a file in the
 *     release, and nothing through a BOM link
 *   - that "view only" cannot be turned into a download
 *   - what the copy is called, and what the activity log records
 *
 * `@/lib/share-tokens` and `@/lib/share-document` run for real.
 */

const { tableResults, signed, mockFrom, mockStorage, inserts } = vi.hoisted(() => {
  type QueryResult = { data: unknown; error: unknown };
  type Handler = QueryResult | ((filters: Record<string, unknown>) => QueryResult);
  const tableResults: Record<string, Handler> = {};
  const inserts: { table: string; row: Record<string, unknown> }[] = [];
  const signed: {
    result: { data: unknown; error: unknown };
    calls: { key: string; seconds: number; download?: string }[];
  } = { result: { data: { signedUrl: "https://storage.test/signed?x=1" }, error: null }, calls: [] };

  function makeChain(table: string) {
    const filters: Record<string, unknown> = {};
    const chain: Record<string, (...args: unknown[]) => unknown> = {};
    const resolvable = (): QueryResult => {
      const handler = tableResults[table];
      if (typeof handler === "function") return handler(filters);
      return handler ?? { data: null, error: null };
    };
    for (const m of ["select", "eq", "in", "is", "order", "limit", "range"] as const) {
      chain[m] = (...args: unknown[]) => {
        if (m === "eq" && args.length === 2) filters[args[0] as string] = args[1];
        // A paged read (selectAllIn): the handler sees which page is asked.
        if (m === "range") filters.__from = args[0];
        return chain;
      };
    }
    chain.single = () => resolvable();
    chain.maybeSingle = () => resolvable();
    chain.insert = (row: unknown) => {
      inserts.push({ table, row: row as Record<string, unknown> });
      return Promise.resolve({ data: null, error: null });
    };
    chain.then = ((r: (v: unknown) => void) => r(resolvable())) as never;
    return chain;
  }

  const mockStorage = {
    from: () => ({
      createSignedUrl: (key: string, seconds: number, opts?: { download?: string }) => {
        signed.calls.push({ key, seconds, download: opts?.download });
        return Promise.resolve(signed.result);
      },
    }),
  };
  return { tableResults, signed, mockFrom: (t: string) => makeChain(t), mockStorage, inserts };
});

const { releaseResult, packageResult } = vi.hoisted(() => ({
  releaseResult: { current: null as unknown },
  packageResult: { current: null as unknown },
}));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({
    from: mockFrom,
    storage: mockStorage,
    rpc: () => Promise.resolve({ data: null, error: null }),
  }),
}));
// The link creator's folder access (src/lib/share-scope.ts). Allows every
// folder unless a test narrows it. In these tests a release file's "folder"
// is its fileId, so a test can hide one file by id.
const creatorCanView = vi.hoisted(() => ({ current: (() => true) as (folderId: string) => boolean }));
vi.mock("@/lib/share-scope", () => ({
  shareFolderFilter: vi.fn(async () => (folderId: string) => creatorCanView.current(folderId)),
}));
const hideReleaseFilesMock = vi.hoisted(
  () =>
    async (
      _db: unknown,
      _tenantId: string,
      release: { manifest: { files: { fileId: string }[] } },
      canView: (folderId: string) => boolean
    ) => {
      const files = release.manifest.files.filter((f) => canView(f.fileId));
      return {
        release: { ...release, manifest: { ...release.manifest, files } },
        filesHidden: release.manifest.files.length - files.length,
      };
    }
);

vi.mock("@/lib/releases", () => ({
  getReleaseById: vi.fn(async () => releaseResult.current),
  hideReleaseFiles: vi.fn(hideReleaseFilesMock),
}));
vi.mock("@/lib/part-package", () => ({
  buildPartPackage: vi.fn(async () => packageResult.current),
}));

// A package's contents, as lib/share-package.ts would resolve them; that module
// is tested on its own. `packageDocuments` runs for real: it decides what the
// file route may serve.
const sharePackage = vi.hoisted(() => ({
  loaded: null as unknown,
  items: [] as unknown[],
}));
vi.mock("@/lib/share-package", async (original) => {
  const actual = await original<typeof import("@/lib/share-package")>();
  return {
    ...actual,
    loadSharePackage: vi.fn(async () => sharePackage.loaded),
    resolveSharePackageItems: vi.fn(async () => sharePackage.items),
  };
});

import { GET } from "./route";
import { unlockCookieName, unlockCookieValue, hashPassword } from "@/lib/share-tokens";

const TOKEN = "vJk3nQ7pR2sT5uW8xY1zA4bC6dE9fG0h";
const params = Promise.resolve({ token: TOKEN });

let ipCounter = 0;
function request(query = "", opts: { cookie?: string } = {}): NextRequest {
  const headers: Record<string, string> = { "x-forwarded-for": `10.3.0.${++ipCounter % 250}` };
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`http://localhost/api/public/share/${TOKEN}/file${query}`, { headers });
}

const baseToken = {
  id: "tok-1",
  tenantId: "tenant-1",
  token: TOKEN,
  resourceType: "file",
  resourceId: "file-1",
  createdById: "user-1",
  createdAt: "2026-01-01T00:00:00.000Z",
  expiresAt: null as string | null,
  revokedAt: null as string | null,
  allowDownload: true,
  passwordHash: null as string | null,
  label: null,
  accessCount: 0,
  lastAccessedAt: null,
  includeWip: false,
};
function givenToken(overrides: Record<string, unknown> = {}) {
  tableResults["share_tokens"] = { data: { ...baseToken, ...overrides }, error: null };
}

/** Released at v3 (Rev B), then reopened and checked in again as v4 (Rev C). */
const reopened = {
  id: "file-1",
  tenantId: "tenant-1",
  name: "drawing.pdf",
  fileType: "pdf",
  currentVersion: 4,
  revision: "C",
  lifecycleState: "WIP",
  releasedVersion: 3 as number | null,
};
function givenFile(row: Record<string, unknown>) {
  tableResults["files"] = (filters) =>
    filters.tenantId === "tenant-1" ? { data: row, error: null } : { data: null, error: null };
}

/** What the access log recorded, as "action", "action:reason" or "action@fileId". */
async function logged(): Promise<string[]> {
  await new Promise((r) => setTimeout(r, 0));
  return inserts
    .filter((i) => i.table === "share_token_access")
    .map((i) =>
      i.row.failureReason
        ? `${i.row.action}:${i.row.failureReason}`
        : `${i.row.action}@${i.row.fileId}`
    );
}

beforeEach(() => {
  creatorCanView.current = () => true;
  vi.clearAllMocks();
  for (const key of Object.keys(tableResults)) delete tableResults[key];
  signed.result = { data: { signedUrl: "https://storage.test/signed?x=1" }, error: null };
  signed.calls.length = 0;
  inserts.length = 0;
  releaseResult.current = null;
  packageResult.current = null;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  tableResults["file_versions"] = (filters) => ({
    data: {
      storageKey: `vault/tenant-1/file-1/v${filters.version}`,
      revision: filters.version === 3 ? "B" : "C",
    },
    error: null,
  });
});

describe("the gates", () => {
  it("404s a revoked link, and signs nothing", async () => {
    givenToken({ revokedAt: "2026-02-01T00:00:00.000Z" });
    const res = await GET(request("?download=1"), { params });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("revoked");
    expect(signed.calls).toEqual([]);
  });

  it("404s an expired link", async () => {
    givenToken({ expiresAt: "2020-01-01T00:00:00.000Z" });
    expect((await GET(request("?download=1"), { params })).status).toBe(404);
  });

  it("401s a password-protected link without its unlock cookie", async () => {
    givenToken({ passwordHash: await hashPassword("hunter2") });
    givenFile(reopened);
    const res = await GET(request("?download=1"), { params });
    expect(res.status).toBe(401);
    expect(signed.calls).toEqual([]);
  });

  it("serves it once the link is unlocked", async () => {
    givenToken({ passwordHash: await hashPassword("hunter2") });
    givenFile(reopened);
    const cookie = `${unlockCookieName(TOKEN)}=${unlockCookieValue(TOKEN)}`;
    expect((await GET(request("?download=1", { cookie }), { params })).status).toBe(302);
  });
});

describe("a file link", () => {
  it("redirects a download to a link signed for one minute, for the released version", async () => {
    givenToken();
    givenFile(reopened);
    const res = await GET(request("?download=1"), { params });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://storage.test/signed?x=1");
    expect(res.headers.get("cache-control")).toBe("no-store");
    // v3 is what was released; v4 was checked in since and is not handed over.
    expect(signed.calls).toEqual([
      { key: "vault/tenant-1/file-1/v3", seconds: 60, download: "drawing_RevB.pdf" },
    ]);
  });

  it("records the download when it happens, against the file", async () => {
    givenToken();
    givenFile(reopened);
    await GET(request("?download=1"), { params });
    expect(await logged()).toEqual(["download@file-1"]);
  });

  it("names a preliminary copy as preliminary", async () => {
    givenToken({ includeWip: true });
    givenFile(reopened);
    await GET(request("?download=1"), { params });
    expect(signed.calls[0]).toMatchObject({
      key: "vault/tenant-1/file-1/v4",
      download: "PRELIMINARY-drawing_RevC.pdf",
    });
  });

  it("refuses a download on a view-only link, and records the attempt", async () => {
    givenToken({ allowDownload: false });
    givenFile(reopened);
    const res = await GET(request("?download=1"), { params });
    expect(res.status).toBe(403);
    expect(signed.calls).toEqual([]);
    expect(await logged()).toEqual(["download:not_allowed"]);
  });

  it("serves a drawable file inline on a view-only link, without a download name", async () => {
    givenToken({ allowDownload: false });
    givenFile(reopened);
    const res = await GET(request(), { params });
    expect(res.status).toBe(302);
    expect(signed.calls[0].download).toBeUndefined();
    // The page load already recorded the view of a file link.
    expect(await logged()).toEqual([]);
  });

  /**
   * Inline is for drawing the file in the page. A native CAD file cannot be
   * drawn, so serving it "inline" would hand it over: a download on a link
   * that forbids them.
   */
  it("does not serve inline what the browser cannot draw", async () => {
    givenToken({ allowDownload: false });
    givenFile({ ...reopened, name: "bracket.sldprt", fileType: "sldprt" });
    const res = await GET(request(), { params });
    expect(res.status).toBe(400);
    expect(signed.calls).toEqual([]);
  });

  it("has nothing for a file that was never released", async () => {
    givenToken();
    givenFile({ ...reopened, releasedVersion: null });
    const res = await GET(request("?download=1"), { params });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("not_released");
    expect(signed.calls).toEqual([]);
  });

  it("has nothing for a file that was made obsolete", async () => {
    givenToken({ includeWip: true });
    givenFile({ ...reopened, lifecycleState: "Obsolete" });
    const res = await GET(request("?download=1"), { params });
    expect(res.status).toBe(410);
    expect(signed.calls).toEqual([]);
  });

  it("does not serve another file by id through this link", async () => {
    givenToken();
    givenFile(reopened);
    expect((await GET(request("?id=file-2&download=1"), { params })).status).toBe(404);
    expect(signed.calls).toEqual([]);
  });

  it("does not reach a file in another workspace", async () => {
    givenToken({ tenantId: "tenant-2" });
    givenFile(reopened);
    expect((await GET(request("?download=1"), { params })).status).toBe(404);
  });

  it("answers 500 when storage will not sign", async () => {
    givenToken();
    givenFile(reopened);
    signed.result = { data: null, error: { message: "gone" } };
    expect((await GET(request("?download=1"), { params })).status).toBe(500);
  });
});

describe("a part link", () => {
  const pkg = {
    files: [
      {
        fileId: "file-a",
        fileName: "a.pdf",
        fileType: "pdf",
        storageKey: "vault/a.pdf",
        version: 2,
        revision: "B",
        isPreliminary: false,
      },
    ],
  };
  beforeEach(() => {
    givenToken({ resourceType: "part", resourceId: "part-1" });
    packageResult.current = pkg;
  });

  it("serves a document that is in the part's package", async () => {
    const res = await GET(request("?id=file-a&download=1"), { params });
    expect(res.status).toBe(302);
    expect(signed.calls[0]).toMatchObject({ key: "vault/a.pdf", download: "a_RevB.pdf" });
    expect(await logged()).toEqual(["download@file-a"]);
  });

  it("records which document was opened, since the page load cannot say", async () => {
    await GET(request("?id=file-a"), { params });
    expect(await logged()).toEqual(["view-content@file-a"]);
  });

  /** A document withheld from the package (not released) is not on the page. */
  it("does not serve a document that is not in the package", async () => {
    const res = await GET(request("?id=file-withheld&download=1"), { params });
    expect(res.status).toBe(404);
    expect(signed.calls).toEqual([]);
  });

  it("needs to be told which document", async () => {
    expect((await GET(request("?download=1"), { params })).status).toBe(404);
  });
});

describe("a SOLIDWORKS document's picture", () => {
  const pkg = {
    files: [
      {
        fileId: "file-sw",
        fileName: "bracket.SLDPRT",
        fileType: "sldprt",
        storageKey: "vault/bracket.sldprt",
        version: 3,
        revision: "B",
        isPreliminary: false,
      },
    ],
  };
  /** The file's current version, and whether a picture was saved for it. */
  function givenStored(currentVersion: number, thumbnailKey: string | null) {
    tableResults["files"] = (filters) =>
      filters.tenantId !== "tenant-1" || filters.__from !== 0
        ? { data: [], error: null }
        : { data: [{ id: "file-sw", currentVersion, thumbnailKey }], error: null };
  }
  beforeEach(() => {
    givenToken({ resourceType: "part", resourceId: "part-1", allowDownload: false });
    packageResult.current = pkg;
  });

  it("serves the picture of the version on the link, on a view-only link", async () => {
    givenStored(3, "thumbs/bracket.png");
    const res = await GET(request("?id=file-sw&picture=1"), { params });
    expect(res.status).toBe(302);
    expect(signed.calls).toEqual([{ key: "thumbs/bracket.png", seconds: 60, download: undefined }]);
    expect(await logged()).toEqual(["view-content@file-sw"]);
  });

  it("has no picture once the file has moved past the version on the link", async () => {
    givenStored(4, "thumbs/bracket.png");
    const res = await GET(request("?id=file-sw&picture=1"), { params });
    expect(res.status).toBe(404);
    expect(signed.calls).toEqual([]);
  });

  it("has no picture when none was saved", async () => {
    givenStored(3, null);
    expect((await GET(request("?id=file-sw&picture=1"), { params })).status).toBe(404);
  });

  it("does not hand over the document itself inline", async () => {
    givenStored(3, "thumbs/bracket.png");
    expect((await GET(request("?id=file-sw"), { params })).status).toBe(400);
    expect(signed.calls).toEqual([]);
  });

  it("refuses a picture and a download in one request", async () => {
    givenToken({ resourceType: "part", resourceId: "part-1", allowDownload: true });
    givenStored(3, "thumbs/bracket.png");
    expect((await GET(request("?id=file-sw&picture=1&download=1"), { params })).status).toBe(400);
  });
});

describe("a release link", () => {
  beforeEach(() => {
    givenToken({ resourceType: "release", resourceId: "rel-1" });
    releaseResult.current = {
      manifest: {
        files: [
          {
            fileId: "file-9",
            fileName: "drawing.pdf",
            fileType: "pdf",
            version: 2,
            revision: "B",
            storageKey: "vault/tenant-1/file-9/v2",
          },
        ],
      },
    };
  });

  it("serves a file the release froze, at the version it froze", async () => {
    const res = await GET(request("?id=file-9&download=1"), { params });
    expect(res.status).toBe(302);
    expect(signed.calls[0]).toMatchObject({
      key: "vault/tenant-1/file-9/v2",
      download: "drawing_RevB.pdf",
    });
  });

  it("does not serve a file that is not in the release", async () => {
    expect((await GET(request("?id=file-1&download=1"), { params })).status).toBe(404);
  });

  /** AUD-003 ACL-2: a link carries no more than its creator can open now. */
  it("does not serve a released file in a folder the link's creator cannot open", async () => {
    creatorCanView.current = (folderId) => folderId !== "file-9";
    expect((await GET(request("?id=file-9&download=1"), { params })).status).toBe(404);
    expect(signed.calls).toEqual([]);
  });
});

describe("a BOM link", () => {
  it("has no documents", async () => {
    givenToken({ resourceType: "bom", resourceId: "bom-1" });
    const res = await GET(request("?download=1"), { params });
    expect(res.status).toBe(400);
    expect(signed.calls).toEqual([]);
  });
});

describe("a package link", () => {
  beforeEach(() => {
    givenToken({ resourceType: "package", resourceId: "pkg-1" });
    sharePackage.loaded = { pkg: { id: "pkg-1", name: "RFQ" }, items: [] };
    sharePackage.items = [
      {
        itemType: "file",
        itemId: "file-b",
        file: {
          fileId: "file-b",
          fileName: "b.pdf",
          fileType: "pdf",
          storageKey: "vault/b.pdf",
          version: 3,
          revision: "C",
          isPreliminary: false,
          releasedAt: null,
        },
      },
      {
        itemType: "file",
        itemId: "file-new",
        file: { fileId: "file-new", fileName: "new.pdf", fileType: "pdf", isPreliminary: false, releasedAt: null, notReleased: true },
      },
    ];
  });

  it("serves a document that is in the package", async () => {
    const res = await GET(request("?id=file-b&download=1"), { params });
    expect(res.status).toBe(302);
    expect(signed.calls[0]).toMatchObject({ key: "vault/b.pdf" });
  });

  /** In the list, but nothing released: there is nothing to hand over. */
  it("refuses a document that is not in it, or has nothing to hand over", async () => {
    expect((await GET(request("?id=file-x"), { params })).status).toBe(404);
    expect((await GET(request("?id=file-new"), { params })).status).toBe(404);
    expect(signed.calls).toEqual([]);
  });

  it("refuses everything once the package is deleted", async () => {
    sharePackage.loaded = null;
    expect((await GET(request("?id=file-b"), { params })).status).toBe(404);
  });
});
