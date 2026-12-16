import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * One file, as the detail panel reads it. Beyond the row and its versions it
 * says which version is the released one: after a reopen the row's own
 * revision and current version describe the work in progress, and nothing on
 * the panel pointed back at what was approved.
 */

const state: { fake: FakeSupabase; user: unknown; visible: boolean } = {
  fake: createFakeSupabase(),
  user: null,
  visible: true,
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => actual.openScope()),
    canViewFolder: () => state.visible,
  };
});

import { GET } from "./route";

const FILE = "11111111-1111-4111-8111-111111111111";
const get = () =>
  GET(new NextRequest(`http://localhost/api/files/${FILE}`), {
    params: Promise.resolve({ fileId: FILE }),
  });

function setup(file: Record<string, unknown> = {}) {
  state.fake = createFakeSupabase({
    files: [
      {
        id: FILE,
        tenantId: "tenant-1",
        folderId: "folder-1",
        name: "bracket-drawing.pdf",
        fileType: "pdf",
        // Reopened after being released as version 3. The file's letter moved
        // to Z at the reopen; version 3 was checked in under R2.
        currentVersion: 4,
        revision: "Z",
        lifecycleState: "WIP",
        releasedVersion: 3,
        deletedAt: null,
        ...file,
      },
    ],
    file_versions: [
      { id: "v4", fileId: FILE, version: 4, revision: "Z", createdAt: "2026-12-10T00:00:00Z" },
      { id: "v3", fileId: FILE, version: 3, revision: "R2", createdAt: "2026-11-02T00:00:00Z" },
      { id: "v2", fileId: FILE, version: 2, revision: "R1", createdAt: "2026-10-01T00:00:00Z" },
    ],
    metadata_values: [],
  });
}

beforeEach(() => {
  state.user = { id: "u1", tenantId: "tenant-1", role: { permissions: ["file.view"] } };
  state.visible = true;
  setup();
});

describe("GET /api/files/[fileId]", () => {
  it("names the released version of a reopened file, with that version's own letter", async () => {
    const body = await (await get()).json();

    expect(body).toMatchObject({ currentVersion: 4, revision: "Z", releasedVersion: 3 });
    expect(body.released).toEqual({
      version: 3,
      revision: "R2",
      checkedInAt: "2026-11-02T00:00:00Z",
      // No `releasedAt` column on this row: migration 077 not applied yet.
      releasedAt: null,
    });
    expect(body.versions).toHaveLength(3);
  });

  it("names the current version while the file sits released", async () => {
    setup({ lifecycleState: "Released", releasedVersion: 4 });
    expect((await (await get()).json()).released).toMatchObject({ version: 4, revision: "Z" });
  });

  it("gives the recorded release date once migration 077 supplies it", async () => {
    setup({ releasedAt: "2026-11-20T09:00:00Z" });
    expect((await (await get()).json()).released.releasedAt).toBe("2026-11-20T09:00:00Z");
  });

  it("has no released version for a file that was never released", async () => {
    setup({ releasedVersion: null });
    expect((await (await get()).json()).released).toBeNull();
  });

  it("is a 404 for a file in a folder the caller cannot see", async () => {
    state.visible = false;
    expect((await get()).status).toBe(404);
  });

  it("is a 404 for another tenant's file", async () => {
    setup({ tenantId: "tenant-OTHER" });
    expect((await get()).status).toBe(404);
  });
});
