import { describe, it, expect } from "vitest";
import { DEFAULT_PREFERENCES, readPreferences, storedPreferences } from "./user-preferences";

/**
 * The column is jsonb, so it can hold anything: nothing at all on a row from
 * before a key existed, or a value some other build wrote. Reading it must
 * never throw and never pass on something the app does not understand.
 */
describe("readPreferences", () => {
  it("reads an empty or missing column as the defaults", () => {
    expect(readPreferences({})).toEqual(DEFAULT_PREFERENCES);
    expect(readPreferences(undefined)).toEqual(DEFAULT_PREFERENCES);
    expect(readPreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it("reads a chosen timezone, and an unknown one as Automatic", () => {
    expect(readPreferences({ timezone: "Asia/Kolkata" }).timezone).toBe("Asia/Kolkata");
    expect(readPreferences({ timezone: "Arizona time" }).timezone).toBeNull();
  });

  it("reads the muted types that are stored", () => {
    expect(readPreferences({ mutedInApp: ["changelog", "system"] })).toEqual({
      gettingStartedDismissed: false,
      gettingStartedSkipped: [],
      sectionsReviewed: false,
      mutedInApp: ["changelog", "system"],
      timezone: null,
      homeOrder: [],
      homeHidden: [],
    });
  });

  it("reads Home's order and hidden sections, dropping what it does not know", () => {
    const prefs = readPreferences({
      homeOrder: ["activity", "needs-you", "activity", "horoscope", 3],
      homeHidden: ["whats-new", "pick-up", "horoscope"],
    });
    expect(prefs.homeOrder).toEqual(["activity", "needs-you"]);
    // A set, read in the default order.
    expect(prefs.homeHidden).toEqual(["pick-up", "whats-new"]);
  });

  it("drops types it does not know, and repeats", () => {
    expect(
      readPreferences({ mutedInApp: ["system", "telepathy", "system", 7, null] }).mutedInApp
    ).toEqual(["system"]);
  });

  it("returns the types in the shared list's order, not the saved order", () => {
    expect(readPreferences({ mutedInApp: ["system", "approval"] }).mutedInApp).toEqual([
      "approval",
      "system",
    ]);
  });

  it("treats anything that is not an object as empty", () => {
    for (const junk of ["muted", 3, true, ["approval"], { mutedInApp: "approval" }]) {
      expect(readPreferences(junk)).toEqual(DEFAULT_PREFERENCES);
    }
  });
});

describe("storedPreferences", () => {
  it("keeps keys this build does not know, so a save does not erase them", () => {
    expect(storedPreferences({ mutedInApp: [], density: "compact" })).toEqual({
      mutedInApp: [],
      density: "compact",
    });
  });

  it("is empty for anything that is not an object", () => {
    expect(storedPreferences(["approval"])).toEqual({});
    expect(storedPreferences(null)).toEqual({});
  });
});
