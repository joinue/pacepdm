import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Pausing your own project board reminders. The rules worth a test are the
 * plan's (section 5.5): your own row only, a date from today to 60 days out on
 * the workspace's clock, a cover who is active and can edit the board and is
 * not you, and an audit row either way.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

import { GET, PUT } from "./route";
import { logAudit } from "@/lib/audit";

const TENANT = "tenant-1";
/** Monday 4 January 2027, 16:00 UTC: 09:00 in Phoenix, still the 4th there. */
const NOW = new Date("2027-01-04T16:00:00.000Z");

const anas = {
  id: "u-anas",
  tenantId: TENANT,
  fullName: "Anas",
  roleId: "role-eng",
  role: { permissions: ["project.view", "project.edit"] },
};

function put(body: unknown) {
  return PUT(
    new NextRequest("http://localhost/api/profile/reminders", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

const me = () => state.fake.rows("tenant_users").find((row) => row.id === "u-anas")!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.mocked(logAudit).mockClear();
  state.user = anas;
  state.fake = createFakeSupabase({
    project_settings: [{ tenantId: TENANT }],
    // Reporting runs on the workspace's clock.
    tenants: [{ id: TENANT, settings: { timezone: "America/Phoenix" } }],
    roles: [
      { id: "role-eng", tenantId: TENANT, permissions: ["project.view", "project.edit"] },
      { id: "role-view", tenantId: TENANT, permissions: ["project.view"] },
    ],
    tenant_users: [
      { id: "u-anas", tenantId: TENANT, fullName: "Anas", roleId: "role-eng", isActive: true },
      { id: "u-raul", tenantId: TENANT, fullName: "Raul", roleId: "role-eng", isActive: true },
      { id: "u-rio", tenantId: TENANT, fullName: "Rio", roleId: "role-view", isActive: true },
      { id: "u-gil", tenantId: TENANT, fullName: "Gil", roleId: "role-eng", isActive: false },
      { id: "u-other", tenantId: "tenant-2", fullName: "Olu", roleId: "role-eng", isActive: true },
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/profile/reminders", () => {
  it("offers as covers only active people who can edit the board, and never yourself", async () => {
    const body = await (
      await GET(new NextRequest("http://localhost/api/profile/reminders"))
    ).json();
    expect(body.covers).toEqual([{ id: "u-raul", fullName: "Raul" }]);
    expect(body).toMatchObject({ today: "2027-01-04", latest: "2027-03-05", pausedUntil: null });
  });

  it("shows a pause whose date has gone by as no pause", async () => {
    Object.assign(me(), { remindersPausedUntil: "2027-01-03", remindersCoverId: "u-raul" });
    const body = await (
      await GET(new NextRequest("http://localhost/api/profile/reminders"))
    ).json();
    expect(body).toMatchObject({ pausedUntil: null, coverId: null });
  });
});

describe("PUT /api/profile/reminders", () => {
  it("pauses your own reminders with a cover, and records it", async () => {
    const res = await put({ pausedUntil: "2027-01-15", coverId: "u-raul" });

    expect(res.status).toBe(200);
    expect(me()).toMatchObject({ remindersPausedUntil: "2027-01-15", remindersCoverId: "u-raul" });
    expect(state.fake.rows("tenant_users").find((r) => r.id === "u-raul")).not.toHaveProperty(
      "remindersPausedUntil"
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "project.reminders_pause",
        entityId: "u-anas",
        details: { pausedUntil: "2027-01-15", coverId: "u-raul" },
      })
    );
  });

  it("resumes, clearing the cover with it", async () => {
    Object.assign(me(), { remindersPausedUntil: "2027-01-15", remindersCoverId: "u-raul" });
    expect((await put({ pausedUntil: null })).status).toBe(200);
    expect(me()).toMatchObject({ remindersPausedUntil: null, remindersCoverId: null });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "project.reminders_resume" })
    );
  });

  it("refuses a date that does not exist, rather than letting the database fail on it", async () => {
    const res = await put({ pausedUntil: "2027-02-31" });
    expect(res.status).toBe(400);
    expect(me()).not.toHaveProperty("remindersPausedUntil");
  });

  it("refuses a date in the past, on the workspace's clock", async () => {
    const res = await put({ pausedUntil: "2027-01-03" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/today or a later date/);
  });

  it("accepts today and the 60th day, and refuses the 61st", async () => {
    expect((await put({ pausedUntil: "2027-01-04" })).status).toBe(200);
    expect((await put({ pausedUntil: "2027-03-05" })).status).toBe(200);
    const res = await put({ pausedUntil: "2027-03-06" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/at most 60 days/);
  });

  it("refuses a cover who cannot edit the board, is inactive, elsewhere, or you", async () => {
    for (const coverId of ["u-rio", "u-gil", "u-other", "u-anas"]) {
      expect((await put({ pausedUntil: "2027-01-15", coverId })).status).toBe(400);
    }
    expect(me()).not.toHaveProperty("remindersCoverId");
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("refuses a cover without a pause", async () => {
    expect((await put({ pausedUntil: null, coverId: "u-raul" })).status).toBe(400);
  });
});
