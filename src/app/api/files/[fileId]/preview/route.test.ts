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
const get = (query = "") =>
  GET(new NextRequest(`http://localhost/api/files/${FILE}/preview${query}`), {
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

/**
 * A drawing released as version 3 and reopened, with version 4 checked in.
 * The panel and the part sheet open the released one by asking for it; with
 * no version the route still shows the newest check-in, as it always has.
 */
describe("GET /api/files/[fileId]/preview?version=", () => {
  function setupDrawing(over: Record<string, unknown> = {}) {
    setup({ name: "bracket-drawing.pdf", fileType: "pdf", currentVersion: 4, ...over });
    state.fake.tables.file_versions = [
      { fileId: FILE, version: 3, storageKey: "t/f/v3-bracket-drawing.pdf" },
      { fileId: FILE, version: 4, storageKey: "t/f/v4-bracket-drawing.pdf" },
    ];
  }

  it("previews the current version when none is named", async () => {
    setupDrawing();
    expect(await (await get()).json()).toMatchObject({
      canPreview: true,
      previewType: "pdf",
      url: "https://storage.test/signed/t/f/v4-bracket-drawing.pdf",
    });
  });

  it("previews the version it is asked for", async () => {
    setupDrawing();
    expect(await (await get("?version=3")).json()).toMatchObject({
      canPreview: true,
      url: "https://storage.test/signed/t/f/v3-bracket-drawing.pdf",
    });
  });

  it("cannot preview a version the file does not have", async () => {
    setupDrawing();
    expect(await (await get("?version=9")).json()).toEqual({ canPreview: false, fileType: "pdf" });
  });

  it("refuses a version that is not a number", async () => {
    setupDrawing();
    expect((await get("?version=latest")).status).toBe(400);
  });

  /**
   * The SolidWorks thumbnail is extracted from the current version. Beside the
   * released version it would put the unreleased geometry on screen.
   */
  it("does not show a SolidWorks thumbnail beside any version but the current one", async () => {
    setupDrawing({ name: "bracket.sldprt", fileType: "sldprt", thumbnailKey: "t/thumbs/v4.png" });

    expect(await (await get("?version=3")).json()).toEqual({
      canPreview: false,
      fileType: "sldprt",
      reason: "thumbnail-is-current-version",
    });
    expect(await (await get()).json()).toMatchObject({
      canPreview: true,
      previewType: "image",
      url: "https://storage.test/signed/t/thumbs/v4.png",
    });
  });

  /** On a phone a model's saved picture stands in for it until it is opened. */
  it("hands a STEP model's saved picture along with it, for its current version only", async () => {
    setupDrawing({ name: "bracket.step", fileType: "step", thumbnailKey: "t/thumbs/step.png" });

    expect(await (await get()).json()).toMatchObject({
      previewType: "cad",
      posterUrl: "https://storage.test/signed/t/thumbs/step.png",
    });
    expect(await (await get("?version=3")).json()).toMatchObject({
      previewType: "cad",
      posterUrl: null,
    });
  });
});
