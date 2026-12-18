import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The project board's reminder job, end to end against an in-memory database.
 *
 * The rules for *when* each notice is due are tested without a database in
 * lib/project-reminders.test.ts. What is tested here is everything around
 * them: who is told what, in which words; that each notice goes out once,
 * even to two runs at the same moment; that a workspace which has not
 * switched reporting on hears nothing; and that a dry run shows all of it and
 * sends none of it.
 *
 * The calendar, in Phoenix (UTC-7 all year), with updates due Friday 12:00:
 *
 *   Fri  8 Jan 2027   a deadline
 *   Mon 11 Jan 09:00  leads are reminded; the weekly digest goes out
 *   Tue 12 Jan 09:00  the chase digest
 *   Fri 15 Jan 12:00  a second miss in a row is escalated
 */

const state = vi.hoisted(() => ({ fake: null as unknown as FakeSupabase }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  sideEffect: (p: Promise<unknown>) => p,
}));

import { GET } from "./route";
import { notify } from "@/lib/notifications";

const SECRET = "s3cret";
const TENANT = "tenant-1";
const CONCEPT = "stage-concept";
const DESIGN = "stage-design";
const LAUNCHED = "stage-launched";
const A = "card-a";
const B = "card-b";
const C = "card-c";

const MONDAY = "2027-01-11T09:05:00-07:00";
const TUESDAY = "2027-01-12T09:05:00-07:00";
const SECOND_FRIDAY = "2027-01-15T12:05:00-07:00";

function call(query = "", secret: string | null = SECRET) {
  return GET(
    new NextRequest(`http://localhost/api/cron/project-reminders${query}`, {
      headers: secret ? { authorization: `Bearer ${secret}` } : {},
    })
  );
}

/** Run the job for real at a moment on the Phoenix wall clock. */
async function runAt(when: string) {
  vi.setSystemTime(new Date(when));
  const res = await call();
  return { res, body: await res.json() };
}

type Sent = Parameters<typeof notify>[0];
const sent = (): Sent[] => vi.mocked(notify).mock.calls.map(([args]) => args);
const sentTo = (userId: string) => sent().filter((n) => n.userIds[0] === userId);
const titled = (start: string) => sent().filter((n) => n.title.startsWith(start));
const section = (notice: Sent | undefined, heading: string) =>
  notice?.emailSections?.find((s) => s.heading === heading)?.lines;
const claims = () => state.fake.rows("project_notices_sent");
const settings = () => state.fake.rows("project_settings")[0];
const project = (id: string) => state.fake.rows("projects").find((p) => p.id === id)!;

