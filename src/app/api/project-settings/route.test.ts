import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The board's reporting settings. The rules worth a test: when the clock
 * starts (`reportingSince`), that reporting cannot be switched on without a
 * workspace timezone, that the zone is the workspace's and not the form's
 * (docs/plans/timezones.md), and that nobody who cannot see the board can be
 * put on a list that emails card names.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  sideEffect: (p: Promise<unknown>) => p,
}));

import { GET, PUT } from "./route";
import { logAudit } from "@/lib/audit";

const TENANT = "tenant-1";
const NOW = new Date("2027-01-04T16:00:00.000Z");

const manager = {
  id: "u-raul",
  tenantId: TENANT,
  fullName: "Raul",
  roleId: "role-mgr",
  role: { permissions: ["project.view", "project.edit", "project.configure"] },
};
const engineer = {
  ...manager,
  id: "u-ana",
  fullName: "Ana",
  roleId: "role-eng",
  role: { permissions: ["project.view", "project.edit"] },
};

const form = {
  reportingEnabled: false,
  timezone: "America/Phoenix",
  updateDueDow: 5,
  updateDueTime: "12:00",
  workdayStart: "08:00",
  workdayEnd: "17:00",
  leadReminderDow: 1,
  leadReminderTime: "09:00",
  chaseDow: 2,
  chaseTime: "09:00",
  digestDow: 1,
  digestTime: "09:00",
  newCardGraceDays: 2,
  missedWeeksToEscalate: 2,
  chaseUserIds: ["u-raul"],
  escalateUserIds: ["u-owner"],
  alertUserIds: ["u-raul", "u-owner"],
  digestUserIds: ["u-raul", "u-owner"],
};

const none = { params: Promise.resolve({}) };
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/project-settings", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const save = (over: Record<string, unknown> = {}) => PUT(req("PUT", { ...form, ...over }), none);
const rows = () => state.fake.rows("project_settings");
const mine = () => rows().find((row) => row.tenantId === TENANT);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  state.user = manager;
  state.fake = createFakeSupabase({
    tenant_users: [
      { id: "u-raul", tenantId: TENANT, fullName: "Raul", roleId: "role-mgr", isActive: true },
      { id: "u-owner", tenantId: TENANT, fullName: "Mo", roleId: "role-admin", isActive: true },
      { id: "u-ana", tenantId: TENANT, fullName: "Ana", roleId: "role-eng", isActive: true },
      { id: "u-sam", tenantId: TENANT, fullName: "Sam", roleId: "role-sales", isActive: true },
      { id: "u-gone", tenantId: TENANT, fullName: "Gil", roleId: "role-eng", isActive: false },
    ],
    roles: [
      { id: "role-eng", tenantId: TENANT, permissions: ["project.view", "project.edit"] },
      {
        id: "role-mgr",
        tenantId: TENANT,
        permissions: ["project.view", "project.edit", "project.configure"],
      },
      { id: "role-admin", tenantId: TENANT, permissions: ["*"] },
      { id: "role-sales", tenantId: TENANT, permissions: ["file.view"] },
    ],
    project_settings: [
      { tenantId: "tenant-OTHER", reportingEnabled: true, timezone: "Europe/Berlin" },
    ],
    tenants: [
      { id: TENANT, settings: { timezone: "America/Phoenix" } },
      { id: "tenant-OTHER", settings: {} },
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/project-settings", () => {
  it("shows the defaults, switched off, to a workspace that has never saved any", async () => {
    // Settings saved nothing yet; the zone shown is still the workspace's.
    const res = await GET(req("GET"), none);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      reportingEnabled: false,
      reportingSince: null,
      timezone: "America/Phoenix",
      updateDueDow: 5,
      updateDueTime: "12:00",
      workdayStart: "08:00",
      workdayEnd: "17:00",
      missedWeeksToEscalate: 2,
      chaseUserIds: [],
    });
  });

  it("is closed to someone who can use the board but not set it up", async () => {
    state.user = engineer;
    expect((await GET(req("GET"), none)).status).toBe(403);
  });
});

