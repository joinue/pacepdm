import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Where-used on a part lists the BOMs that use it now: this tenant's, not
 * deleted, and not retired. A superseded revision is the record of what was
 * built; listing it beside its successor showed every assembly once per
 * revision.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const T = "tenant-1";
const PART = "11111111-1111-4111-8111-111111111111";

const get = (partId = PART) =>
  GET(new NextRequest(`http://localhost/api/parts/${partId}`), {
    params: Promise.resolve({ partId }),
  });

const bom = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id,
  revision: "A",
  status: "RELEASED",
  tenantId: T,
  deletedAt: null,
  supersededById: null,
  ...over,
});

beforeEach(() => {
  state.user = { id: "u1", tenantId: T, role: { permissions: ["file.view"] } };
  const line = (id: string, b: Record<string, unknown>) => ({
    id,
    partId: PART,
    bomId: b.id,
    itemNumber: "1",
    name: "Screw",
    quantity: 4,
    unit: "EA",
    bom: b,
  });
  state.fake = createFakeSupabase({
    parts: [{ id: PART, tenantId: T, partNumber: "SCR-1", deletedAt: null, thumbnailKey: null }],
    bom_items: [
      line("l-current", bom("frame-b", { revision: "B" })),
      line("l-retired", bom("frame-a", { supersededById: "frame-b" })),
      line("l-deleted", bom("gone", { deletedAt: "2026-12-01T00:00:00Z" })),
      line("l-theirs", bom("theirs", { tenantId: "tenant-OTHER" })),
    ],
    part_vendors: [],
    part_files: [],
    eco_items: [],
  });
});

describe("GET /api/parts/[partId] — where-used", () => {
  it("lists only this tenant's BOMs in effect", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.whereUsed.map((w: { bomId: string }) => w.bomId)).toEqual(["frame-b"]);
  });

  it("is a 404 for a part that is not the caller's", async () => {
    state.user = { id: "u2", tenantId: "tenant-OTHER", role: { permissions: ["file.view"] } };
    expect((await get()).status).toBe(404);
  });
});

/**
 * The part sheet is where someone building the part goes for its drawing. Its
 * file rows carried a name and a role, and nothing about which version was the
 * released one. Each row now says, so the sheet can open that version.
 */
describe("GET /api/parts/[partId] — its documents", () => {
  const linked = (id: string, role: string, file: Record<string, unknown>, isPrimary = false) => ({
    id: `link-${id}`,
    partId: PART,
    fileId: id,
    role,
    isPrimary,
    file: {
      id,
      name: `${id}.pdf`,
      partNumber: null,
      fileType: "pdf",
      revision: "A",
      lifecycleState: "WIP",
      currentVersion: 1,
      releasedVersion: null,
      deletedAt: null,
      ...file,
    },
  });

  function setFiles(...rows: Record<string, unknown>[]) {
    state.fake.tables.part_files = rows;
  }

  it("says which version of a reopened drawing is the released one, with its own letter", async () => {
    // Released as version 3 under R2, reopened (the file's letter moved to Z),
    // version 4 checked in.
    setFiles(
      linked("drawing", "DRAWING", {
        revision: "Z",
        lifecycleState: "WIP",
        currentVersion: 4,
        releasedVersion: 3,
      })
    );
    state.fake.tables.file_versions = [
      { fileId: "drawing", version: 3, revision: "R2" },
      { fileId: "drawing", version: 4, revision: "Z" },
    ];

    const body = await (await get()).json();

    expect(body.files[0].file).toEqual({
      id: "drawing",
      name: "drawing.pdf",
      partNumber: null,
      revision: "Z",
      lifecycleState: "WIP",
      fileType: "pdf",
      currentVersion: 4,
      releasedVersion: 3,
      releasedRevision: "R2",
    });
  });

  it("has no released version for a file that was never released", async () => {
    setFiles(linked("sketch", "OTHER", {}));
    const body = await (await get()).json();
    expect(body.files[0].file).toMatchObject({ releasedVersion: null, releasedRevision: null });
  });

  it("orders them primary first, then by role, then by name", async () => {
    setFiles(
      linked("zeta-spec", "SPEC_SHEET", {}),
      linked("model", "MODEL_3D", {}),
      linked("b-drawing", "DRAWING", {}),
      linked("a-drawing", "DRAWING", {}),
      linked("main-datasheet", "DATASHEET", {}, true)
    );
    const body = await (await get()).json();
    expect(body.files.map((f: { fileId: string }) => f.fileId)).toEqual([
      "main-datasheet",
      "a-drawing",
      "b-drawing",
      "model",
      "zeta-spec",
    ]);
  });

  it("leaves out a file that is in the trash", async () => {
    setFiles(
      linked("kept", "DRAWING", {}),
      linked("trashed", "DRAWING", { deletedAt: "2026-12-01T00:00:00Z" })
    );
    const body = await (await get()).json();
    expect(body.files.map((f: { fileId: string }) => f.fileId)).toEqual(["kept"]);
  });
});
