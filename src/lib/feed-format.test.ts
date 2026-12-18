import { describe, it, expect } from "vitest";
import { byDay, dayLabel, fileKind, fileSize, timeLabel } from "./feed-format";

/**
 * A feed is read for "what is new", so the times have to be right at a
 * glance: how long ago within a day, the date after that, and the posts kept
 * together under the day they were written.
 */

const now = new Date(2026, 11, 16, 14, 0, 0);
const at = (y: number, m: number, d: number, h = 9, min = 0) =>
  new Date(y, m - 1, d, h, min, 0).toISOString();

describe("timeLabel", () => {
  it("says how long ago within the last day", () => {
    expect(timeLabel(new Date(now.getTime() - 20_000).toISOString(), now)).toBe("now");
    expect(timeLabel(at(2026, 12, 16, 13, 35), now)).toBe("25m");
    expect(timeLabel(at(2026, 12, 16, 11, 0), now)).toBe("3h");
    expect(timeLabel(at(2026, 12, 15, 15, 0), now)).toBe("23h");
  });

  it("gives the date and the clock time once it is older than a day", () => {
    const label = timeLabel(at(2026, 12, 12, 7, 47), now);
    expect(label).toMatch(/12/);
    expect(label).toMatch(/7:47/);
    expect(label).not.toMatch(/2026/);
  });

  it("leaves the date off a post, which sits under its day's heading", () => {
    expect(timeLabel(at(2026, 12, 12, 7, 47), now, false)).toMatch(/^7:47/);
  });

  it("names the year for something from another year", () => {
    expect(timeLabel(at(2025, 3, 4), now)).toMatch(/2025/);
  });
});

describe("dayLabel and byDay", () => {
  it("calls today and yesterday by name", () => {
    expect(dayLabel(at(2026, 12, 16), now)).toBe("Today");
    expect(dayLabel(at(2026, 12, 15, 23, 30), now)).toBe("Yesterday");
    expect(dayLabel(at(2026, 12, 12), now)).not.toMatch(/Today|Yesterday/);
  });

  it("keeps a day's posts together, in the order they came", () => {
    const days = byDay(
      [
        { id: "a", createdAt: at(2026, 12, 16, 13) },
        { id: "b", createdAt: at(2026, 12, 16, 9) },
        { id: "c", createdAt: at(2026, 12, 15, 9) },
      ],
      now
    );
    expect(days.map((d) => [d.day, d.items.map((i) => i.id)])).toEqual([
      ["Today", ["a", "b"]],
      ["Yesterday", ["c"]],
    ]);
  });
});

describe("attachments", () => {
  it("gives a size a person can read, and nothing when it is unknown", () => {
    expect(fileSize(null)).toBe("");
    expect(fileSize(300)).toBe("1 KB");
    expect(fileSize(48_000)).toBe("47 KB");
    expect(fileSize(1_840_000)).toBe("1.8 MB");
  });

  it("tells a picture and a spreadsheet from a document by the name", () => {
    expect(fileKind("bracket.PNG")).toBe("image");
    expect(fileKind("crossref.xlsx")).toBe("sheet");
    expect(fileKind("manual.pdf")).toBe("document");
    expect(fileKind("README")).toBe("document");
  });
});

describe("on the reader's clock", () => {
  const phoenix = { timeZone: "America/Phoenix", locale: "en-US" };
  const utc = { timeZone: "UTC", locale: "en-US" };
  // Noon UTC on the 17th is 5 am in Phoenix.
  const now = new Date("2026-12-17T12:00:00Z");

  it("puts a post in the reader's day, not the machine's", () => {
    // 06:30 UTC on the 17th is 23:30 on the 16th in Phoenix.
    const iso = "2026-12-17T06:30:00Z";
    expect(dayLabel(iso, now, utc)).toBe("Today");
    expect(dayLabel(iso, now, phoenix)).toBe("Yesterday");
  });

  it("writes the clock time in the reader's zone", () => {
    const iso = "2026-12-15T19:00:00Z";
    expect(timeLabel(iso, now, false, phoenix)).toBe("12:00 PM");
    expect(timeLabel(iso, now, false, utc)).toBe("7:00 PM");
  });
});
