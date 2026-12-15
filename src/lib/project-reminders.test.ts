import { describe, it, expect } from "vitest";
import {
  DEFAULT_SCHEDULE,
  addDays,
  deadlineAtOrAfter,
  deadlinePassed,
  firstDueFor,
  isTimeZone,
  latestPassedDeadline,
  localMoment,
  minutesOf,
  missedDeadline,
  planNotices,
  reportingSettingsFrom,
  scheduleFrom,
  updateOverdue,
  updatesNeededAfter,
  withinWorkHours,
  zonedInstant,
  type ReportingCard,
  type ReportingPerson,
  type ReportingSchedule,
  type ReportingSettings,
} from "./project-reminders";

/**
 * The owner's schedule: updates due Friday at noon, Arizona time. Phoenix
 * keeps UTC-7 all year, so Friday 12:00 there is 19:00 UTC.
 *
 * 8 January 2027 is a Friday.
 */
const phoenix: ReportingSchedule = {
  timezone: "America/Phoenix",
  updateDueDow: 5,
  updateDueMinutes: 12 * 60,
  newCardGraceDays: 2,
};

const at = (iso: string) => new Date(iso);

describe("localMoment", () => {
  it("reads an instant off the wall clock of the given timezone", () => {
    expect(localMoment(at("2027-01-08T19:00:00Z"), "America/Phoenix")).toEqual({
      date: "2027-01-08",
      dow: 5,
      minutes: 720,
    });
  });

  it("puts the same instant on a different day somewhere else", () => {
    // 06:00 UTC on Friday is still Thursday night in Phoenix.
    expect(localMoment(at("2027-01-08T06:00:00Z"), "America/Phoenix")).toMatchObject({
      date: "2027-01-07",
      dow: 4,
    });
    expect(localMoment(at("2027-01-08T06:00:00Z"), "Asia/Tokyo")).toMatchObject({
      date: "2027-01-08",
      dow: 5,
    });
  });

  it("reads midnight as 0, not 24", () => {
    expect(localMoment(at("2027-01-08T07:00:00Z"), "America/Phoenix").minutes).toBe(0);
  });
});

