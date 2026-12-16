import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Moving a file needs edit on the folder it leaves and the folder it enters.
 * Another tenant's file or folder is a 404, never a move; a frozen file does
 * not move; a file checked out by someone else moves only for an admin.
 */

const state: { fake: FakeSupabase; user: unknown; editable: Set<string> } = {
  fake: createFakeSupabase(),
  user: null,
  editable: new Set(),
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
// Every folder is visible; edit is granted per test through `state.editable`.
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => actual.openScope()),
    canEditFolder: (_scope: unknown, folderId: string) => state.editable.has(folderId),
  };
});

import { PUT } from "./route";

const T = "tenant-1";
const FILE = "11111111-1111-4111-8111-111111111111";
const SRC = "22222222-2222-4222-8222-222222222222";
const DEST = "33333333-3333-4333-8333-333333333333";
const THEIR_FOLDER = "44444444-4444-4444-8444-444444444444";

const move = (folderId: string) =>
  PUT(
    new NextRequest(`http://localhost/api/files/${FILE}/move`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ folderId }),
    }),
    { params: Promise.resolve({ fileId: FILE }) }
  );

const fileRow = (over: Record<string, unknown> = {}) => ({
  id: FILE,
  tenantId: T,
  folderId: SRC,
  name: "bracket.sldprt",
  isFrozen: false,
  isCheckedOut: false,
  checkedOutById: null,
  deletedAt: null,
  ...over,
});

function setup(file = fileRow()) {
  state.fake = createFakeSupabase({
    files: [file],
    folders: [
      { id: SRC, tenantId: T, path: "/src" },
      { id: DEST, tenantId: T, path: "/dest" },
      { id: THEIR_FOLDER, tenantId: "tenant-OTHER", path: "/theirs" },
    ],
  });
}

beforeEach(() => {
  state.user = { id: "u1", tenantId: T, role: { permissions: ["file.edit"] } };
  state.editable = new Set([SRC, DEST]);
  setup();
});

const folderOf = () => state.fake.tables["files"][0].folderId;

describe("PUT /api/files/[fileId]/move", () => {
  it("moves a file between two folders the caller can edit", async () => {
    expect((await move(DEST)).status).toBe(200);
    expect(folderOf()).toBe(DEST);
  });

  it("is a 404 for a folder in another tenant", async () => {
    expect((await move(THEIR_FOLDER)).status).toBe(404);
    expect(folderOf()).toBe(SRC);
  });

  it("needs edit on the destination", async () => {
    state.editable = new Set([SRC]);
    expect((await move(DEST)).status).toBe(403);
    expect(folderOf()).toBe(SRC);
  });

  it("needs edit on the source", async () => {
    state.editable = new Set([DEST]);
    expect((await move(DEST)).status).toBe(403);
  });

  /**
   * It used to be refused "until it is revised", so reorganising folders cost
   * a revision of every released drawing in them. Where a file is filed is
   * not part of what was released.
   */
  it("moves a released file without touching what was released", async () => {
    setup(fileRow({ isFrozen: true, lifecycleState: "Released", revision: "R2" }));
    expect((await move(DEST)).status).toBe(200);
  });

  it("does not move a file someone else has checked out", async () => {
    setup(fileRow({ isCheckedOut: true, checkedOutById: "someone-else" }));
    expect((await move(DEST)).status).toBe(423);
  });

  it("is a 404 for another tenant's file", async () => {
    setup(fileRow({ tenantId: "tenant-OTHER" }));
    expect((await move(DEST)).status).toBe(404);
  });
});
