import { describe, expect, it } from "vitest";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { loadYourReports, YOUR_REPORTS_LIMIT } from "./your-reports-items";
import { available } from "./your-reports";
import { eqValue, fakeScopedDb } from "./fake-scoped-db";

const NOW = new Date("2026-12-17T12:00:00Z");
const ALL_ON: SectionSwitches = { projects: true, changeLog: true, leadTimes: true, issues: true };
const ALL_OFF: SectionSwitches = {
  projects: false,
  changeLog: false,
  leadTimes: false,
  issues: false,
};

/** audit_logs answers two reads: your flags, then the answers to them. */
function auditLogs(flags: unknown[], answers: unknown[]) {
  return (calls: Array<[string, unknown[]]>) =>
    eqValue(calls, "action") === "leadtime.flag" ? { data: flags } : { data: answers };
}

describe("available (check 1)", () => {
  it("needs Issues or Lead times on, and no permission", () => {
    expect(available(ALL_ON)).toBe(true);
    expect(available({ ...ALL_OFF, issues: true })).toBe(true);
    expect(available(ALL_OFF)).toBe(false);
  });
});

describe("loadYourReports: issues you reported", () => {
  it("lists an issue with unread news, saying what the news is", async () => {
    const { db, reads } = fakeScopedDb({
      notifications: {
        data: [
          { refId: "i1", title: "Ana replied on ISS-0007", createdAt: "2026-12-16T09:00:00Z" },
          { refId: "i1", title: "ISS-0007 was picked up", createdAt: "2026-12-15T09:00:00Z" },
        ],
      },
      issues: { data: [{ id: "i1", number: 7, title: "Weld cracks" }] },
    });
    const { items } = await loadYourReports(db, "u1", { ...ALL_OFF, issues: true }, NOW);
    expect(items).toEqual([
      {
        key: "issue:i1",
        kind: "issue",
        state: "news",
        title: "ISS-0007 Weld cracks",
        detail: "Ana replied on ISS-0007",
        href: "/issues/i1",
        since: "2026-12-16T09:00:00Z",
      },
    ]);
    // Only your unread issue notices, and only issues you reported.
    const notices = reads.find((r) => r.table === "notifications")!.calls;
    expect(eqValue(notices, "userId")).toBe("u1");
    expect(eqValue(notices, "isRead")).toBe(false);
    expect(eqValue(reads.find((r) => r.table === "issues")!.calls, "reporterId")).toBe("u1");
  });

  it("reads no issues without unread news", async () => {
    const { db, tablesRead } = fakeScopedDb({ notifications: { data: [] } });
    const { items } = await loadYourReports(db, "u1", { ...ALL_OFF, issues: true }, NOW);
    expect(items).toEqual([]);
    expect(tablesRead()).not.toContain("issues");
  });
});

