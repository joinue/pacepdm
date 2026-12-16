import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * `planVaultZip` does the tree walk, the ACL check and the size check (it has
 * its own tests); this route decides what its answer means to the caller. So
 * the planner is mocked outright, and the tests are about the mapping, not
 * the walk. Prepare mints no token and writes no audit row: the zip route
 * plans again under the caller's access and records the download itself.
 */

const mockTenantUser = vi.hoisted(() => ({
  current: null as { id: string; tenantId: string; role: { permissions: string[] } } | null,
}));

const planner = vi.hoisted(() => ({
  result: null as unknown,
  calls: [] as Array<{ tenantId: string; request: unknown }>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => ({ from: vi.fn() }) }));

vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(mockTenantUser.current),
}));

vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return { ...actual, getFolderAccessScope: vi.fn(async () => actual.openScope()) };
});

vi.mock("@/lib/vault-zip", () => ({
  planVaultZip: vi.fn(async (_db: unknown, tenantId: string, _scope: unknown, request: unknown) => {
    planner.calls.push({ tenantId, request });
    return planner.result;
  }),
}));

import { POST } from "./route";

const FOLDER_ID = "33333333-3333-4333-8333-333333333333";
const engineer = { id: "user-1", tenantId: "tenant-1", role: { permissions: ["file.view"] } };

function prepare(folderId = FOLDER_ID) {
  return POST(
    new NextRequest(`http://localhost/api/folders/${folderId}/download/prepare`, {
      method: "POST",
    }),
    { params: Promise.resolve({ folderId }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTenantUser.current = engineer;
  planner.calls.length = 0;
  planner.result = {
    ok: true,
    entries: [{ storageKey: "k1", path: "Gearbox/a.step", size: 400 }],
    totalBytes: 400,
    zipName: "Gearbox",
    skipped: 0,
  };
});

describe("POST /api/folders/[folderId]/download/prepare", () => {
  it("returns 401 when not authenticated", async () => {
    mockTenantUser.current = null;
    expect((await prepare()).status).toBe(401);
  });

  it("returns 403 without file.view", async () => {
    mockTenantUser.current = { ...engineer, role: { permissions: [] } };
    expect((await prepare()).status).toBe(403);
    expect(planner.calls).toHaveLength(0);
  });

  it("plans the folder for the caller's tenant", async () => {
    await prepare();
    expect(planner.calls).toEqual([
      { tenantId: "tenant-1", request: { kind: "folder", folderId: FOLDER_ID } },
    ]);
  });

  it("passes the planner's refusal through with its status, message and details", async () => {
    planner.result = {
      ok: false,
      status: 413,
      message: "This folder is 5 KB, and one zip can be at most 1 KB.",
      details: { totalBytes: 5000, maxBytes: 1000 },
    };
    const res = await prepare();
    expect(res.status).toBe(413);
    const body = await res.json();
    expect(body.error).toBe("This folder is 5 KB, and one zip can be at most 1 KB.");
    expect(body.details).toEqual({ totalBytes: 5000, maxBytes: 1000 });
  });

  it("returns 404 when the planner cannot find the folder", async () => {
    planner.result = { ok: false, status: 404, message: "Folder not found" };
    const res = await prepare();
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Folder not found");
  });

  it("answers with the size of the zip and no token", async () => {
    const res = await prepare();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ count: 1, totalBytes: 400, rootName: "Gearbox" });
  });
});
