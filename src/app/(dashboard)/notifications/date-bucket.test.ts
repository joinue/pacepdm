import { describe, expect, it } from "vitest";
import { dateBucket } from "./notifications-view";

describe("dateBucket — notification groups on the reader's clock", () => {
  // Noon UTC on the 17th is 5 am in Phoenix and 1 am on the 18th in Auckland.
  const now = new Date("2026-12-17T12:00:00Z");

  it("groups by the reader's calendar day", () => {
    // 06:30 UTC on the 17th: still the 16th in Phoenix.
    const iso = "2026-12-17T06:30:00Z";
    expect(dateBucket(iso, "UTC", "en-US", now)).toBe("Today");
    expect(dateBucket(iso, "America/Phoenix", "en-US", now)).toBe("Yesterday");
    // 19:30 on the 17th in Auckland, where it is already the 18th.
    expect(dateBucket(iso, "Pacific/Auckland", "en-US", now)).toBe("Yesterday");
    expect(dateBucket("2026-12-14T12:00:00Z", "UTC", "en-US", now)).toBe("Earlier this week");
  });

  it("names older ones by month, in the reader's zone", () => {
    // 05:00 UTC on 1 December is still November in Phoenix.
    expect(dateBucket("2026-12-01T05:00:00Z", "America/Phoenix", "en-US", now)).toBe(
      "November 2026"
    );
    expect(dateBucket("2026-12-01T05:00:00Z", "UTC", "en-US", now)).toBe("December 2026");
  });
});
