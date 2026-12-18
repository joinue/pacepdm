import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import type { FolderAccessScope } from "@/lib/folder-access";

/**
 * Searching files by their custom properties. Every condition must hold, a
 * number range compares numbers, the page's term still narrows, a hidden
 * folder's files stay hidden, another workspace's field is refused, and each
 * result says what it matched on, a vendor by name.
 */

const state: { fake: FakeSupabase; user: unknown; scope: FolderAccessScope | null } = {
  fake: createFakeSupabase(),
  user: null,
  scope: null,
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/permissions")>("@/lib/permissions")),
  getApiTenantUser: () => Promise.resolve(state.user),
}));
vi.mock("@/lib/folder-access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/folder-access")>("@/lib/folder-access");
  return {
    ...actual,
    getFolderAccessScope: vi.fn(async () => state.scope ?? actual.openScope()),
  };
});

import { GET } from "./route";

const T = "a0000000-0000-4000-8000-000000000001";
const T2 = "a0000000-0000-4000-8000-000000000002";
const MATERIAL = "m1";
const WEIGHT = "w1";
const VENDOR = "v1";
const THEIRS = "x1";

const engineer = {
  id: "u1",
  tenantId: T,
  fullName: "Dana",
  role: { permissions: ["file.view", "project.view"] },
};

const search = async (props: unknown[], extra = "") => {
  const res = await GET(
    new NextRequest(
      `http://localhost/api/search?props=${encodeURIComponent(JSON.stringify(props))}${extra}`
    )
  );
  return { status: res.status, body: await res.json() };
};

const file = (id: string, name: string, folderId = "fo1", updatedAt = "2026-12-01") => ({
  id,
  tenantId: T,
  folderId,
  name,
  partNumber: null,
  description: null,
  category: "PART",
  revision: "A",
  currentVersion: 1,
  lifecycleState: "WIP",
  releasedVersion: null,
  isCheckedOut: false,
  deletedAt: null,
  updatedAt,
});

beforeEach(() => {
  state.user = engineer;
  state.scope = null;
  state.fake = createFakeSupabase({
    metadata_fields: [
      { id: MATERIAL, tenantId: T, name: "Material", fieldType: "TEXT", unit: null },
      { id: WEIGHT, tenantId: T, name: "Weight", fieldType: "NUMBER", unit: "lb" },
      { id: VENDOR, tenantId: T, name: "Vendor", fieldType: "VENDOR", unit: null },
      { id: THEIRS, tenantId: T2, name: "Secret", fieldType: "TEXT", unit: null },
    ],
    metadata_values: [
      { id: "1", fileId: "plate", fieldId: MATERIAL, value: "Al 6061-T6" },
      { id: "2", fileId: "plate", fieldId: WEIGHT, value: "10" },
      { id: "3", fileId: "plate", fieldId: VENDOR, value: "acme" },
      { id: "4", fileId: "bracket", fieldId: MATERIAL, value: "6061" },
      { id: "5", fileId: "bracket", fieldId: WEIGHT, value: "9" },
      { id: "6", fileId: "shaft", fieldId: MATERIAL, value: "4140 steel" },
      { id: "7", fileId: "shaft", fieldId: WEIGHT, value: "12" },
      { id: "8", fileId: "hidden", fieldId: MATERIAL, value: "6061" },
    ],
    files: [
      file("plate", "Base plate", "fo1", "2026-12-03"),
      file("bracket", "Motor bracket", "fo1", "2026-12-02"),
      file("shaft", "Drive shaft"),
      file("hidden", "Secret plate", "locked"),
    ],
    vendors: [{ id: "acme", tenantId: T, name: "Acme Machining" }],
  });
});

describe("GET /api/search with property filters", () => {
  it("finds files meeting every condition, comparing weight as a number", async () => {
    const { status, body } = await search([
      { fieldId: MATERIAL, op: "contains", value: "6061" },
      { fieldId: WEIGHT, op: "range", min: "9.5" },
    ]);
    expect(status).toBe(200);
    // 10 ≥ 9.5 though "10" < "9.5" as text; the bracket (9) is out.
    expect(body.files.map((f: { id: string }) => f.id)).toEqual(["plate"]);
    expect(body.filesTotal).toBe(1);
  });

  it("lists matches newest first, and searches files only", async () => {
    const { body } = await search([{ fieldId: MATERIAL, op: "contains", value: "6061" }]);
    expect(body.files.map((f: { id: string }) => f.id)).toEqual(["plate", "bracket", "hidden"]);
    expect(body.ecos).toBeUndefined();
  });

  it("says what each file matched on: a vendor by name, a number with its unit", async () => {
    const { body } = await search([
      { fieldId: VENDOR, op: "is", values: ["acme"] },
      { fieldId: WEIGHT, op: "set" },
    ]);
    expect(body.files[0].matchedProperties).toEqual([
      { fieldId: VENDOR, name: "Vendor", value: "Acme Machining" },
      { fieldId: WEIGHT, name: "Weight", value: "10 lb" },
    ]);
  });

  it("lets the search term narrow the matches", async () => {
    const { body } = await search(
      [{ fieldId: MATERIAL, op: "contains", value: "6061" }],
      "&q=bracket"
    );
    expect(body.files.map((f: { id: string }) => f.id)).toEqual(["bracket"]);
  });

  it("leaves out a file in a folder the caller cannot see, and from the count", async () => {
    state.scope = {
      bypass: false,
      restrictedAny: true,
      allowed: new Set(["fo1"]),
      editable: new Set(),
      admin: new Set(),
      denied: new Set(["locked"]),
      restricted: new Set(["locked"]),
    };
    const { body } = await search([{ fieldId: MATERIAL, op: "contains", value: "6061" }]);
    expect(body.files.map((f: { id: string }) => f.id)).toEqual(["plate", "bracket"]);
    expect(body.filesTotal).toBe(2);
  });

  it("refuses another workspace's field before reading any value", async () => {
    const { status } = await search([{ fieldId: THEIRS, op: "set" }]);
    expect(status).toBe(400);
  });

  it("refuses filters it cannot read", async () => {
    const res = await GET(new NextRequest("http://localhost/api/search?props=%7Bnope"));
    expect(res.status).toBe(400);
  });
});
