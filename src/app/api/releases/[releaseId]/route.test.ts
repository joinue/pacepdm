import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { FolderAccessScope } from "@/lib/folder-access";

/**
 * A release read in the app. What is pinned is AUD-003 ACL-1: a file of the
 * release in a folder the caller cannot open is left out and counted, by the
 * caller's own folder access.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/folder-access")>();
  return {
    ...real,
    // The caller may open "folder-open" only.
    getFolderAccessScope: vi.fn(async (): Promise<FolderAccessScope> => ({
      ...real.openScope(),
      restrictedAny: true,
      allowed: new Set(["folder-open"]),
      restricted: new Set(["folder-secret"]),
    })),
  };
});

import { GET } from "./route";
import { getFolderAccessScope } from "@/lib/folder-access";

const T = "11111111-1111-4111-8111-111111111111";
const REL = "22222222-2222-4222-8222-222222222222";
const user = { id: "u-1", tenantId: T, roleId: "r-1", role: { permissions: ["file.view"] } };

const file = (fileId: string) => ({
  fileId,
  fileName: `${fileId}.pdf`,
  fileType: "pdf",
  versionId: `${fileId}-v1`,
  version: 1,
  revision: "A",
  storageKey: `${T}/${fileId}`,
  lifecycleState: "Released",
});

const get = (releaseId = REL) =>
  GET(new NextRequest(`http://localhost/api/releases/${releaseId}`), {
    params: Promise.resolve({ releaseId }),
  });

beforeEach(() => {
  state.user = user;
  state.fake = createFakeSupabase({
    releases: [
      {
        id: REL,
        tenantId: T,
        ecoId: "eco-1",
        ecoNumber: "ECO-0001",
        name: "R1",
        releasedAt: "2026-12-01T00:00:00Z",
        releasedById: "u-1",
        note: "Why",
        manifest: {
          parts: [],
          boms: [],
          files: [file("f-open"), file("f-secret")],
          change: { title: "t", reason: null, description: null },
        },
      },
    ],
    files: [
      { id: "f-open", tenantId: T, folderId: "folder-open" },
      { id: "f-secret", tenantId: T, folderId: "folder-secret" },
    ],
  });
});

describe("GET /api/releases/[releaseId]", () => {
  it("refuses without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });

  it("is a 404 for another tenant's release", async () => {
    state.fake.tables.releases[0].tenantId = "33333333-3333-4333-8333-333333333333";
    expect((await get()).status).toBe(404);
  });

  it("leaves out files in folders the caller cannot open, and says how many", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.manifest.files.map((f: { fileId: string }) => f.fileId)).toEqual(["f-open"]);
    expect(body.filesHidden).toBe(1);
    expect(getFolderAccessScope).toHaveBeenCalledWith(expect.objectContaining({ id: "u-1" }));
  });
});