const card = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: TENANT,
  name,
  productLineId: "line-1",
  stageId: DESIGN,
  leadId: "u-ana",
  health: "ON_TRACK",
  targetDate: "2027-03-15",
  baselineTargetDate: "2027-03-15",
  firstDueFor: "2027-01-08",
  lastUpdateAt: null,
  createdAt: "2027-01-04T16:00:00.000Z",
  archivedAt: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRON_SECRET", SECRET);
  state.fake = createFakeSupabase({
    project_settings: [
      {
        tenantId: TENANT,
        reportingEnabled: true,
        timezone: "America/Phoenix",
        updateDueDow: 5,
        updateDueTime: "12:00:00",
        workdayStart: "08:00:00",
        workdayEnd: "17:00:00",
        leadReminderDow: 1,
        leadReminderTime: "09:00:00",
        chaseDow: 2,
        chaseTime: "09:00:00",
        digestDow: 1,
        digestTime: "09:00:00",
        newCardGraceDays: 2,
        missedWeeksToEscalate: 2,
        chaseUserIds: ["u-raul"],
        escalateUserIds: ["u-owner"],
        alertUserIds: ["u-raul", "u-owner"],
        digestUserIds: ["u-raul", "u-owner", "u-don"],
        reportingSince: null,
      },
    ],
    // The schedule runs on the workspace's clock, not reporting's old column.
    tenants: [
      { id: TENANT, settings: { timezone: "America/Phoenix" } },
      { id: "tenant-OTHER", settings: { timezone: "America/Phoenix" } },
    ],
    tenant_users: [
      { id: "u-ana", tenantId: TENANT, fullName: "Ana", roleId: "role-eng", isActive: true },
      { id: "u-ben", tenantId: TENANT, fullName: "Ben", roleId: "role-eng", isActive: true },
      { id: "u-raul", tenantId: TENANT, fullName: "Raul", roleId: "role-mgr", isActive: true },
      { id: "u-owner", tenantId: TENANT, fullName: "Mo", roleId: "role-admin", isActive: true },
      { id: "u-don", tenantId: TENANT, fullName: "Don", roleId: "role-reader", isActive: true },
      { id: "u-sam", tenantId: TENANT, fullName: "Sam", roleId: "role-sales", isActive: true },
      { id: "u-else", tenantId: "tenant-OTHER", fullName: "Eve", roleId: "role-x", isActive: true },
    ],
    roles: [
      { id: "role-eng", tenantId: TENANT, permissions: ["project.view", "project.edit"] },
      { id: "role-mgr", tenantId: TENANT, permissions: ["project.view", "project.edit"] },
      { id: "role-admin", tenantId: TENANT, permissions: ["*"] },
      { id: "role-reader", tenantId: TENANT, permissions: ["project.view"] },
      { id: "role-sales", tenantId: TENANT, permissions: ["file.view"] },
      { id: "role-x", tenantId: "tenant-OTHER", permissions: ["*"] },
    ],
    project_stages: [
      { id: CONCEPT, tenantId: TENANT, name: "Concept", sortOrder: 0, isDone: false },
      { id: DESIGN, tenantId: TENANT, name: "Design", sortOrder: 1, isDone: false },
      { id: LAUNCHED, tenantId: TENANT, name: "Launched", sortOrder: 2, isDone: true },
    ],
    projects: [
      // Nothing posted since it was created.
      card(A, "MEGA cutting arm"),
      // Reported on time for the 8th.
      card(B, "T400 arm", { health: "AT_RISK", targetDate: "2027-04-01" }),
      card(C, "TP75 die", { leadId: "u-ben", health: "BLOCKED" }),
      // Finished and shelved cards owe nothing.
      card("card-done", "PENTA guard", { stageId: LAUNCHED }),
      card("card-shelved", "Old idea", { archivedAt: "2027-01-05T00:00:00.000Z" }),
      // Another workspace, with no reporting settings at all.
      card("card-x", "Someone else's project", { tenantId: "tenant-OTHER", leadId: "u-else" }),
    ],
    project_updates: [
      {
        id: "upd-1",
        tenantId: TENANT,
        projectId: B,
        authorId: "u-ana",
        dueFor: "2027-01-08",
        health: "AT_RISK",
        changed: "Casting ordered",
        next: "Machine the arm",
        blockedOrDecision: "Need a decision on the second mould",
        noChange: false,
        createdAt: "2027-01-07T18:00:00.000Z",
      },
    ],
    project_changes: [
      {
        id: "chg-1",
        tenantId: TENANT,
        projectId: B,
        kind: "TARGET_DATE",
        fromValue: "2027-03-01",
        toValue: "2027-04-01",
        reason: "Supplier slipped the casting",
        approvedById: null,
        changedById: "u-ana",
        createdAt: "2027-01-07T18:05:00.000Z",
      },
      {
        id: "chg-2",
        tenantId: TENANT,
        projectId: C,
        kind: "STAGE",
        fromValue: CONCEPT,
        toValue: DESIGN,
        reason: null,
        approvedById: "u-raul",
        changedById: "u-ben",
        createdAt: "2027-01-06T17:00:00.000Z",
      },
      {
        // Before the week the first digest covers.
        id: "chg-old",
        tenantId: TENANT,
        projectId: A,
        kind: "TARGET_DATE",
        fromValue: "2027-02-01",
        toValue: "2027-03-15",
        reason: "Older than a week",
        approvedById: null,
        changedById: "u-ana",
        createdAt: "2026-12-20T18:00:00.000Z",
      },
    ],
    project_notices_sent: [],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("who may call it", () => {
  it("refuses a call without the cron secret, or with the wrong one", async () => {
    vi.setSystemTime(new Date(MONDAY));

    expect((await call("", null)).status).toBe(401);
    expect((await call("", "guess")).status).toBe(401);
    expect(notify).not.toHaveBeenCalled();
    expect(claims()).toHaveLength(0);
  });

  it("refuses everyone when no secret is configured, rather than letting everyone in", async () => {
    vi.stubEnv("CRON_SECRET", "");
    vi.setSystemTime(new Date(MONDAY));
    expect((await call("", "")).status).toBe(401);
    expect((await call()).status).toBe(401);
  });
});

describe("Monday morning", () => {
  it("reminds each lead once, about the cards of theirs with no update", async () => {
    const { res, body } = await runAt(MONDAY);

    expect(res.status).toBe(200);
    expect(body.tenants).toEqual([
      expect.objectContaining({
        tenantId: TENANT,
        insideWorkHours: true,
        deadline: "2027-01-08",
        sent: 5,
        alreadySent: 0,
      }),
    ]);

    // Ana leads two cards and reported on one of them.
    expect(titled("Weekly update")).toHaveLength(2);
    expect(sentTo("u-ana")).toEqual([
      expect.objectContaining({
        tenantId: TENANT,
        type: "project",
        title: "Weekly update missing: MEGA cutting arm",
        message:
          "The weekly update for MEGA cutting arm was due Fri 8 Jan and has not been posted. " +
          '"No change" counts as an update.',
        link: `/projects?project=${A}`,
        refId: A,
      }),
    ]);
    expect(sentTo("u-ben")[0].title).toBe("Weekly update missing: TP75 die");
  });

  it("puts all of a lead's missing cards in one message", async () => {
    state.fake.tables.project_updates = [];
    await runAt(MONDAY);

    const [reminder] = sentTo("u-ana");
    expect(sentTo("u-ana")).toHaveLength(1);
    expect(reminder.title).toBe("Weekly updates missing on 2 projects");
    expect(reminder.message).toContain("due Fri 8 Jan");
    expect(reminder.link).toBe("/projects");
    expect(section(reminder, "Updates missing")).toEqual(["MEGA cutting arm", "T400 arm"]);
  });

  it("sends the weekly digest to its list, with what the week's updates said", async () => {
    await runAt(MONDAY);

    const digests = titled("Weekly project digest");
    expect(digests.map((n) => n.userIds)).toEqual([["u-raul"], ["u-owner"], ["u-don"]]);

    const digest = digests[0];
    expect(digest.message).toBe(
      "3 active projects: 1 updated this week, 1 blocked, 1 at risk, 1 target date moved."
    );
    expect(digest.link).toBe("/projects");
    expect(digest.emailSections?.map((s) => s.heading)).toEqual([
      "Blocking it, or a decision is needed",
      "Blocked",
      "At risk",
      "Target dates moved",
      "Stage moves",
      "Updates this week",
    ]);
    expect(section(digest, "Blocking it, or a decision is needed")).toEqual([
      "T400 arm (Ana): Need a decision on the second mould",
    ]);
    expect(section(digest, "Blocked")).toEqual(["TP75 die — Ben, Design, target 15 Mar 2027"]);
    expect(section(digest, "At risk")).toEqual(["T400 arm — Ana, Design, target 1 Apr 2027"]);
    expect(section(digest, "Target dates moved")).toEqual([
      "T400 arm: 1 Mar 2027 → 1 Apr 2027. Supplier slipped the casting (Ana)",
    ]);
    expect(section(digest, "Stage moves")).toEqual([
      "TP75 die: Concept → Design, approved by Raul (moved by Ben)",
    ]);
    expect(section(digest, "Updates this week")).toEqual([
      "T400 arm (Ana): Casting ordered Next: Machine the arm",
    ]);
  });

  it("does not tell the digest list about a single missed week", async () => {
    await runAt(MONDAY);
    const digest = titled("Weekly project digest")[0];

    expect(digest.message).not.toMatch(/no update/);
    expect(digest.emailSections?.map((s) => s.heading)).not.toContain(
      "No update for 2 weeks or more"
    );
    // And nobody but the leads has heard about it yet.
    expect(titled("Weekly update").map((n) => n.userIds[0])).toEqual(["u-ana", "u-ben"]);
  });

  it("sends a lead's reminder to their cover while their own are paused", async () => {
    Object.assign(state.fake.rows("tenant_users")[0], {
      remindersPausedUntil: "2027-01-20",
      remindersCoverId: "u-ben",
    });
    await runAt(MONDAY);

    expect(sentTo("u-ana")).toEqual([]);
    const [reminder] = sentTo("u-ben");
    expect(reminder.title).toBe("Weekly updates missing on 2 projects");
    expect(section(reminder, "Updates missing")).toEqual([
      "MEGA cutting arm (covering for Ana)",
      "TP75 die",
    ]);
  });
});

describe("whose clock", () => {
  it("runs on the workspace's own zone once it has one, not reporting's old one", async () => {
    // Monday 09:05 in Phoenix is 01:05 on Tuesday in Tokyo: outside its hours.
    state.fake.tables.tenants = [{ id: TENANT, settings: { timezone: "Asia/Tokyo" } }];
    const { body } = await runAt(MONDAY);
    expect(body.tenants[0]).toMatchObject({ insideWorkHours: false, sent: 0 });
    expect(sent()).toHaveLength(0);
  });
});

describe("each notice goes out once", () => {
  it("records a claim per notice, in the workspace it belongs to", async () => {
    await runAt(MONDAY);

    expect(claims()).toHaveLength(5);
    expect(claims()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tenantId: TENANT,
          kind: "REMINDER",
          forDate: "2027-01-08",
          recipientId: "u-ana",
        }),
        expect.objectContaining({
          tenantId: TENANT,
          kind: "DIGEST",
          forDate: "2027-01-11",
          recipientId: "u-don",
        }),
      ])
    );
  });

  it("sends nothing the second time it runs that hour, or the next", async () => {
    await runAt(MONDAY);
    vi.mocked(notify).mockClear();

    const again = await runAt(MONDAY);
    const later = await runAt("2027-01-11T10:05:00-07:00");

    expect(again.body.tenants[0]).toMatchObject({ sent: 0, alreadySent: 5 });
    expect(later.body.tenants[0]).toMatchObject({ sent: 0, alreadySent: 5 });
    expect(notify).not.toHaveBeenCalled();
    expect(claims()).toHaveLength(5);
  });

  it("lets only one of two runs at the same moment send a notice", async () => {
    // Another run claims Ana's reminder between this run reading what has
    // been sent and making its own claim.
    state.fake.beforeNext.insert.project_notices_sent = () => {
      claims().push({
        tenantId: TENANT,
        kind: "REMINDER",
        forDate: "2027-01-08",
        recipientId: "u-ana",
      });
    };
    const { body } = await runAt(MONDAY);

    expect(body.tenants[0]).toMatchObject({ sent: 4, alreadySent: 1 });
    expect(sentTo("u-ana")).toEqual([]);
    expect(body.tenants[0].errors).toBeUndefined();
  });

  it("reports a claim that fails for another reason, sends nothing for it, and carries on", async () => {
    state.fake.failNext.insert.project_notices_sent = { code: "XX000", message: "disk full" };
    const { res, body } = await runAt(MONDAY);

    expect(res.status).toBe(200);
    expect(body.tenants[0].sent).toBe(4);
    expect(body.tenants[0].errors).toEqual([expect.stringContaining("disk full")]);
    expect(sentTo("u-ana")).toEqual([]);
  });

  it("does not retry a send that fails after its claim", async () => {
    vi.mocked(notify).mockRejectedValueOnce(new Error("mail is down"));
    const first = await runAt(MONDAY);
    vi.mocked(notify).mockClear();
    const second = await runAt(MONDAY);

    expect(first.body.tenants[0]).toMatchObject({ sent: 4 });
    expect(first.body.tenants[0].errors).toEqual([expect.stringContaining("mail is down")]);
    expect(second.body.tenants[0]).toMatchObject({ sent: 0, alreadySent: 5 });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("Tuesday morning: the chase digest", () => {
  it("tells whoever chases what is still missing, and whose it is", async () => {
    await runAt(MONDAY);
    vi.mocked(notify).mockClear();
    const { body } = await runAt(TUESDAY);

    expect(body.tenants[0]).toMatchObject({ sent: 1, alreadySent: 5 });
    expect(sent()).toEqual([
      expect.objectContaining({
        userIds: ["u-raul"],
        title: "2 weekly updates still missing",
        message: "2 projects still have no weekly update for the deadline of Fri 8 Jan.",
        link: "/projects",
      }),
    ]);
    expect(section(sent()[0], "Still missing")).toEqual([
      "MEGA cutting arm — Ana",
      "TP75 die — Ben",
    ]);
  });

  it("leaves out a card that was caught up on Monday", async () => {
    state.fake.rows("project_updates").push({
      id: "upd-late",
      tenantId: TENANT,
      projectId: A,
      authorId: "u-ana",
      // Posted Monday afternoon, so it counts toward Friday the 15th.
      dueFor: "2027-01-15",
      changed: "No change",
      noChange: true,
      createdAt: "2027-01-11T21:00:00.000Z",
    });
    await runAt(TUESDAY);

    const [chase] = titled("1 weekly update still missing");
    expect(section(chase, "Still missing")).toEqual(["TP75 die — Ben"]);
  });

  it("lists a card with no lead, which nobody would otherwise be reminded about", async () => {
    project(C).leadId = null;
    await runAt(TUESDAY);

    expect(sentTo("u-ben")).toEqual([]);
    const chase = sentTo("u-raul").find((n) => n.title.includes("still missing"))!;
    expect(chase.message).toBe(
      "2 projects still have no weekly update for the deadline of Fri 8 Jan. " +
        "1 project has no lead, so nobody is reminded about it."
    );
    expect(section(chase, "Still missing")).toEqual([
      "MEGA cutting arm — Ana",
      "TP75 die — no lead",
    ]);
    expect(section(chase, "No lead")).toEqual(["TP75 die"]);
  });

  it("says when a lead's reminders are paused, and who is covering", async () => {
    Object.assign(state.fake.rows("tenant_users")[0], {
      remindersPausedUntil: "2027-01-20",
      remindersCoverId: "u-ben",
    });
    await runAt(TUESDAY);

    const chase = sentTo("u-raul").find((n) => n.title.includes("still missing"))!;
    expect(section(chase, "Still missing")).toContain(
      "MEGA cutting arm — Ana (reminders paused until 20 Jan 2027, cover Ben)"
    );
  });
});

describe("the second missed Friday: escalation", () => {
  it("tells the escalation list about every card that has now missed two in a row", async () => {
    await runAt(SECOND_FRIDAY);

    expect(titled("2 projects have missed")).toEqual([
      expect.objectContaining({
        userIds: ["u-owner"],
        title: "2 projects have missed 2 weekly updates in a row",
        message:
          "2 projects have had no weekly update for 2 deadlines in a row, the latest on Fri 15 Jan.",
        link: "/projects",
      }),
    ]);
    // T400 arm reported for the 8th, so it has missed one, not two.
    expect(section(titled("2 projects have missed")[0], "No update")).toEqual([
      "MEGA cutting arm — lead Ana",
      "TP75 die — lead Ben",
    ]);
    expect(claims()).toContainEqual(
      expect.objectContaining({ kind: "ESCALATION", forDate: "2027-01-15", recipientId: "u-owner" })
    );
  });

  it("names the card and links to it when there is only one", async () => {
    project(C).firstDueFor = "2027-01-15";
    await runAt(SECOND_FRIDAY);

    expect(sentTo("u-owner").find((n) => n.title.includes("missed"))).toMatchObject({
      title: "MEGA cutting arm has missed 2 weekly updates in a row",
      message:
        "MEGA cutting arm (lead Ana) has had no weekly update for 2 deadlines in a row, " +
        "the latest on Fri 15 Jan.",
      link: `/projects?project=${A}`,
      refId: A,
    });
  });

  it("does not escalate the same run of misses again a week later", async () => {
    await runAt(SECOND_FRIDAY);
    vi.mocked(notify).mockClear();
    await runAt("2027-01-22T12:05:00-07:00");

    // T400 arm has now missed the 15th and the 22nd: it is escalated. The two
    // that were escalated last week are not escalated again.
    expect(titled("T400 arm has missed")).toHaveLength(1);
    expect(sent().filter((n) => n.title.includes("missed 2"))).toHaveLength(1);
  });

  it("keeps a long run in front of the digest list every week it lasts", async () => {
    await runAt("2027-01-18T09:05:00-07:00");
    const digest = titled("Weekly project digest")[0];

    expect(digest.message).toContain("2 with no update for 2 weeks or more");
    expect(section(digest, "No update for 2 weeks or more")).toEqual([
      "MEGA cutting arm — Ana",
      "TP75 die — Ben",
    ]);
  });
});

describe("who is not told", () => {
  it("sends nothing outside the workspace's working hours", async () => {
    const sunday = await runAt("2027-01-10T10:00:00-07:00");
    const evening = await runAt("2027-01-11T17:30:00-07:00");

    expect(sunday.body.tenants[0]).toMatchObject({ insideWorkHours: false, sent: 0 });
    expect(evening.body.tenants[0]).toMatchObject({ insideWorkHours: false, sent: 0 });
    expect(notify).not.toHaveBeenCalled();
    expect(claims()).toHaveLength(0);
  });

  it("sends the morning's notices at the next run if the morning was missed", async () => {
    // Nothing ran at 09:05. The 14:05 run is still inside working hours.
    const { body } = await runAt("2027-01-11T14:05:00-07:00");
    expect(body.tenants[0].sent).toBe(5);
  });

  it("does nothing for a workspace that has not switched reporting on", async () => {
    settings().reportingEnabled = false;
    const { body } = await runAt(MONDAY);

    expect(body.tenants).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("does nothing where there are no reporting settings at all, which is the default", async () => {
    state.fake.tables.project_settings = [];
    const { res, body } = await runAt(MONDAY);

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ dryRun: false, tenants: [] });
    expect(notify).not.toHaveBeenCalled();
  });

  it("skips, and reports, someone on a list who cannot see the board", async () => {
    settings().digestUserIds = ["u-owner", "u-sam"];
    const { body } = await runAt(MONDAY);

    expect(sentTo("u-sam")).toEqual([]);
    expect(body.tenants[0].skipped).toEqual([
      { kind: "DIGEST", to: "Sam", reason: "Not an active member who can see the project board." },
    ]);
  });

  it("sends no digest about an empty board and a silent week, and claims nothing for it", async () => {
    state.fake.tables.projects = [];
    state.fake.tables.project_updates = [];
    state.fake.tables.project_changes = [];
    const { body } = await runAt(MONDAY);

    expect(notify).not.toHaveBeenCalled();
    expect(claims()).toHaveLength(0);
    expect(body.tenants[0].skipped).toHaveLength(3);
    expect(body.tenants[0].skipped[0]).toMatchObject({
      kind: "DIGEST",
      reason: "Nothing to report.",
    });
  });

  it("does not chase a deadline from before reporting was switched on", async () => {
    // The card was created while the board was being set up; reporting was
    // switched on the Monday after its nominal first deadline.
    project(A).firstDueFor = "2027-01-01";
    project(C).firstDueFor = "2027-01-01";
    settings().reportingSince = "2027-01-04T15:00:00.000Z";

    await runAt("2027-01-04T09:05:00-07:00");
    expect(titled("Weekly update")).toEqual([]);

    // The 8th is the first deadline that counts, so the 15th is the second.
    await runAt("2027-01-08T12:05:00-07:00");
    expect(sent().filter((n) => n.title.includes("missed"))).toEqual([]);
    await runAt(SECOND_FRIDAY);
    expect(titled("2 projects have missed")).toHaveLength(1);
  });

  it("keeps each workspace's notices to its own people", async () => {
    state.fake.rows("project_settings").push({
      ...settings(),
      tenantId: "tenant-OTHER",
      chaseUserIds: [],
      escalateUserIds: [],
      alertUserIds: [],
      digestUserIds: [],
    });
    const { body } = await runAt(MONDAY);

    expect(body.tenants.map((t: { tenantId: string }) => t.tenantId)).toEqual([
      TENANT,
      "tenant-OTHER",
    ]);
    expect(sentTo("u-else")).toEqual([
      expect.objectContaining({
        tenantId: "tenant-OTHER",
        title: "Weekly update missing: Someone else's project",
      }),
    ]);
    for (const notice of sent().filter((n) => n.tenantId === TENANT)) {
      expect(notice.userIds).not.toContain("u-else");
      expect(JSON.stringify(notice)).not.toContain("Someone else's project");
    }
    expect(claims().filter((c) => c.tenantId === "tenant-OTHER")).toHaveLength(1);
  });
});

describe("dry run", () => {
  const preview = async (at: string, realNow: string) => {
    vi.setSystemTime(new Date(realNow));
    const res = await call(`?dryRun=1&at=${encodeURIComponent(at)}`);
    return { res, body: await res.json() };
  };

  it("shows what would go out at another moment, to whom, and sends none of it", async () => {
    const { res, body } = await preview(MONDAY, "2027-01-07T10:00:00-07:00");

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ dryRun: true, at: "2027-01-11T16:05:00.000Z" });
    const [tenant] = body.tenants;
    expect(tenant).toMatchObject({ reportingEnabled: true, sent: 0, deadline: "2027-01-08" });
    expect(
      tenant.wouldSend.map((n: { kind: string; to: string }) => `${n.kind} → ${n.to}`)
    ).toEqual(["REMINDER → Ana", "REMINDER → Ben", "DIGEST → Raul", "DIGEST → Mo", "DIGEST → Don"]);
    expect(tenant.wouldSend[0]).toMatchObject({
      forDate: "2027-01-08",
      toId: "u-ana",
      title: "Weekly update missing: MEGA cutting arm",
    });
    expect(tenant.wouldSend[2].sections.length).toBeGreaterThan(0);

    expect(notify).not.toHaveBeenCalled();
    expect(claims()).toHaveLength(0);
  });

  it("leaves out what has already been sent", async () => {
    await runAt(MONDAY);
    vi.mocked(notify).mockClear();
    const { body } = await preview(TUESDAY, TUESDAY);

    expect(body.tenants[0].alreadySent).toBe(5);
    expect(body.tenants[0].wouldSend.map((n: { kind: string }) => n.kind)).toEqual(["CHASE"]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("covers a workspace whose reporting is still off, as if it were switched on now", async () => {
    settings().reportingEnabled = false;
    const { body } = await preview(MONDAY, "2027-01-06T10:00:00-07:00");

    const [tenant] = body.tenants;
    expect(tenant).toMatchObject({
      reportingEnabled: false,
      note: "Reporting is off. Shown as if it were switched on now.",
    });
    expect(tenant.wouldSend).toHaveLength(5);
    expect(notify).not.toHaveBeenCalled();
    expect(claims()).toHaveLength(0);
  });

  it("shows that switching on now would not chase deadlines that have already gone", async () => {
    settings().reportingEnabled = false;
    project(A).firstDueFor = "2027-01-01";
    project(C).firstDueFor = "2027-01-01";
    // Switched on Saturday the 2nd; asked about Monday the 4th.
    const { body } = await preview("2027-01-04T09:05:00-07:00", "2027-01-02T10:00:00-07:00");

    expect(body.tenants[0].wouldSend.map((n: { kind: string }) => n.kind)).toEqual([
      "DIGEST",
      "DIGEST",
      "DIGEST",
    ]);
  });

  it("says when the moment asked about is outside working hours", async () => {
    const { body } = await preview("2027-01-10T09:05:00-07:00", MONDAY);
    expect(body.tenants[0]).toMatchObject({ insideWorkHours: false, wouldSend: [] });
  });

  it("says when a workspace has no timezone, so nothing can be scheduled", async () => {
    settings().reportingEnabled = false;
    state.fake.tables.tenants[0].settings = {};
    const { body } = await preview(MONDAY, MONDAY);
    expect(body.tenants[0].note).toMatch(/No timezone/);
  });

  it("refuses `at` on a real run: the job cannot be told what time it is", async () => {
    vi.setSystemTime(new Date(TUESDAY));
    const res = await call(`?at=${encodeURIComponent(MONDAY)}`);

    expect(res.status).toBe(400);
    expect(notify).not.toHaveBeenCalled();
    expect(claims()).toHaveLength(0);
  });

  it("refuses an `at` that is not a time", async () => {
    expect((await call("?dryRun=1&at=next-monday")).status).toBe(400);
  });
});
