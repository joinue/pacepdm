import { describe, it, expect } from "vitest";
import {
  DEFAULT_SCHEDULE,
  addDays,
  deadlineAtOrAfter,
  deadlinePassed,
  firstDueFor,
  isTimeZone,
  localMoment,
  minutesOf,
  scheduleFrom,
  type ReportingSchedule,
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
