import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Editing a metadata field: its name, a dropdown's options and a number's
 * unit. A renamed option carries the files that chose it, two options can
 * swap names without merging, and another workspace's field is a 404.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const audit = vi.hoisted(() => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => audit);
vi.mock("@/lib/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/permissions")>("@/lib/permissions")),
  getApiTenantUser: () => Promise.resolve(state.user),
}));

import { PATCH } from "./route";

const T = "a0000000-0000-4000-8000-000000000001";
const T2 = "a0000000-0000-4000-8000-000000000002";
const DEPT = "b0000000-0000-4000-8000-000000000001";
const WEIGHT = "b0000000-0000-4000-8000-000000000002";
const THEIRS = "b0000000-0000-4000-8000-000000000003";
const ADMIN = "c0000000-0000-4000-8000-000000000001";

const admin = { id: ADMIN, tenantId: T, role: { permissions: ["admin.metadata"] } };

const patch = (fieldId: string, body: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/metadata-fields/${fieldId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ fieldId }) }
  );

const field = (id: string) => state.fake.rows("metadata_fields").find((f) => f.id === id);
const valuesOf = (fieldId: string) =>
  state.fake
    .rows("metadata_values")
    .filter((v) => v.fieldId === fieldId)
    .map((v) => `${v.fileId}:${v.value}`)
    .sort();

beforeEach(() => {
  vi.clearAllMocks();
  state.user = admin;
  state.fake = createFakeSupabase({
    metadata_fields: [
      {
        id: DEPT,
        tenantId: T,
        name: "Department",
        fieldType: "SELECT",
        options: ["Engineering", "Quality"],
        unit: null,
      },
      { id: WEIGHT, tenantId: T, name: "Weight", fieldType: "NUMBER", options: null, unit: null },
      {
        id: THEIRS,
        tenantId: T2,
        name: "Department",
        fieldType: "SELECT",
        options: ["Quality"],
        unit: null,
      },
    ],
    metadata_values: [
      { id: "v1", fileId: "f1", fieldId: DEPT, value: "Engineering" },
      { id: "v2", fileId: "f2", fieldId: DEPT, value: "Quality" },
      { id: "v3", fileId: "f3", fieldId: THEIRS, value: "Quality" },
    ],
  });
});

describe("PATCH /api/metadata-fields/[fieldId]", () => {
  it("is a 403 without the metadata permission", async () => {
    state.user = { ...admin, role: { permissions: ["file.edit"] } };
    expect((await patch(WEIGHT, { unit: "kg" })).status).toBe(403);
    expect(field(WEIGHT)?.unit).toBeNull();
  });

  it("is a 404 for another workspace's field, and moves none of its values", async () => {
    const res = await patch(THEIRS, { options: [{ from: "Quality", to: "QA" }] });
    expect(res.status).toBe(404);
    expect(valuesOf(THEIRS)).toEqual(["f3:Quality"]);
  });

  it("sets a number field's unit, and audits it", async () => {
    const res = await patch(WEIGHT, { unit: "kg" });
    expect(res.status).toBe(200);
    expect(field(WEIGHT)?.unit).toBe("kg");
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "metadata_field.update",
        details: expect.objectContaining({ changes: { unit: { from: null, to: "kg" } } }),
      })
    );
  });

  it("names the unit of numbers already entered without one", async () => {
    state.fake
      .rows("metadata_values")
      .push({ id: "v4", fileId: "f1", fieldId: WEIGHT, value: "2" });
    expect((await patch(WEIGHT, { unit: "kg" })).status).toBe(200);
    expect(field(WEIGHT)?.unit).toBe("kg");
  });

  it("will not change a unit once a file holds a value in it", async () => {
    field(WEIGHT)!.unit = "kg";
    state.fake
      .rows("metadata_values")
      .push({ id: "v4", fileId: "f1", fieldId: WEIGHT, value: "2" });
    const res = await patch(WEIGHT, { unit: "lb" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("1 file has a Weight in kg");
    expect(field(WEIGHT)?.unit).toBe("kg");
  });

  it("changes a unit freely while no file holds a value", async () => {
    field(WEIGHT)!.unit = "kg";
    expect((await patch(WEIGHT, { unit: "lb" })).status).toBe(200);
    expect(field(WEIGHT)?.unit).toBe("lb");
  });

  it("refuses a unit on a field that is not a number", async () => {
    expect((await patch(DEPT, { unit: "kg" })).status).toBe(400);
  });

  it("moves the files that chose a renamed option, and only this field's", async () => {
    const res = await patch(DEPT, {
      options: [
        { from: "Engineering", to: "Engineering" },
        { from: "Quality", to: "QA" },
        { from: null, to: "Sales" },
      ],
    });
    expect(res.status).toBe(200);
    expect(field(DEPT)?.options).toEqual(["Engineering", "QA", "Sales"]);
    expect(valuesOf(DEPT)).toEqual(["f1:Engineering", "f2:QA"]);
    expect(valuesOf(THEIRS)).toEqual(["f3:Quality"]);
  });

  it("swaps two options' names without merging their files", async () => {
    await patch(DEPT, {
      options: [
        { from: "Engineering", to: "Quality" },
        { from: "Quality", to: "Engineering" },
      ],
    });
    expect(valuesOf(DEPT)).toEqual(["f1:Quality", "f2:Engineering"]);
  });

  it("leaves a removed option on the files that chose it", async () => {
    await patch(DEPT, { options: [{ from: "Engineering", to: "Engineering" }] });
    expect(field(DEPT)?.options).toEqual(["Engineering"]);
    expect(valuesOf(DEPT)).toEqual(["f1:Engineering", "f2:Quality"]);
  });

  it("refuses an option listed twice, and changes nothing", async () => {
    const res = await patch(DEPT, {
      options: [
        { from: "Engineering", to: "Quality" },
        { from: "Quality", to: "Quality" },
      ],
    });
    expect(res.status).toBe(400);
    expect(valuesOf(DEPT)).toEqual(["f1:Engineering", "f2:Quality"]);
  });

  it("is a 409 when renamed to a name the workspace already uses", async () => {
    state.fake.failNext.update.metadata_fields = { code: "23505", message: "duplicate key" };
    expect((await patch(WEIGHT, { name: "Department" })).status).toBe(409);
  });
});
