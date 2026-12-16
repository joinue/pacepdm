import { afterEach, describe, expect, it, vi } from "vitest";
import { localDateString, parseLocalDate } from "./local-date";

describe("localDateString", () => {
  afterEach(() => vi.useRealTimers());

  it("formats a moment as its local calendar day", () => {
    expect(localDateString(new Date(2026, 11, 15, 23, 30))).toBe("2026-12-15");
  });

  it("pads single-digit months and days", () => {
    expect(localDateString(new Date(2027, 0, 5))).toBe("2027-01-05");
  });

  it("defaults to today, in local time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 18, 0));
    expect(localDateString()).toBe("2026-12-15");
  });
});

describe("parseLocalDate", () => {
  it("gives local midnight at the start of the day", () => {
    const d = parseLocalDate("2026-12-15")!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 15, 0]);
  });

  it("gives the last millisecond of the day with endOfDay", () => {
    const d = parseLocalDate("2026-12-15", true)!;
    expect([d.getDate(), d.getHours(), d.getMinutes(), d.getMilliseconds()]).toEqual([
      15, 23, 59, 999,
    ]);
  });

  it("rejects malformed and impossible dates", () => {
    expect(parseLocalDate("2026-2-3")).toBeNull();
    expect(parseLocalDate("2027-02-30")).toBeNull();
    expect(parseLocalDate("")).toBeNull();
  });
});
