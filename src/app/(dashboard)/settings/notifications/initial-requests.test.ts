import { describe, it, expect } from "vitest";
import { initialNotificationSettingsRequests } from "./initial-requests";

/** Pinned: a preload that differs from the fetch by one character is fetched twice. */
describe("notification settings requests", () => {
  it("preloads the email preferences for everyone", () => {
    expect(initialNotificationSettingsRequests(false)).toEqual(["/api/profile/email-prefs"]);
  });

  it("adds the reminder pause for people who can see the project board", () => {
    expect(initialNotificationSettingsRequests(true)).toEqual([
      "/api/profile/email-prefs",
      "/api/profile/reminders",
    ]);
  });
});