describe("addDays", () => {
  it("crosses a month end", () => {
    expect(addDays("2027-01-30", 3)).toBe("2027-02-02");
  });

  it("knows a leap year", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
});

describe("deadlineAtOrAfter — which deadline an update counts toward", () => {
  it("counts a midweek update toward that week's Friday", () => {
    expect(deadlineAtOrAfter(at("2027-01-06T17:00:00Z"), phoenix)).toBe("2027-01-08");
  });

  it("counts an update posted exactly at the deadline as on time", () => {
    expect(deadlineAtOrAfter(at("2027-01-08T19:00:00Z"), phoenix)).toBe("2027-01-08");
  });

  it("still counts one posted within the deadline minute", () => {
    expect(deadlineAtOrAfter(at("2027-01-08T19:00:59Z"), phoenix)).toBe("2027-01-08");
  });

  it("counts one posted a minute late toward the next Friday", () => {
    expect(deadlineAtOrAfter(at("2027-01-08T19:01:00Z"), phoenix)).toBe("2027-01-15");
  });

  it("counts a Monday catch-up toward the coming Friday, not the one it missed", () => {
    expect(deadlineAtOrAfter(at("2027-01-11T16:00:00Z"), phoenix)).toBe("2027-01-15");
  });

  it("uses the workspace's timezone, not UTC and not the server's", () => {
    // Thursday 23:00 in Phoenix; Friday 15:00 — past noon — in Tokyo.
    const instant = at("2027-01-08T06:00:00Z");
    expect(deadlineAtOrAfter(instant, phoenix)).toBe("2027-01-08");
    expect(deadlineAtOrAfter(instant, { ...phoenix, timezone: "Asia/Tokyo" })).toBe("2027-01-15");
  });

  it("follows a workspace that reports on another day", () => {
    const mondays = { ...phoenix, updateDueDow: 1, updateDueMinutes: 9 * 60 };
    expect(deadlineAtOrAfter(at("2027-01-08T19:00:00Z"), mondays)).toBe("2027-01-11");
  });
});

describe("firstDueFor — a new card's first deadline", () => {
  it("is that Friday for a card created early in the week", () => {
    expect(firstDueFor(at("2027-01-04T16:00:00Z"), phoenix)).toBe("2027-01-08");
  });

  it("is that Friday for a card created by Wednesday noon", () => {
    expect(firstDueFor(at("2027-01-06T19:00:00Z"), phoenix)).toBe("2027-01-08");
  });

  it("is the Friday after for a card created after Wednesday noon", () => {
    expect(firstDueFor(at("2027-01-06T19:01:00Z"), phoenix)).toBe("2027-01-15");
  });

  it("does not make a card created five minutes before the deadline overdue", () => {
    expect(firstDueFor(at("2027-01-08T18:55:00Z"), phoenix)).toBe("2027-01-15");
  });

  it("gives no grace when the workspace sets none", () => {
    expect(firstDueFor(at("2027-01-08T18:55:00Z"), { ...phoenix, newCardGraceDays: 0 })).toBe(
      "2027-01-08"
    );
  });

  it("counts grace in calendar days, so a clock change does not move the deadline", () => {
    // New York springs forward on Sunday 14 March 2027. A card created on
    // Saturday at noon, with two days' grace and a Monday-noon deadline, is
    // due that Monday: two days later it is exactly noon on the wall clock.
    // Adding 48 hours instead would land on 13:00 and push it a week.
    const newYorkMondays: ReportingSchedule = {
      timezone: "America/New_York",
      updateDueDow: 1,
      updateDueMinutes: 12 * 60,
      newCardGraceDays: 2,
    };
    expect(firstDueFor(at("2027-03-13T17:00:00Z"), newYorkMondays)).toBe("2027-03-15");
  });
});

describe("deadlinePassed", () => {
  it("is false before the day, and on the day up to the deadline", () => {
    expect(deadlinePassed("2027-01-08", at("2027-01-07T20:00:00Z"), phoenix)).toBe(false);
    expect(deadlinePassed("2027-01-08", at("2027-01-08T19:00:00Z"), phoenix)).toBe(false);
  });

  it("is true a minute after, and on any later day", () => {
    expect(deadlinePassed("2027-01-08", at("2027-01-08T19:01:00Z"), phoenix)).toBe(true);
    expect(deadlinePassed("2027-01-08", at("2027-01-09T15:00:00Z"), phoenix)).toBe(true);
  });
});

describe("scheduleFrom", () => {
  it("gives a workspace with no settings the defaults", () => {
    expect(scheduleFrom(null)).toEqual(DEFAULT_SCHEDULE);
    expect(scheduleFrom(undefined)).toEqual(DEFAULT_SCHEDULE);
  });

  it("reads a settings row, with the time as Postgres returns it", () => {
    expect(
      scheduleFrom({
        timezone: "America/Phoenix",
        updateDueDow: 5,
        updateDueTime: "12:00:00",
        newCardGraceDays: 2,
      })
    ).toEqual(phoenix);
  });

  it("falls back, field by field, on anything missing or malformed", () => {
    expect(
      scheduleFrom({
        timezone: "Mars/Olympus_Mons",
        updateDueDow: 9,
        updateDueTime: "25:00",
        newCardGraceDays: -1,
      })
    ).toEqual(DEFAULT_SCHEDULE);
    expect(scheduleFrom({ timezone: "America/Phoenix" })).toEqual({
      ...DEFAULT_SCHEDULE,
      timezone: "America/Phoenix",
    });
  });

  it("does not read a null day as Sunday", () => {
    expect(scheduleFrom({ updateDueDow: null }).updateDueDow).toBe(DEFAULT_SCHEDULE.updateDueDow);
  });
});

describe("minutesOf", () => {
  it("reads HH:MM and HH:MM:SS", () => {
    expect(minutesOf("09:30")).toBe(570);
    expect(minutesOf("9:05:00")).toBe(545);
    expect(minutesOf("00:00")).toBe(0);
  });

  it("refuses anything that is not a time of day", () => {
    expect(minutesOf("noon")).toBeNull();
    expect(minutesOf("24:00")).toBeNull();
    expect(minutesOf("12:60")).toBeNull();
    expect(minutesOf(720)).toBeNull();
  });
});

describe("isTimeZone", () => {
  it("accepts a real IANA zone and refuses anything else", () => {
    expect(isTimeZone("America/Phoenix")).toBe(true);
    expect(isTimeZone("UTC")).toBe(true);
    expect(isTimeZone("Arizona time")).toBe(false);
    expect(isTimeZone("")).toBe(false);
    expect(isTimeZone(null)).toBe(false);
  });
});

describe("zonedInstant", () => {
  it("turns a wall-clock time in a timezone into the instant it happens", () => {
    expect(zonedInstant("2027-01-11", 9 * 60, "America/Phoenix").toISOString()).toBe(
      "2027-01-11T16:00:00.000Z"
    );
    expect(zonedInstant("2027-01-11", 9 * 60, "Asia/Shanghai").toISOString()).toBe(
      "2027-01-11T01:00:00.000Z"
    );
  });

  it("follows a zone across its clock change", () => {
    // New York is UTC-5 on Saturday 13 March 2027 and UTC-4 the day after.
    expect(zonedInstant("2027-03-13", 12 * 60, "America/New_York").toISOString()).toBe(
      "2027-03-13T17:00:00.000Z"
    );
    expect(zonedInstant("2027-03-14", 12 * 60, "America/New_York").toISOString()).toBe(
      "2027-03-14T16:00:00.000Z"
    );
  });
});

describe("reportingSettingsFrom", () => {
  it("gives a bare row the owner's defaults", () => {
    expect(reportingSettingsFrom({ timezone: "America/Phoenix" })).toEqual({
      ...phoenix,
      workdayStartMinutes: 480,
      workdayEndMinutes: 1020,
      leadReminderDow: 1,
      leadReminderMinutes: 540,
      chaseDow: 2,
      chaseMinutes: 540,
      digestDow: 1,
      digestMinutes: 540,
      missedWeeksToEscalate: 2,
      chaseUserIds: [],
      escalateUserIds: [],
      digestUserIds: [],
      reportingSince: null,
    });
  });

  it("reads the schedule, the lists and when reporting was switched on", () => {
    const settings = reportingSettingsFrom({
      timezone: "America/Phoenix",
      workdayStart: "07:30:00",
      workdayEnd: "16:00:00",
      chaseDow: 3,
      chaseTime: "10:15:00",
      missedWeeksToEscalate: 3,
      chaseUserIds: ["raul", 7, null],
      reportingSince: "2027-01-04T15:00:00+00:00",
    });
    expect(settings).toMatchObject({
      workdayStartMinutes: 450,
      workdayEndMinutes: 960,
      chaseDow: 3,
      chaseMinutes: 615,
      missedWeeksToEscalate: 3,
      chaseUserIds: ["raul"],
    });
    expect(settings.reportingSince?.toISOString()).toBe("2027-01-04T15:00:00.000Z");
  });

  it("reads a row from before migration 067, with no reportingSince, as no floor", () => {
    expect(reportingSettingsFrom({ timezone: "America/Phoenix" }).reportingSince).toBeNull();
    expect(reportingSettingsFrom({ reportingSince: "not a time" }).reportingSince).toBeNull();
  });
});

/**
 * The owner's rules, in Phoenix. Updates are due Friday 12:00.
 *
 *   Fri  1 Jan 2027   a deadline
 *   Fri  8 Jan        a deadline
 *   Mon 11 Jan 09:00  leads are reminded; the weekly digest goes out
 *   Tue 12 Jan 09:00  Raul gets the chase digest
 *   Fri 15 Jan 12:00  a second miss in a row reaches the owner
 */
describe("planNotices", () => {
  const settings: ReportingSettings = {
    ...phoenix,
    workdayStartMinutes: 8 * 60,
    workdayEndMinutes: 17 * 60,
    leadReminderDow: 1,
    leadReminderMinutes: 9 * 60,
    chaseDow: 2,
    chaseMinutes: 9 * 60,
    digestDow: 1,
    digestMinutes: 9 * 60,
    missedWeeksToEscalate: 2,
    chaseUserIds: ["raul"],
    escalateUserIds: ["owner"],
    digestUserIds: ["raul", "owner", "don"],
    reportingSince: null,
  };

  const person = (id: string, over: Partial<ReportingPerson> = {}): ReportingPerson => ({
    id,
    active: true,
    canView: true,
    canEdit: true,
    remindersPausedUntil: null,
    remindersCoverId: null,
    ...over,
  });
  const team = (...extra: ReportingPerson[]) =>
    new Map(
      [
        person("ana"),
        person("ben"),
        person("raul"),
        person("owner"),
        person("don", { canEdit: false }),
        person("sam", { canView: false, canEdit: false }),
        person("gone", { active: false }),
        ...extra,
      ].map((p) => [p.id, p])
    );

  const card = (id: string, over: Partial<ReportingCard> = {}): ReportingCard => ({
    id,
    leadId: "ana",
    firstDueFor: "2027-01-08",
    updateDeadlines: [],
    ...over,
  });

  /** A moment on the Phoenix wall clock (UTC-7 all year). */
  const phx = (date: string, time: string) => at(`${date}T${time}:00-07:00`);
  const MON = phx("2027-01-11", "09:05");
  const TUE = phx("2027-01-12", "09:05");

  const plan = (
    now: Date,
    cards: ReportingCard[],
    over: Partial<ReportingSettings> = {},
    people = team()
  ) => planNotices({ now, settings: { ...settings, ...over }, cards, people });
  const kinds = (result: ReturnType<typeof plan>, kind: string) =>
    result.notices.filter((n) => n.kind === kind);

  describe("working hours", () => {
    it.each([
      ["a Saturday", phx("2027-01-09", "10:00")],
      ["a Sunday", phx("2027-01-10", "10:00")],
      ["before the day starts", phx("2027-01-11", "07:59")],
      ["the minute the day ends", phx("2027-01-11", "17:00")],
    ])("sends nothing scheduled on %s", (_when, now) => {
      const result = plan(now, [card("a")]);
      expect(result.insideWorkHours).toBe(false);
      expect(result.notices).toEqual([]);
      expect(withinWorkHours(now, settings)).toBe(false);
    });

    it("is open from the first minute of the day to the last", () => {
      expect(withinWorkHours(phx("2027-01-11", "08:00"), settings)).toBe(true);
      expect(withinWorkHours(phx("2027-01-11", "16:59"), settings)).toBe(true);
    });

    it("names the latest deadline that has passed", () => {
      expect(plan(MON, []).deadline).toBe("2027-01-08");
      expect(plan(phx("2027-01-08", "12:00"), []).deadline).toBe("2027-01-01");
      expect(plan(phx("2027-01-08", "12:01"), []).deadline).toBe("2027-01-08");
    });
  });

  describe("the reminder to a lead", () => {
    it("goes out on Monday morning for a card with no update since Friday", () => {
      expect(kinds(plan(MON, [card("a")]), "REMINDER")).toEqual([
        {
          kind: "REMINDER",
          forDate: "2027-01-08",
          recipientId: "ana",
          projectIds: ["a"],
          noLeadProjectIds: [],
          window: null,
        },
      ]);
    });

    it("does not go out before Monday 09:00, even inside working hours", () => {
      expect(kinds(plan(phx("2027-01-08", "13:05"), [card("a")]), "REMINDER")).toEqual([]);
      expect(kinds(plan(phx("2027-01-11", "08:30"), [card("a")]), "REMINDER")).toEqual([]);
    });

    it("is one message per lead, listing all of their cards", () => {
      const reminders = kinds(
        plan(MON, [card("a"), card("b"), card("c", { leadId: "ben" })]),
        "REMINDER"
      );
      expect(reminders).toHaveLength(2);
      expect(reminders.find((n) => n.recipientId === "ana")?.projectIds).toEqual(["a", "b"]);
      expect(reminders.find((n) => n.recipientId === "ben")?.projectIds).toEqual(["c"]);
    });

    it("leaves out a card updated on time", () => {
      expect(
        kinds(plan(MON, [card("a", { updateDeadlines: ["2027-01-08"] })]), "REMINDER")
      ).toEqual([]);
    });

    it("leaves out a card caught up late: it is current again", () => {
      // Posted Monday at 08:00, so it counts toward Friday the 15th.
      expect(
        kinds(plan(MON, [card("a", { updateDeadlines: ["2027-01-15"] })]), "REMINDER")
      ).toEqual([]);
    });

    it("leaves a new card alone until its first deadline", () => {
      expect(kinds(plan(MON, [card("a", { firstDueFor: "2027-01-15" })]), "REMINDER")).toEqual([]);
    });

    it("still goes out later in the week if Monday's run was missed", () => {
      expect(kinds(plan(phx("2027-01-13", "10:00"), [card("a")]), "REMINDER")).toHaveLength(1);
    });

    it("is dropped once the next deadline has passed: that week has its own", () => {
      const friday = plan(phx("2027-01-15", "12:05"), [card("a")]);
      expect(friday.deadline).toBe("2027-01-15");
      expect(kinds(friday, "REMINDER")).toEqual([]);
    });

    it("counts an update made under an old deadline day toward the week it fell in", () => {
      // The workspace used to report on Thursdays.
      expect(
        kinds(plan(MON, [card("a", { updateDeadlines: ["2027-01-07"] })]), "REMINDER")
      ).toEqual([]);
    });

    it("is not sent for a card with no lead to send it to", () => {
      const result = plan(MON, [
        card("a", { leadId: null }),
        card("b", { leadId: "gone" }),
        card("c", { leadId: "sam" }),
      ]);
      expect(kinds(result, "REMINDER")).toEqual([]);
    });
  });

  describe("a lead who has paused their reminders", () => {
    const paused = (over: Partial<ReportingPerson> = {}) =>
      person("ana", { remindersPausedUntil: "2027-01-20", remindersCoverId: "ben", ...over });

    it("has them sent to the cover, in the cover's one message", () => {
      const result = plan(MON, [card("a"), card("b", { leadId: "ben" })], {}, team(paused()));
      expect(kinds(result, "REMINDER")).toEqual([
        expect.objectContaining({ recipientId: "ben", projectIds: ["a", "b"] }),
      ]);
    });

    it.each([
      ["no cover", paused({ remindersCoverId: null })],
      ["a cover who has left", paused({ remindersCoverId: "gone" })],
      ["a cover who cannot post an update", paused({ remindersCoverId: "don" })],
    ])("reminds nobody with %s, and says so", (_what, ana) => {
      const result = plan(MON, [card("a")], {}, team(ana));
      expect(kinds(result, "REMINDER")).toEqual([]);
      expect(result.skipped).toEqual([
        expect.objectContaining({ kind: "REMINDER", recipientId: "ana", projectIds: ["a"] }),
      ]);
    });

    it("reminds nobody when the cover has paused theirs too", () => {
      const people = team(paused(), person("ben", { remindersPausedUntil: "2027-01-31" }));
      expect(kinds(plan(MON, [card("a")], {}, people), "REMINDER")).toEqual([]);
    });

    it("is reminded again the day after the pause ends", () => {
      const people = team(paused({ remindersPausedUntil: "2027-01-10" }));
      expect(kinds(plan(MON, [card("a")], {}, people), "REMINDER")).toEqual([
        expect.objectContaining({ recipientId: "ana" }),
      ]);
    });

    it("does not stop the missed week counting, being chased, or escalating", () => {
      const people = team(paused({ remindersCoverId: null }));
      expect(kinds(plan(TUE, [card("a")], {}, people), "CHASE")[0].projectIds).toEqual(["a"]);
      expect(
        kinds(plan(phx("2027-01-15", "12:05"), [card("a")], {}, people), "ESCALATION")
      ).toHaveLength(1);
    });
  });

  describe("the chase digest", () => {
    it("goes to whoever chases on Tuesday morning, with what is still missing", () => {
      expect(kinds(plan(TUE, [card("a"), card("b", { leadId: "ben" })]), "CHASE")).toEqual([
        {
          kind: "CHASE",
          forDate: "2027-01-08",
          recipientId: "raul",
          projectIds: ["a", "b"],
          noLeadProjectIds: [],
          window: null,
        },
      ]);
    });

    it("has not gone by Monday", () => {
      expect(kinds(plan(MON, [card("a")]), "CHASE")).toEqual([]);
    });

    it("drops a card caught up on Monday", () => {
      const result = plan(TUE, [card("a", { updateDeadlines: ["2027-01-15"] }), card("b")]);
      expect(kinds(result, "CHASE")[0].projectIds).toEqual(["b"]);
    });

    it("lists cards nobody can be reminded about, whether or not they are behind", () => {
      const result = plan(TUE, [
        card("orphan", { leadId: null, updateDeadlines: ["2027-01-08"] }),
        card("left", { leadId: "gone", updateDeadlines: ["2027-01-08"] }),
        card("fine", { updateDeadlines: ["2027-01-08"] }),
      ]);
      expect(kinds(result, "CHASE")).toEqual([
        expect.objectContaining({ projectIds: [], noLeadProjectIds: ["orphan", "left"] }),
      ]);
    });

    it("is not sent when there is nothing to chase", () => {
      expect(kinds(plan(TUE, [card("a", { updateDeadlines: ["2027-01-08"] })]), "CHASE")).toEqual(
        []
      );
    });

    it("skips, and reports, a chaser who cannot open the board or has left", () => {
      const result = plan(TUE, [card("a")], { chaseUserIds: ["sam", "gone", "raul", "raul"] });
      expect(kinds(result, "CHASE").map((n) => n.recipientId)).toEqual(["raul"]);
      expect(result.skipped.filter((s) => s.kind === "CHASE").map((s) => s.recipientId)).toEqual([
        "sam",
        "gone",
      ]);
    });
  });

  describe("escalation", () => {
    const secondFriday = phx("2027-01-15", "12:05");

    it("never happens for a single missed week", () => {
      for (const now of [phx("2027-01-08", "12:05"), MON, TUE, phx("2027-01-15", "11:55")]) {
        expect(kinds(plan(now, [card("a")]), "ESCALATION")).toEqual([]);
      }
    });

    it("happens when the second deadline in a row passes", () => {
      expect(kinds(plan(secondFriday, [card("a")]), "ESCALATION")).toEqual([
        {
          kind: "ESCALATION",
          forDate: "2027-01-15",
          recipientId: "owner",
          projectIds: ["a"],
          noLeadProjectIds: [],
          window: null,
        },
      ]);
    });

    it("is one message listing every card that just reached two", () => {
      const result = plan(secondFriday, [card("a"), card("b", { leadId: "ben" })]);
      expect(kinds(result, "ESCALATION")).toHaveLength(1);
      expect(kinds(result, "ESCALATION")[0].projectIds).toEqual(["a", "b"]);
    });

    it("does not repeat on the third or fourth miss of the same run", () => {
      expect(kinds(plan(phx("2027-01-22", "12:05"), [card("a")]), "ESCALATION")).toEqual([]);
      expect(kinds(plan(phx("2027-01-29", "12:05"), [card("a")]), "ESCALATION")).toEqual([]);
    });

    it("is prevented by catching up after the first miss", () => {
      const caughtUp = card("a", { updateDeadlines: ["2027-01-15"] });
      expect(kinds(plan(secondFriday, [caughtUp]), "ESCALATION")).toEqual([]);
    });

    it("still goes out after the weekend if Friday's runs were missed", () => {
      expect(kinds(plan(phx("2027-01-18", "08:05"), [card("a")]), "ESCALATION")).toHaveLength(1);
    });

    it("stands even if the card is updated before it is sent: both deadlines were missed", () => {
      const late = card("a", { updateDeadlines: ["2027-01-22"] });
      expect(kinds(plan(phx("2027-01-18", "10:00"), [late]), "ESCALATION")).toHaveLength(1);
    });

    it("happens again for a new run of misses", () => {
      // Missed the 8th and 15th, reported for the 22nd, then missed two more.
      const relapsed = card("a", { updateDeadlines: ["2027-01-22"] });
      expect(kinds(plan(phx("2027-01-29", "12:05"), [relapsed]), "ESCALATION")).toEqual([]);
      expect(kinds(plan(phx("2027-02-05", "12:05"), [relapsed]), "ESCALATION")).toEqual([
        expect.objectContaining({ forDate: "2027-02-05", projectIds: ["a"] }),
      ]);
    });

    it("follows the workspace's own threshold", () => {
      const three = { missedWeeksToEscalate: 3 };
      expect(kinds(plan(secondFriday, [card("a")], three), "ESCALATION")).toEqual([]);
      expect(
        kinds(plan(phx("2027-01-22", "12:05"), [card("a")], three), "ESCALATION")
      ).toHaveLength(1);
    });

    it("is not held back for cards that owed nothing the week before", () => {
      // First due on the 15th, so the 8th was never a miss.
      const fresh = card("a", { firstDueFor: "2027-01-15" });
      expect(kinds(plan(secondFriday, [fresh]), "ESCALATION")).toEqual([]);
      expect(kinds(plan(phx("2027-01-22", "12:05"), [fresh]), "ESCALATION")).toHaveLength(1);
    });
  });

  describe("the weekly digest", () => {
    it("goes to its list on Monday morning, covering the week up to then", () => {
      const digests = kinds(plan(MON, [card("a", { updateDeadlines: ["2027-01-08"] })]), "DIGEST");

      expect(digests.map((n) => n.recipientId)).toEqual(["raul", "owner", "don"]);
      expect(digests[0]).toMatchObject({ forDate: "2027-01-11", projectIds: [] });
      expect(digests[0].window?.from.toISOString()).toBe("2027-01-04T16:00:00.000Z");
      expect(digests[0].window?.to.toISOString()).toBe("2027-01-11T16:00:00.000Z");
    });

    it("goes out even with no cards behind: a quiet week is still the week's report", () => {
      expect(kinds(plan(MON, []), "DIGEST")).toHaveLength(3);
    });

    it("belongs to the most recent Monday, so a missed run is caught up", () => {
      expect(kinds(plan(phx("2027-01-13", "10:00"), []), "DIGEST")[0].forDate).toBe("2027-01-11");
      expect(kinds(plan(phx("2027-01-11", "08:30"), []), "DIGEST")[0].forDate).toBe("2027-01-04");
    });

    it("never lists a card for a single missed week", () => {
      expect(kinds(plan(MON, [card("a")]), "DIGEST")[0].projectIds).toEqual([]);
    });

    it("lists cards with no update for two weeks or more, for as long as it lasts", () => {
      expect(kinds(plan(phx("2027-01-18", "09:05"), [card("a")]), "DIGEST")[0].projectIds).toEqual([
        "a",
      ]);
      expect(kinds(plan(phx("2027-01-25", "09:05"), [card("a")]), "DIGEST")[0].projectIds).toEqual([
        "a",
      ]);
    });

    it("skips, and reports, a recipient who cannot open the board", () => {
      const result = plan(MON, [], { digestUserIds: ["owner", "sam"] });
      expect(kinds(result, "DIGEST").map((n) => n.recipientId)).toEqual(["owner"]);
      expect(result.skipped).toEqual([
        expect.objectContaining({ kind: "DIGEST", recipientId: "sam" }),
      ]);
    });
  });

  describe("switching reporting on", () => {
    // A card created while the board was being set up, a week before the
    // workspace agreed to report on anything.
    const early = card("a", { firstDueFor: "2027-01-01" });
    const since = { reportingSince: phx("2027-01-04", "08:00") };

    it("starts the clock for every card: an earlier deadline is not a missed one", () => {
      const firstMorning = plan(phx("2027-01-04", "09:05"), [early], since);
      expect(kinds(firstMorning, "REMINDER")).toEqual([]);
      expect(kinds(plan(phx("2027-01-05", "09:05"), [early], since), "CHASE")).toEqual([]);
    });

    it("would otherwise remind on the first morning and escalate after one real deadline", () => {
      expect(kinds(plan(phx("2027-01-04", "09:05"), [early]), "REMINDER")).toHaveLength(1);
      expect(kinds(plan(phx("2027-01-08", "12:05"), [early]), "ESCALATION")).toHaveLength(1);
    });

    it("counts from the first deadline after it, with a new card's grace", () => {
      expect(kinds(plan(phx("2027-01-08", "12:05"), [early], since), "ESCALATION")).toEqual([]);
      expect(kinds(plan(MON, [early], since), "REMINDER")).toHaveLength(1);
      expect(kinds(plan(phx("2027-01-15", "12:05"), [early], since), "ESCALATION")).toHaveLength(1);
    });

    it("does not send the digest for a slot that fell before it", () => {
      const midweek = { reportingSince: phx("2027-01-07", "10:00") };
      expect(kinds(plan(phx("2027-01-07", "11:00"), [], midweek), "DIGEST")).toEqual([]);
      expect(kinds(plan(MON, [], midweek), "DIGEST")).toHaveLength(3);
    });
  });

  describe("updatesNeededAfter", () => {
    it("reaches back one deadline further than a run has to be to escalate", () => {
      // Latest deadline 8 Jan; the planner asks about the 8th, the 1st and the
      // 25th of December, so it needs updates counted after the 18th.
      expect(updatesNeededAfter(MON, settings)).toBe("2026-12-18");
    });
  });

  describe("updateOverdue — the mark on the card", () => {
    it("is not overdue while the card's first deadline is still open", () => {
      expect(updateOverdue(card("a"), phx("2027-01-08", "11:00"), settings)).toBe(false);
      expect(latestPassedDeadline(phx("2027-01-08", "11:00"), settings)).toBe("2027-01-01");
    });

    it("is overdue from the minute after the deadline, weekend or not", () => {
      // The reminder waits for Monday and working hours. The board does not:
      // it says what is true whenever someone looks.
      expect(updateOverdue(card("a"), phx("2027-01-08", "12:01"), settings)).toBe(true);
      expect(updateOverdue(card("a"), phx("2027-01-09", "22:00"), settings)).toBe(true);
    });

    it("is not overdue when that week's update was posted", () => {
      const onTime = card("a", { updateDeadlines: ["2027-01-08"] });
      expect(updateOverdue(onTime, MON, settings)).toBe(false);
    });

    it("stops being overdue once a late update is posted", () => {
      const late = card("a", { updateDeadlines: ["2027-01-15"] });
      expect(updateOverdue(late, MON, settings)).toBe(false);
      // The Friday it missed is still a miss.
      expect(missedDeadline(late, "2027-01-08", settings)).toBe(true);
    });

    it("gives a card created after the deadline its grace", () => {
      const fresh = card("a", { firstDueFor: "2027-01-15" });
      expect(updateOverdue(fresh, MON, settings)).toBe(false);
    });

    it("does not count a deadline from before reporting was switched on", () => {
      const since = { ...settings, reportingSince: phx("2027-01-11", "08:00") };
      expect(updateOverdue(card("a"), MON, since)).toBe(false);
      expect(updateOverdue(card("a"), phx("2027-01-18", "09:00"), since)).toBe(true);
    });

    it("agrees with the reminder about which cards are late", () => {
      const cards = [
        card("late"),
        card("current", { updateDeadlines: ["2027-01-15"] }),
        card("fresh", { firstDueFor: "2027-01-15" }),
      ];
      const reminded = kinds(plan(MON, cards), "REMINDER").flatMap((n) => n.projectIds);
      expect(cards.filter((c) => updateOverdue(c, MON, settings)).map((c) => c.id)).toEqual(
        reminded
      );
    });
  });
});
