import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Vendor links on a part. The case that matters: DELETE used to remove a
 * link by (link id, part id) with no check on whose part it was, so anyone
 * with file.edit in any tenant could delete another tenant's vendor link.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

import { POST, DELETE } from "./route";

const T = "tenant-1";
const PART = "11111111-1111-4111-8111-111111111111";
const THEIR_PART = "22222222-2222-4222-8222-222222222222";

const call = (handler: typeof POST, partId: string, body: unknown, method: string) =>
  handler(
    new NextRequest(`http://localhost/api/parts/${partId}/vendors`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ partId }) }
  );

beforeEach(() => {
  state.user = { id: "u1", tenantId: T, role: { permissions: ["file.edit"] } };
  state.fake = createFakeSupabase({
    parts: [
      { id: PART, tenantId: T, deletedAt: null },
      { id: THEIR_PART, tenantId: "tenant-OTHER", deletedAt: null },
    ],
    vendors: [
      { id: "v-acme", tenantId: T, name: "Acme" },
      { id: "v-theirs", tenantId: "tenant-OTHER", name: "Theirs" },
    ],
    part_vendors: [
      { id: "link-mine", partId: PART, vendorId: "v-acme", vendorName: "Acme", isPrimary: true },
      {
        id: "link-theirs",
        partId: THEIR_PART,
        vendorId: "v-theirs",
        vendorName: "Theirs",
        isPrimary: true,
      },
    ],
  });
});

describe("DELETE /api/parts/[partId]/vendors", () => {
  it("cannot remove another tenant's vendor link, even knowing both ids", async () => {
    const res = await call(DELETE, THEIR_PART, { vendorId: "link-theirs" }, "DELETE");
    expect(res.status).toBe(404);
    expect(state.fake.tables["part_vendors"].some((l) => l.id === "link-theirs")).toBe(true);
  });

  it("removes a link on the caller's own part", async () => {
    const res = await call(DELETE, PART, { vendorId: "link-mine" }, "DELETE");
    expect(res.status).toBe(200);
    expect(state.fake.tables["part_vendors"].some((l) => l.id === "link-mine")).toBe(false);
  });

  it("is a 404 for a link that is not on this part", async () => {
    const res = await call(DELETE, PART, { vendorId: "link-theirs" }, "DELETE");
    expect(res.status).toBe(404);
  });
});

describe("POST /api/parts/[partId]/vendors", () => {
  it("keeps a price and a lead time of zero", async () => {
    const res = await call(
      POST,
      PART,
      { vendorId: "v-acme", unitCost: 0, leadTimeDays: 0 },
      "POST"
    );
    expect(res.status).toBe(200);
    const added = state.fake.tables["part_vendors"].at(-1)!;
    expect(added).toMatchObject({ unitCost: 0, leadTimeDays: 0 });
  });

  it("refuses another tenant's vendor", async () => {
    const res = await call(POST, PART, { vendorId: "v-theirs" }, "POST");
    expect(res.status).toBe(404);
  });

  it("refuses a body without a vendor", async () => {
    const res = await call(POST, PART, { unitCost: 3 }, "POST");
    expect(res.status).toBe(400);
  });

  it("refuses a viewer", async () => {
    state.user = { id: "u2", tenantId: T, role: { permissions: ["file.view"] } };
    const res = await call(POST, PART, { vendorId: "v-acme" }, "POST");
    expect(res.status).toBe(403);
  });
});
