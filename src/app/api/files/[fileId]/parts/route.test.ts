import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Part links made from the file's side. The same link as
 * /api/parts/[partId]/files and held to the same rules, which it was not:
 * the folder ACL was never checked, and neither was the ECO lock that the
 * part side enforces (implementing an ECO releases every file linked to a
 * part it carries, so a link changed after submission ships unreviewed).
 */

const state: { fake: FakeSupabase; user: unknown; visible: boolean; editable: boolean } = {
  fake: createFakeSupabase(),
  user: null,
  visible: true,
  editable: true,
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => actual.openScope()),
    canViewFolder: () => state.visible,
    canEditFolder: () => state.editable,
  };
});

import { GET, POST, DELETE } from "./route";

const T = "tenant-1";
const FILE = "11111111-1111-4111-8111-111111111111";
const PART = "part-1";

const params = Promise.resolve({ fileId: FILE });
const url = `http://localhost/api/files/${FILE}/parts`;
const write = (handler: typeof POST, body: unknown, method: string) =>
  handler(
    new NextRequest(url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params }
  );

function setup({ ecoStatus = null as string | null } = {}) {
  state.fake = createFakeSupabase({
    files: [
      {
        id: FILE,
        tenantId: T,
        folderId: "folder-1",
        name: "bracket.sldprt",
        isCheckedOut: false,
        checkedOutById: null,
        deletedAt: null,
      },
    ],
    parts: [{ id: PART, tenantId: T, partNumber: "BRK-1", name: "Bracket", deletedAt: null }],
    part_files: [{ id: "pf-1", partId: PART, fileId: FILE, role: "DRAWING", isPrimary: false }],
    eco_items: ecoStatus ? [{ id: "ei-1", ecoId: "eco-1", partId: PART }] : [],
    ecos: ecoStatus
      ? [{ id: "eco-1", tenantId: T, ecoNumber: "ECO-0009", status: ecoStatus, deletedAt: null }]
      : [],
  });
}

beforeEach(() => {
  state.user = { id: "u1", tenantId: T, role: { permissions: ["file.edit"] } };
  state.visible = true;
  state.editable = true;
  setup();
});

describe("GET /api/files/[fileId]/parts", () => {
  it("lists the file's part links", async () => {
    const res = await GET(new NextRequest(url), { params });
    expect(res.status).toBe(200);
    expect(await res.json()).toHaveLength(1);
  });

  it("is a 404 for a file in a folder the caller cannot see", async () => {
    state.visible = false;
    expect((await GET(new NextRequest(url), { params })).status).toBe(404);
  });
});

describe("POST and DELETE /api/files/[fileId]/parts", () => {
  it("refuses changing links in a folder the caller can only view", async () => {
    state.editable = false;
    expect((await write(POST, { partId: PART }, "POST")).status).toBe(403);
    expect((await write(DELETE, { partId: PART }, "DELETE")).status).toBe(403);
    expect(state.fake.tables["part_files"]).toHaveLength(1);
  });

  it.each(["SUBMITTED", "IN_REVIEW", "APPROVED"])(
    "refuses unlinking a part an ECO that is %s carries, naming the ECO",
    async (ecoStatus) => {
      setup({ ecoStatus });
      const res = await write(DELETE, { partId: PART }, "DELETE");
      expect(res.status).toBe(409);
      expect((await res.json()).error).toContain("ECO-0009");
      expect(state.fake.tables["part_files"]).toHaveLength(1);
    }
  );

  it("refuses a new link to a part an in-flight ECO carries", async () => {
    setup({ ecoStatus: "APPROVED" });
    state.fake.tables["part_files"] = [];
    expect((await write(POST, { partId: PART }, "POST")).status).toBe(409);
    expect(state.fake.tables["part_files"]).toHaveLength(0);
  });

  it("unlinks when nothing locks the part", async () => {
    expect((await write(DELETE, { partId: PART }, "DELETE")).status).toBe(200);
    expect(state.fake.tables["part_files"]).toHaveLength(0);
  });

  it("is a 404 for another tenant's part", async () => {
    state.fake.tables["part_files"] = [];
    state.fake.tables["parts"][0].tenantId = "tenant-OTHER";
    expect((await write(POST, { partId: PART }, "POST")).status).toBe(404);
  });
});
