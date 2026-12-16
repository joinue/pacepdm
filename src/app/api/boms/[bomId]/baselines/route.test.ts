import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Baselines are the frozen record of what a BOM was. The rules worth pinning
 * are who can read and write them: a BOM or baseline outside the caller's
 * tenant is a 404 (never an empty list a prober could learn from), a baseline
 * is reachable only under its own BOM, and capturing one takes file.edit.
 */

const state: { fake: FakeSupabase; user: unknown } = {
  fake: createFakeSupabase(),
  user: null,
};
const capture = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/bom-snapshot", () => ({ captureBomSnapshot: capture }));

import { GET, POST } from "./route";
import { GET as GET_ONE } from "./[baselineId]/route";
import { logAudit } from "@/lib/audit";

const T = "tenant-1";
const BOM = "11111111-1111-4111-8111-111111111111";
const THEIR_BOM = "22222222-2222-4222-8222-222222222222";
const OTHER_BOM = "33333333-3333-4333-8333-333333333333";
const SNAP = "44444444-4444-4444-8444-444444444444";
const THEIR_SNAP = "55555555-5555-4555-8555-555555555555";

const viewer = { id: "u-view", tenantId: T, role: { permissions: ["file.view"] } };
const engineer = { id: "u-eng", tenantId: T, role: { permissions: ["file.view", "file.edit"] } };

const url = (path = "") => `http://localhost/api/boms/${BOM}/baselines${path}`;
const list = (bomId = BOM) => GET(new NextRequest(url()), { params: Promise.resolve({ bomId }) });
const one = (bomId: string, baselineId: string) =>
  GET_ONE(new NextRequest(url(`/${baselineId}`)), {
    params: Promise.resolve({ bomId, baselineId }),
  });
const capturePost = (body: unknown) =>
  POST(
    new NextRequest(url(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ bomId: BOM }) }
  );

const snapshot = (id: string, bomId: string, tenantId: string, snapshotAt: string) => ({
  id,
  bomId,
  tenantId,
  bomName: "Frame",
  bomRevision: "A",
  bomStatus: "RELEASED",
  trigger: "RELEASE",
  ecoId: null,
  snapshotAt,
  createdById: null,
  note: null,
  metrics: { itemCount: 3 },
  items: [{ id: "line-1" }],
});

beforeEach(() => {
  vi.clearAllMocks();
  state.user = viewer;
  state.fake = createFakeSupabase({
    boms: [
      { id: BOM, tenantId: T, name: "Frame", deletedAt: null },
      { id: OTHER_BOM, tenantId: T, name: "Base", deletedAt: null },
      { id: THEIR_BOM, tenantId: "tenant-OTHER", name: "Theirs", deletedAt: null },
    ],
    bom_snapshots: [
      snapshot(SNAP, BOM, T, "2026-12-01T00:00:00Z"),
      snapshot("66666666-6666-4666-8666-666666666666", BOM, T, "2026-12-10T00:00:00Z"),
      snapshot(THEIR_SNAP, THEIR_BOM, "tenant-OTHER", "2026-12-05T00:00:00Z"),
    ],
    tenant_users: [],
  });
  capture.mockResolvedValue({ snapshotId: "snap-new", itemCount: 4, flatTotalCost: 12.5 });
});

describe("GET /api/boms/[bomId]/baselines", () => {
  // Newest-first and the column list are SQL the fake does not apply; what
  // this pins is which baselines come back.
  it("lists only this BOM's baselines", async () => {
    const res = await list();
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.id).sort()).toEqual([SNAP, "66666666-6666-4666-8666-666666666666"]);
  });

  it("is a 404 for another tenant's BOM, not an empty list", async () => {
    const res = await list(THEIR_BOM);
    expect(res.status).toBe(404);
  });

  it("refuses a caller without file.view", async () => {
    state.user = { ...viewer, role: { permissions: [] } };
    expect((await list()).status).toBe(403);
  });
});

describe("GET /api/boms/[bomId]/baselines/[baselineId]", () => {
  it("returns the baseline with its items", async () => {
    const res = await one(BOM, SNAP);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: SNAP, items: [{ id: "line-1" }] });
  });

  it("is a 404 under a different BOM of the same tenant", async () => {
    expect((await one(OTHER_BOM, SNAP)).status).toBe(404);
  });

  it("is a 404 for another tenant's baseline, even under its own BOM id", async () => {
    expect((await one(THEIR_BOM, THEIR_SNAP)).status).toBe(404);
  });
});

describe("POST /api/boms/[bomId]/baselines", () => {
  it("captures a manual baseline with its note, and audits it", async () => {
    state.user = engineer;
    const res = await capturePost({ note: "  pre-pilot freeze  " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ snapshotId: "snap-new", itemCount: 4, flatTotalCost: 12.5 });
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: T,
        bomId: BOM,
        trigger: "MANUAL",
        note: "pre-pilot freeze",
      })
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "bom.baseline.create", entityId: BOM })
    );
  });

  it("refuses a viewer: a baseline is a change to the record", async () => {
    const res = await capturePost({});
    expect(res.status).toBe(403);
    expect(capture).not.toHaveBeenCalled();
  });

  it("is a 404 for a BOM outside the tenant", async () => {
    state.user = engineer;
    const res = await POST(
      new NextRequest(url(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      { params: Promise.resolve({ bomId: THEIR_BOM }) }
    );
    expect(res.status).toBe(404);
    expect(capture).not.toHaveBeenCalled();
  });
});