describe("PUT /api/project-settings", () => {
  it("creates the workspace's row on the first save and changes it on the next", async () => {
    expect((await save()).status).toBe(200);
    expect(mine()).toMatchObject({
      reportingEnabled: false,
      updateDueTime: "12:00",
      chaseUserIds: ["u-raul"],
    });

    const res = await save({ updateDueDow: 4, updateDueTime: "15:30" });
    expect(await res.json()).toMatchObject({ updateDueDow: 4, updateDueTime: "15:30" });
    expect(rows().filter((row) => row.tenantId === TENANT)).toHaveLength(1);
  });

  it("saves over the row when someone else created it a moment earlier", async () => {
    state.fake.beforeNext.insert.project_settings = () => {
      state.fake.tables.project_settings.push({ tenantId: TENANT, reportingEnabled: false });
    };
    state.fake.failNext.insert.project_settings = { code: "23505", message: "duplicate key" };

    const res = await save({ chaseTime: "10:30" });

    expect(res.status).toBe(200);
    expect(rows().filter((row) => row.tenantId === TENANT)).toHaveLength(1);
    expect(mine()).toMatchObject({ chaseTime: "10:30" });
  });

  it("says so when the save fails, instead of reporting success", async () => {
    state.fake.failNext.insert.project_settings = { code: "XX000", message: "disk full" };

    const res = await save();

    expect(res.status).toBe(500);
    const body = await res.json();
    // Says it failed, with a reference to the log line, not the database's text.
    expect(body.error).toMatch(/^Something went wrong on our side/);
    expect(body.error).toContain(body.ref);
    expect(body.error).not.toContain("disk full");
  });

  it("leaves another workspace's settings alone", async () => {
    await save({ reportingEnabled: true });
    expect(rows().find((row) => row.tenantId === "tenant-OTHER")).toMatchObject({
      reportingEnabled: true,
      timezone: "Europe/Berlin",
    });
  });

  describe("switching reporting on", () => {
    it("starts the clock at that moment", async () => {
      const res = await save({ reportingEnabled: true });
      expect(await res.json()).toMatchObject({
        reportingEnabled: true,
        reportingSince: NOW.toISOString(),
      });
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: "projectsettings.reporting_on" })
      );
    });

    it("does not restart the clock when settings are saved again while it is on", async () => {
      await save({ reportingEnabled: true });
      vi.setSystemTime(new Date("2027-02-01T16:00:00.000Z"));

      const res = await save({ reportingEnabled: true, chaseTime: "10:00" });
      expect((await res.json()).reportingSince).toBe(NOW.toISOString());
      expect(logAudit).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: "projectsettings.edit" })
      );
    });

    it("restarts it when reporting is switched off and on again", async () => {
      await save({ reportingEnabled: true });
      await save({ reportingEnabled: false });
      expect(logAudit).toHaveBeenLastCalledWith(
        expect.objectContaining({ action: "projectsettings.reporting_off" })
      );
      const later = new Date("2027-03-01T16:00:00.000Z");
      vi.setSystemTime(later);

      const res = await save({ reportingEnabled: true });
      expect((await res.json()).reportingSince).toBe(later.toISOString());
    });

    it("is refused while the workspace has no timezone, and nothing is saved", async () => {
      state.fake.tables.tenants[0].settings = {};
      const res = await save({ reportingEnabled: true, timezone: "" });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/timezone/i);
      expect(mine()).toBeUndefined();
    });
  });

  it("does not save a zone from the form: the zone is the workspace's", async () => {
    const res = await save({ timezone: "Europe/Berlin" });
    expect(res.status).toBe(200);
    expect((await res.json()).timezone).toBe("America/Phoenix");
    expect(mine()?.timezone).toBeUndefined();
  });

  it("keeps using reporting's own zone until the workspace has one", async () => {
    // Before the copy migration: the workspace has no zone, reporting did.
    state.fake.tables.tenants[0].settings = {};
    state.fake.tables.project_settings.push({
      tenantId: TENANT,
      reportingEnabled: false,
      timezone: "Pacific/Honolulu",
    });
    const res = await save({ reportingEnabled: true });
    expect(res.status).toBe(200);
    expect((await res.json()).timezone).toBe("Pacific/Honolulu");
  });

  it("refuses working hours that end before they start", async () => {
    expect((await save({ workdayStart: "17:00", workdayEnd: "08:00" })).status).toBe(400);
  });

  it("refuses a time that is not one", async () => {
    expect((await save({ updateDueTime: "noon" })).status).toBe(400);
    expect((await save({ updateDueTime: "25:00" })).status).toBe(400);
  });

  it.each([
    ["someone who cannot see the board", "u-sam"],
    ["someone who has been deactivated", "u-gone"],
    ["someone who is not in this workspace", "u-nobody"],
  ])("refuses to put %s on a list that emails card names", async (_who, id) => {
    const res = await save({ digestUserIds: ["u-raul", id] });
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.error).toMatch(/weekly digest list/);
    expect(mine()).toBeUndefined();
  });

  it("stores each person once however often they were sent", async () => {
    await save({ alertUserIds: ["u-raul", "u-raul", "u-owner"] });
    expect(mine()!.alertUserIds).toEqual(["u-raul", "u-owner"]);
  });

  it("needs the permission to set the board up", async () => {
    state.user = engineer;
    expect((await save()).status).toBe(403);
    expect(mine()).toBeUndefined();
  });
});
