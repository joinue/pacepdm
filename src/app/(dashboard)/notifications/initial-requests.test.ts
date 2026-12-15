import { describe, it, expect } from "vitest";
import { initialNotificationsRequests, notificationsPageUrl } from "./initial-requests";

/** Pinned: a preload that differs from the fetch by one character is fetched twice. */
describe("notifications requests", () => {
  it("preloads the newest page", () => {
    expect(initialNotificationsRequests()).toEqual(["/api/notifications?limit=50"]);
  });

  it("asks for the page before a cursor when loading more", () => {
    expect(notificationsPageUrl("2026-12-01T10:00:00.000Z")).toBe(
      "/api/notifications?limit=50&before=2026-12-01T10%3A00%3A00.000Z"
    );
  });
});
