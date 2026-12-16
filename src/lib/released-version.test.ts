import { describe, it, expect } from "vitest";
import {
  pickSharedFileVersion,
  releaseStanding,
  releasedVersionInfo,
  releasedVersionOf,
} from "./released-version";

/**
 * A file released as version 3 and then reopened, with version 4 checked in:
 * the case the product review found the app could not answer. Everything that
 * asks "which version do I build from" goes through this module.
 */
const reopened = { currentVersion: 4, lifecycleState: "WIP", releasedVersion: 3 };

describe("releasedVersionOf", () => {
  it("is the recorded released version, whatever has been checked in since", () => {
    expect(releasedVersionOf(reopened)).toBe(3);
  });

  it("is null for a file that has never been released", () => {
    expect(
      releasedVersionOf({ currentVersion: 2, lifecycleState: "WIP", releasedVersion: null })
    ).toBe(null);
  });

  it("falls back to the lifecycle state before migration 074 adds the column", () => {
    expect(releasedVersionOf({ currentVersion: 4, lifecycleState: "Released" })).toBe(4);
    expect(releasedVersionOf({ currentVersion: 4, lifecycleState: "WIP" })).toBe(null);
  });
});

describe("pickSharedFileVersion", () => {
  it("gives a released-only reader the released version, not the latest check-in", () => {
    expect(pickSharedFileVersion(reopened, false)).toEqual({ version: 3, isPreliminary: false });
  });

  it("gives a reader that opted into work in progress the latest, flagged", () => {
    expect(pickSharedFileVersion(reopened, true)).toEqual({ version: 4, isPreliminary: true });
  });
});

describe("releaseStanding", () => {
  it("is released while the current version is the released one", () => {
    expect(
      releaseStanding({ currentVersion: 3, lifecycleState: "Released", releasedVersion: 3 })
    ).toEqual({ kind: "released", releasedVersion: 3 });
  });

  it("is in work, with the released version behind it, once reopened", () => {
    expect(releaseStanding(reopened)).toEqual({
      kind: "in-work",
      releasedVersion: 3,
      currentVersion: 4,
    });
  });

  /** Reopened with nothing checked in: the bytes on screen are still the released ones. */
  it("is in work straight after a reopen, before any check-in", () => {
    expect(
      releaseStanding({ currentVersion: 3, lifecycleState: "WIP", releasedVersion: 3 })
    ).toEqual({ kind: "in-work", releasedVersion: 3, currentVersion: 3 });
  });

  it("is in work while a new revision waits in review", () => {
    expect(
      releaseStanding({ currentVersion: 4, lifecycleState: "In Review", releasedVersion: 3 })
    ).toMatchObject({ kind: "in-work", releasedVersion: 3 });
  });

  it("is never-released for a file with nothing to build from", () => {
    expect(
      releaseStanding({ currentVersion: 1, lifecycleState: "WIP", releasedVersion: null })
    ).toEqual({ kind: "never-released" });
  });

  it("is obsolete whatever was released before", () => {
    expect(
      releaseStanding({ currentVersion: 3, lifecycleState: "Obsolete", releasedVersion: 3 })
    ).toEqual({ kind: "obsolete", releasedVersion: 3 });
  });
});

describe("releasedVersionInfo", () => {
  // R2 and Z are the values naive arithmetic gets wrong; the letter comes from
  // the version row, never from adding one to anything.
  const versions = [
    { version: 4, revision: "Z", createdAt: "2026-12-10T00:00:00Z" },
    { version: 3, revision: "R2", createdAt: "2026-11-02T00:00:00Z" },
    { version: 2, revision: "R1", createdAt: "2026-10-01T00:00:00Z" },
  ];

  it("reads the letter of the released version's own row, not the file's current letter", () => {
    expect(releasedVersionInfo(reopened, versions)).toEqual({
      version: 3,
      revision: "R2",
      checkedInAt: "2026-11-02T00:00:00Z",
      releasedAt: null,
    });
  });

  it("is null for a file that was never released", () => {
    expect(
      releasedVersionInfo(
        { currentVersion: 4, lifecycleState: "WIP", releasedVersion: null },
        versions
      )
    ).toBeNull();
  });

  it("still names the version when its row is missing from the list", () => {
    expect(releasedVersionInfo({ ...reopened, releasedVersion: 1 }, versions)).toEqual({
      version: 1,
      revision: null,
      checkedInAt: null,
      releasedAt: null,
    });
  });

  /**
   * The release date is the recorded one (migration 076) or nothing. The
   * check-in date is when the bytes were uploaded, which can be weeks before
   * anyone approved them.
   */
  it("carries the recorded release date, and never borrows the check-in date", () => {
    expect(
      releasedVersionInfo({ ...reopened, releasedAt: "2026-11-20T09:00:00Z" }, versions)
    ).toMatchObject({ checkedInAt: "2026-11-02T00:00:00Z", releasedAt: "2026-11-20T09:00:00Z" });
    expect(releasedVersionInfo(reopened, versions)!.releasedAt).toBeNull();
  });
});
