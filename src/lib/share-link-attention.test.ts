import { describe, it, expect } from "vitest";
import { attentionReasons, revisedSinceOpened } from "./share-link-attention";

/**
 * Which links a sender is asked to look at. The rule worth pinning is that
 * "revised" is measured against the last time the link was opened: a link
 * nobody has opened has handed nothing out, and a stored time without a zone
 * is UTC.
 */

const NOW = Date.parse("2026-12-18T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();

const link = (over: Partial<Parameters<typeof attentionReasons>[0]> = {}) => ({
  status: "active" as const,
  createdAt: iso(NOW - 2 * DAY),
  expiresAt: null,
  accessCount: 1,
  lastAccessedAt: "2026-12-10T00:00:00+00:00",
  ...over,
});
const quiet = { revisedAt: null, obsolete: false };

describe("revisedSinceOpened", () => {
  it("is true only for a release after the last open", () => {
    expect(revisedSinceOpened("2026-12-11T00:00:00", "2026-12-10T00:00:00+00:00")).toBe(true);
    expect(revisedSinceOpened("2026-12-09T00:00:00", "2026-12-10T00:00:00+00:00")).toBe(false);
  });

  it("reads a time with no zone as UTC", () => {
    // 09:00 UTC is after 08:00 UTC, whatever zone the test runs in.
    expect(revisedSinceOpened("2026-12-10T09:00:00", "2026-12-10T08:00:00+00:00")).toBe(true);
    expect(revisedSinceOpened("2026-12-10T07:00:00", "2026-12-10T08:00:00+00:00")).toBe(false);
  });

  it("is false for a link never opened, or a release with no date", () => {
    expect(revisedSinceOpened("2026-12-11T00:00:00", null)).toBe(false);
    expect(revisedSinceOpened(null, "2026-12-10T00:00:00+00:00")).toBe(false);
  });
});

describe("attentionReasons", () => {
  it("has nothing to say about a link opened since its last release", () => {
    expect(
      attentionReasons(link(), { revisedAt: "2026-12-01T00:00:00", obsolete: false }, NOW)
    ).toEqual([]);
  });

  it("flags a link revised since it was last opened", () => {
    expect(
      attentionReasons(link(), { revisedAt: "2026-12-15T00:00:00", obsolete: false }, NOW)
    ).toEqual(["revised"]);
  });

  it("flags a link that carries something obsolete", () => {
    expect(attentionReasons(link(), { revisedAt: null, obsolete: true }, NOW)).toEqual([
      "obsolete",
    ]);
  });

  it("flags a link nobody has opened a week after it was made, and not before", () => {
    const unopened = { accessCount: 0, lastAccessedAt: null };
    expect(
      attentionReasons(link({ ...unopened, createdAt: iso(NOW - 8 * DAY) }), quiet, NOW)
    ).toEqual(["never-opened"]);
    expect(
      attentionReasons(link({ ...unopened, createdAt: iso(NOW - 6 * DAY) }), quiet, NOW)
    ).toEqual([]);
  });

  it("flags a link in its last week, and not one already past", () => {
    expect(attentionReasons(link({ expiresAt: iso(NOW + 3 * DAY) }), quiet, NOW)).toEqual([
      "expiring",
    ]);
    expect(attentionReasons(link({ expiresAt: iso(NOW + 10 * DAY) }), quiet, NOW)).toEqual([]);
  });

  it("says nothing about a link that has ended", () => {
    expect(
      attentionReasons(
        link({ status: "revoked" }),
        { revisedAt: "2026-12-15T00:00:00", obsolete: true },
        NOW
      )
    ).toEqual([]);
  });

  it("lists every reason that applies, most pressing first", () => {
    expect(
      attentionReasons(
        link({ expiresAt: iso(NOW + DAY) }),
        { revisedAt: "2026-12-15T00:00:00", obsolete: true },
        NOW
      )
    ).toEqual(["revised", "obsolete", "expiring"]);
  });
});
