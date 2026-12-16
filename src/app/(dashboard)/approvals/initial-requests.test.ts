import { describe, it, expect } from "vitest";
import { initialApprovalsRequests } from "./initial-requests";

/** Pinned: a preload that differs from the fetch by one character is fetched twice. */
describe("approvals requests", () => {
  it("preloads both tabs' lists, and the ECOs decided directly", () => {
    expect(initialApprovalsRequests()).toEqual([
      "/api/approvals",
      "/api/approvals/requests",
      "/api/ecos/awaiting-decision",
    ]);
  });
});
