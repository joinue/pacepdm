import { describe, expect, it } from "vitest";
import { zoneFilter, zoneOption, zoneOptions } from "./zone-options";

const JAN = new Date("2026-01-15T12:00:00Z");

describe("zoneOption", () => {
  it("reads a place name, offset and the names people search by", () => {
    const phoenix = zoneOption("America/Phoenix", JAN);
    expect(phoenix.city).toBe("Phoenix");
    expect(phoenix.region).toBe("America");
    expect(phoenix.offset).toBe("GMT-7");
    expect(phoenix.offsetMinutes).toBe(-420);
    expect(phoenix.keywords).toContain("Mountain Standard Time");
  });

  it("handles underscores, nested regions and half-hour offsets", () => {
    const ba = zoneOption("America/Argentina/Buenos_Aires", JAN);
    expect(ba.city).toBe("Buenos Aires");
    expect(ba.region).toBe("America / Argentina");
    expect(zoneOption("Asia/Kolkata", JAN).offsetMinutes).toBe(330);
  });
});

describe("zoneOptions", () => {
  it("sorts west to east", () => {
    const ids = zoneOptions(["Asia/Tokyo", "Europe/London", "America/Los_Angeles"], JAN).map(
      (o) => o.id
    );
    expect(ids).toEqual(["America/Los_Angeles", "Europe/London", "Asia/Tokyo"]);
  });
});

describe("zoneFilter", () => {
  it("matches whole words, not scattered letters", () => {
    const kolkata = zoneOption("Asia/Calcutta", JAN);
    expect(zoneFilter(kolkata.id, "utc", kolkata.keywords)).toBe(0);
    expect(zoneFilter("America/Los_Angeles", "los ang", ["Pacific Standard Time"])).toBe(1);
    expect(zoneFilter("America/Phoenix", "gmt-7", ["GMT-7"])).toBe(1);
    expect(zoneFilter("Pacific/Honolulu", "olulu")).toBe(0.5);
  });
});
