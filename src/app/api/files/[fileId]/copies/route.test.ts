import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * A SOLIDWORKS file's viewable copies: a drawing's PDF, a model's STEP. The
 * file itself is gated like every file read, and each copy is gated by its
 * own folder, since it is its own file.
 */

const state: { fake: FakeSupabase; user: unknown; hidden: Set<string> } = {
  fake: createFakeSupabase(),
  user: null,
  hidden: new Set(),
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => actual.openScope()),
    canViewFolder: (_scope: unknown, folderId: string) => !state.hidden.has(folderId),
    filterViewable: <T>(_scope: unknown, items: T[], folderIdOf: (item: T) => string) =>
      items.filter((i) => !state.hidden.has(folderIdOf(i))),
  };
});

import { GET } from "./route";

const DRAWING = "11111111-1111-4111-8111-111111111111";
const get = (fileId = DRAWING) =>
  GET(new NextRequest(`http://localhost/api/files/${fileId}/copies`), {
    params: Promise.resolve({ fileId }),
  });

function file(id: string, name: string, over: Record<string, unknown> = {}) {
  return {
    id,
    tenantId: "tenant-1",
    folderId: "folder-1",
    name,
    fileType: name.split(".").pop()!.toLowerCase(),
    currentVersion: 1,
    revision: "A",
    deletedAt: null,
    ...over,
  };
}
const version = (fileId: string, createdAt: string, v = 1) => ({
  id: `${fileId}-v${v}`,
  fileId,
  version: v,
  createdAt,
});

function setup(files: ReturnType<typeof file>[], versions: ReturnType<typeof version>[] = []) {
  state.fake = createFakeSupabase({
    files,
    file_versions: versions,
    part_files: [],
    folders: [
      { id: "folder-1", tenantId: "tenant-1", path: "/Drawings" },
      { id: "folder-2", tenantId: "tenant-1", path: "/Exports" },
    ],
  });
}

beforeEach(() => {
  state.user = { id: "u1", tenantId: "tenant-1", role: { permissions: ["file.view"] } };
  state.hidden = new Set();
});

describe("GET /api/files/[fileId]/copies", () => {
  it("shows a drawing's PDF from the same folder, case ignored", async () => {
    setup([file(DRAWING, "Bracket.SLDDRW"), file("pdf-1", "bracket.pdf", { revision: "B" })]);
    const body = await (await get()).json();
    expect(body).toEqual({
      showFirst: true,
      copies: [
        {
          id: "pdf-1",
          name: "bracket.pdf",
          previewType: "pdf",
          revision: "B",
          folderPath: null,
          place: "folder",
          stale: false,
        },
      ],
    });
  });

  it("offers a copy in another folder with its path, without showing it", async () => {
    setup([
      file(DRAWING, "Bracket.slddrw"),
      file("pdf-2", "Bracket.pdf", { folderId: "folder-2" }),
    ]);
    const body = await (await get()).json();
    expect(body.showFirst).toBe(false);
    expect(body.copies[0]).toMatchObject({ place: "workspace", folderPath: "/Exports" });
  });

  it("ignores files of the wrong type and names that only start the same", async () => {
    setup([
      file(DRAWING, "Bracket.slddrw"),
      file("step-1", "Bracket.step"),
      file("pdf-3", "Bracket-old.pdf"),
    ]);
    expect((await (await get()).json()).copies).toEqual([]);
  });

  it("matches a part to its STEP", async () => {
    const PART = "22222222-2222-4222-8222-222222222222";
    setup([
      file(PART, "Bracket.SLDPRT"),
      file("step-1", "Bracket.STEP"),
      file("pdf-1", "Bracket.pdf"),
    ]);
    const body = await (await get(PART)).json();
    expect(body.copies.map((c: { id: string }) => c.id)).toEqual(["step-1"]);
    expect(body.copies[0].previewType).toBe("cad");
    expect(body.showFirst).toBe(false);
  });

  it("says a copy checked in well before the drawing's latest change is out of date", async () => {
    setup(
      [file(DRAWING, "Bracket.slddrw", { currentVersion: 2 }), file("pdf-1", "Bracket.pdf")],
      [
        version(DRAWING, "2026-12-01T00:00:00.000Z", 1),
        version(DRAWING, "2026-12-10T00:00:00.000Z", 2),
        version("pdf-1", "2026-12-01T00:05:00.000Z"),
      ]
    );
    expect((await (await get()).json()).copies[0].stale).toBe(true);
  });

  it("does not call a PDF checked in just before its drawing out of date", async () => {
    setup(
      [file(DRAWING, "Bracket.slddrw"), file("pdf-1", "Bracket.pdf")],
      [version(DRAWING, "2026-12-10T00:02:00.000Z"), version("pdf-1", "2026-12-10T00:00:00.000Z")]
    );
    expect((await (await get()).json()).copies[0].stale).toBe(false);
  });

  it("leaves out a copy in a folder the caller cannot open", async () => {
    setup([
      file(DRAWING, "Bracket.slddrw"),
      file("pdf-2", "Bracket.pdf", { folderId: "folder-2" }),
    ]);
    state.hidden = new Set(["folder-2"]);
    expect((await (await get()).json()).copies).toEqual([]);
  });

  it("does not reach into another workspace", async () => {
    setup([
      file(DRAWING, "Bracket.slddrw"),
      file("pdf-x", "Bracket.pdf", { tenantId: "tenant-OTHER" }),
    ]);
    expect((await (await get()).json()).copies).toEqual([]);
  });

  it("has no copies for a file that is not SOLIDWORKS", async () => {
    setup([file(DRAWING, "Bracket.pdf"), file("pdf-1", "Bracket.pdf")]);
    expect(await (await get()).json()).toEqual({ copies: [], showFirst: false });
  });

  it("is a 404 for a file the caller cannot see", async () => {
    setup([file(DRAWING, "Bracket.slddrw")]);
    state.hidden = new Set(["folder-1"]);
    expect((await get()).status).toBe(404);
  });
});
