import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The settings page's preview of the reminder job. The planning itself is
 * tested with the job; what matters here is who may ask, that it previews the
 * caller's own workspace, and that "Monday 09:00" means 09:00 on the
 * workspace's clock, not the browser's or the server's.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
  calls: [] as Array<{ row: Record<string, unknown>; now: Date }>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/project-notices", () => ({
  previewForTenant: vi.fn(async (_raw: unknown, row: Record<string, unknown>, now: Date) => {
    state.calls.push({ row, now });
    return { tenantId: row.tenantId, insideWorkHours: true, wouldSend: [], skipped: [] };
  }),
}));

import { GET } from "./route";

const TENANT = "tenant-1";
const manager = {
  id: "u-raul",
  tenantId: TENANT,
  fullName: "Raul",
  roleId: "role-mgr",
  role: { permissions: ["project.view", "project.configure"] },
};
const engineer = { ...manager, role: { permissions: ["project.view", "project.edit"] } };

function preview(query = "") {
  return GET(new NextRequest(`http://localhost/api/project-settings/preview${query}`));
}

beforeEach(() => {
  state.calls.length = 0;
  state.user = manager;
  state.fake = createFakeSupabase({
    project_settings: [
      { tenantId: TENANT, timezone: "America/Phoenix", reportingEnabled: false },
      { tenantId: "tenant-2", timezone: "Europe/London", reportingEnabled: true },
    ],
    // The preview's clock is the workspace's, not reporting's old column.
    tenants: [{ id: TENANT, settings: { timezone: "America/Phoenix" } }],
  });
});

describe("GET /api/project-settings/preview", () => {
  it("is for people who can configure the board: it names who is chased", async () => {
    state.user = engineer;
    expect((await preview()).status).toBe(403);
    expect(state.calls).toHaveLength(0);
  });

  it("previews the caller's own workspace, never another", async () => {
    expect((await preview()).status).toBe(200);
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0].row.tenantId).toBe(TENANT);
  });

  it("reads the date and time on the workspace's clock", async () => {
    await preview("?date=2027-01-04&time=09:00");
    // 09:00 in Phoenix (UTC-7, no daylight saving) is 16:00 UTC.
    expect(state.calls[0].now.toISOString()).toBe("2027-01-04T16:00:00.000Z");
  });

  it("refuses a date that does not exist instead of rolling it over", async () => {
    expect((await preview("?date=2027-02-31&time=09:00")).status).toBe(400);
    expect(state.calls).toHaveLength(0);
  });

  it("asks for both a date and a time, or neither", async () => {
    expect((await preview("?date=2027-01-04")).status).toBe(400);
  });

  it("asks for the settings to be saved before there is anything to preview", async () => {
    state.fake.tables.project_settings = [];
    const res = await preview();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Save the reporting settings first/);
  });

  it("cannot place a moment while the workspace has no timezone", async () => {
    state.fake.tables.tenants[0].settings = {};
    const res = await preview("?date=2027-01-04&time=09:00");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/timezone/);
  });
});