describe("loadYourReports: lead times you asked about", () => {
  it("lists a check still waiting on an answer", async () => {
    const { db } = fakeScopedDb({
      equipment_lead_times: {
        data: [
          {
            id: "lt1",
            model: "Saw 200",
            currentLeadTime: "4 weeks",
            flaggedAt: "2026-12-14T00:00:00Z",
          },
        ],
      },
      audit_logs: auditLogs([{ entityId: "lt1", createdAt: "2026-12-14T00:00:00Z" }], []),
    });
    const { items } = await loadYourReports(db, "u1", { ...ALL_OFF, leadTimes: true }, NOW);
    expect(items).toEqual([
      expect.objectContaining({ key: "lead-time:lt1", state: "waiting", title: "Saw 200" }),
    ]);
  });

  it("lists a check answered by someone else, with the answer", async () => {
    const { db } = fakeScopedDb({
      equipment_lead_times: (calls) =>
        calls.some(([m]) => m === "in")
          ? { data: [{ id: "lt1", model: "Saw 200", currentLeadTime: "6-8 weeks" }] }
          : { data: [] },
      audit_logs: auditLogs(
        [{ entityId: "lt1", createdAt: "2026-12-14T00:00:00Z" }],
        [
          // An edit to a note leaves the check up: it is not the answer.
          {
            entityId: "lt1",
            action: "leadtime.update",
            details: { from: "4-6 weeks", to: "4-6 weeks" },
            createdAt: "2026-12-14T10:00:00Z",
            userId: "u3",
            user: { fullName: "Noor" },
          },
          {
            entityId: "lt1",
            action: "leadtime.update",
            details: { from: "4-6 weeks", to: "6-8 weeks", answeredCheck: true },
            createdAt: "2026-12-15T10:00:00Z",
            userId: "u2",
            user: { fullName: "Raul" },
          },
        ]
      ),
    });
    const { items } = await loadYourReports(db, "u1", { ...ALL_OFF, leadTimes: true }, NOW);
    expect(items).toEqual([
      expect.objectContaining({
        state: "answered",
        title: "Saw 200",
        detail: "Answered: 6-8 weeks · Raul",
        since: "2026-12-15T10:00:00Z",
      }),
    ]);
  });

  it("does not count a change from before you asked as an answer", async () => {
    const { db } = fakeScopedDb({
      equipment_lead_times: (calls) =>
        calls.some(([m]) => m === "in")
          ? { data: [{ id: "lt1", model: "Saw 200", currentLeadTime: "6-8 weeks" }] }
          : { data: [] },
      audit_logs: auditLogs(
        [{ entityId: "lt1", createdAt: "2026-12-14T00:00:00Z" }],
        [
          {
            entityId: "lt1",
            action: "leadtime.flag_cleared",
            details: null,
            createdAt: "2026-12-13T00:00:00Z",
            userId: "u2",
            user: null,
          },
        ]
      ),
    });
    const { items } = await loadYourReports(db, "u1", { ...ALL_OFF, leadTimes: true }, NOW);
    expect(items).toEqual([]);
  });

  it("does not call a check you withdrew yourself answered", async () => {
    const { db } = fakeScopedDb({
      equipment_lead_times: (calls) =>
        calls.some(([m]) => m === "in")
          ? { data: [{ id: "lt1", model: "Saw 200", currentLeadTime: "6-8 weeks" }] }
          : { data: [] },
      audit_logs: auditLogs(
        [{ entityId: "lt1", createdAt: "2026-12-14T00:00:00Z" }],
        [
          {
            entityId: "lt1",
            action: "leadtime.flag_cleared",
            details: null,
            createdAt: "2026-12-14T10:00:00Z",
            userId: "u1",
            user: null,
          },
          {
            entityId: "lt1",
            action: "leadtime.update",
            details: { from: "6-8 weeks", to: "8-10 weeks" },
            createdAt: "2026-12-15T10:00:00Z",
            userId: "u2",
            user: null,
          },
        ]
      ),
    });
    const { items } = await loadYourReports(db, "u1", { ...ALL_OFF, leadTimes: true }, NOW);
    expect(items).toEqual([]);
  });
});

describe("loadYourReports", () => {
  it("caps the list and counts the rest", async () => {
    const notices = Array.from({ length: YOUR_REPORTS_LIMIT + 2 }, (_, i) => ({
      refId: `i${i}`,
      title: `News ${i}`,
      createdAt: `2026-12-${String(10 + i).padStart(2, "0")}T00:00:00Z`,
    }));
    const { db } = fakeScopedDb({
      notifications: { data: notices },
      issues: { data: notices.map((n, i) => ({ id: n.refId, number: i, title: `Issue ${i}` })) },
    });
    const { items, more, moreHref } = await loadYourReports(
      db,
      "u1",
      { ...ALL_OFF, issues: true },
      NOW
    );
    expect(items).toHaveLength(YOUR_REPORTS_LIMIT);
    expect(more).toBe(2);
    expect(moreHref).toBe("/issues?tab=reported");
  });

  it("reads nothing while Issues and Lead times are off", async () => {
    const { db, tablesRead } = fakeScopedDb({});
    expect(await loadYourReports(db, "u1", ALL_OFF, NOW)).toEqual({
      items: [],
      more: 0,
      moreHref: "/lead-times",
    });
    expect(tablesRead()).toEqual([]);
  });
});
