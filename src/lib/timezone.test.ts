import { describe, expect, it } from "vitest";
import {
  addDays,
  daysBetween,
  formatInstant,
  isTimeZone,
  localMoment,
  parseInstant,
  resolveTimeZone,
  onWorkspaceClock,
  todayIn,
  workspaceZoneFrom,
  zonedInstant,
} from "./timezone";

/**
 * Every test names its zone and its moment. The suite pins neither: this
 * machine runs in Phoenix and CI in UTC, so a test that leaned on the
 * machine's clock could pass in one and fail in the other.
 */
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

describe("todayIn", () => {
  it("is the date on that zone's calendar, not UTC's", () => {
    // 23:30 in Phoenix on the 17th is already the 18th in UTC.
    const lateEvening = at("2026-12-18T06:30:00Z");
    expect(todayIn("America/Phoenix", lateEvening)).toBe("2026-12-17");
    expect(todayIn("Pacific/Honolulu", lateEvening)).toBe("2026-12-17");
    expect(todayIn("UTC", lateEvening)).toBe("2026-12-18");
    // Auckland is a day ahead of both.
    expect(todayIn("Pacific/Auckland", at("2026-12-17T12:00:00Z"))).toBe("2026-12-18");
  });

  it("follows a zone across its clock change", () => {
    // New York moves from UTC-5 to UTC-4 at 02:00 on Sunday 14 March 2027.
    // 04:30 UTC is 23:30 on the 13th before the change, and 00:30 on the
    // 16th a day after it, where a fixed UTC-5 would still say the 15th.
    expect(todayIn("America/New_York", at("2027-03-14T04:30:00Z"))).toBe("2027-03-13");
    expect(todayIn("America/New_York", at("2027-03-16T04:30:00Z"))).toBe("2027-03-16");
  });
});

describe("daysBetween", () => {
  it("counts whole calendar days, with no zone", () => {
    expect(daysBetween("2026-12-17", "2026-12-20")).toBe(3);
    expect(daysBetween("2026-12-17", "2026-12-17")).toBe(0);
    expect(daysBetween("2026-12-17", "2026-12-10")).toBe(-7);
    // Across a clock change the count is still whole.
    expect(daysBetween("2027-03-13", "2027-03-15")).toBe(2);
  });
});

describe("isTimeZone — the zones Intl's own list leaves out", () => {
  it("accepts names Intl.supportedValuesOf omits but browsers report", () => {
    for (const zone of ["Asia/Kolkata", "Europe/Kyiv", "Asia/Ho_Chi_Minh", "UTC"]) {
      expect(isTimeZone(zone)).toBe(true);
    }
  });
});

describe("resolveTimeZone", () => {
  it("takes the person's choice, then the browser's, then the workspace's, then UTC", () => {
    expect(
      resolveTimeZone({
        preference: "Europe/London",
        cookie: "America/New_York",
        workspace: "America/Phoenix",
      })
    ).toEqual({ zone: "Europe/London", source: "preference" });
    expect(resolveTimeZone({ cookie: "America/New_York", workspace: "America/Phoenix" })).toEqual({
      zone: "America/New_York",
      source: "browser",
    });
    expect(resolveTimeZone({ workspace: "America/Phoenix" })).toEqual({
      zone: "America/Phoenix",
      source: "workspace",
    });
    expect(resolveTimeZone({})).toEqual({ zone: "UTC", source: "utc" });
  });

  it("skips a stored value that is not a real zone", () => {
    expect(
      resolveTimeZone({ preference: "Arizona time", cookie: "", workspace: "Asia/Kolkata" })
    ).toEqual({ zone: "Asia/Kolkata", source: "workspace" });
  });
});

describe("formatInstant", () => {
  it("writes one moment on each reader's clock", () => {
    const moment = "2026-12-17T16:37:05Z";
    expect(formatInstant(moment, "America/Phoenix", "en-US")).toBe("12/17/2026, 9:37:05 AM");
    expect(formatInstant(moment, "Pacific/Auckland", "en-US", "date")).toBe("12/18/2026");
    expect(formatInstant(moment, "UTC", "en-US", "month")).toBe("December 2026");
  });

  it("reads a timestamp with no zone on it as UTC", () => {
    expect(parseInstant("2026-12-17T16:37:05").toISOString()).toBe("2026-12-17T16:37:05.000Z");
    expect(parseInstant("2026-12-17T16:37:05+00:00").toISOString()).toBe(
      "2026-12-17T16:37:05.000Z"
    );
  });

  it("gives nothing for a value that is not a date", () => {
    expect(formatInstant("not a date", "UTC")).toBe("");
  });
});

describe("the workspace's clock for project reporting", () => {
  it("reads the workspace's own zone, and nothing that is not one", () => {
    expect(workspaceZoneFrom({ timezone: "America/Phoenix" })).toBe("America/Phoenix");
    expect(workspaceZoneFrom({ timezone: "Arizona" })).toBeNull();
    expect(workspaceZoneFrom(null)).toBeNull();
  });

  it("puts reporting on the workspace's zone once it has one", () => {
    const row = { tenantId: "t1", timezone: "Europe/Berlin", reportingEnabled: true };
    expect(onWorkspaceClock(row, { timezone: "America/Phoenix" })).toMatchObject({
      timezone: "America/Phoenix",
      reportingEnabled: true,
    });
  });

  it("never reads reporting's old zone: no workspace zone is no clock", () => {
    const row = { tenantId: "t1", timezone: "Europe/Berlin" };
    expect(onWorkspaceClock(row, {})).toEqual({ tenantId: "t1", timezone: null });
  });

  it("gives a workspace with a zone and no reporting row a clock all the same", () => {
    expect(onWorkspaceClock(null, { timezone: "America/Phoenix" })).toEqual({
      timezone: "America/Phoenix",
    });
    expect(onWorkspaceClock(null, {})).toBeNull();
  });
});
