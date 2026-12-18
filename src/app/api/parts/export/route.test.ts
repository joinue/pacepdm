import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The parts export is the sheet people edit and re-import, so what it leaves
 * out matters: another tenant's parts, and parts in the trash. Exporting a
 * deleted part and re-importing the sheet used to bring it back.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/timezone-server", () => ({ readerToday: () => Promise.resolve("2026-12-17") }));

import { GET } from "./route";

const part = (partNumber: string, over: Record<string, unknown> = {}) => ({
  id: `id-${partNumber}`,
  tenantId: "tenant-1",
  partNumber,
  name: partNumber,
  category: "PURCHASED",
  lifecycleState: "WIP",
  deletedAt: null,
  ...over,
});

beforeEach(() => {
  state.user = { id: "u1", tenantId: "tenant-1", role: { permissions: ["file.view"] } };
  state.fake = createFakeSupabase({
    parts: [
      part("P-1"),
      part("P-2", { deletedAt: "2026-12-01T00:00:00Z" }),
      part("P-3", { tenantId: "tenant-OTHER" }),
    ],
  });
});

describe("GET /api/parts/export", () => {
  it("exports the tenant's live parts only", async () => {
    const res = await GET(new NextRequest("http://localhost/api/parts/export"), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    // Named for the reader's today, not UTC's.
    expect(res.headers.get("content-disposition")).toContain('filename="parts-2026-12-17.csv"');
    const csv = await res.text();
    expect(csv).toContain("P-1");
    expect(csv).not.toContain("P-2");
    expect(csv).not.toContain("P-3");
  });
});
