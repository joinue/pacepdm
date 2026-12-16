import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * How the browser shows a file. Reading it is gated like every file read:
 * another tenant's file, or one in a folder the caller cannot see, is a 404.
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
  GET(new NextRequest(`http://localhost/api/files/${FILE}/preview`), {
    params: Promise.resolve({ fileId: FILE }),
  });

function setup(over: Record<string, unknown> = {}) {
  state.fake = createFakeSupabase({
    files: [
      {
        id: FILE,
        tenantId: "tenant-1",
        folderId: "folder-1",
        name: "notes.docx",
        fileType: "docx",
        currentVersion: 1,
        thumbnailKey: null,
        deletedAt: null,
        ...over,
      },
    ],
    file_versions: [],
  });
}

beforeEach(() => {
  state.user = { id: "u1", tenantId: "tenant-1", role: { permissions: ["file.view"] } };
  state.visible = true;
  setup();
});

describe("GET /api/files/[fileId]/preview", () => {
  it("says a type the viewer cannot render cannot be previewed", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ canPreview: false, fileType: "docx" });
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
