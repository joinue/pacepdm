import { describe, it, expect } from "vitest";
import { shareLinkStatus } from "./share-link-status";

const NOW = Date.parse("2026-12-16T12:00:00.000Z");

describe("shareLinkStatus", () => {
  it("is active with no expiry", () => {
    expect(shareLinkStatus({ revokedAt: null, expiresAt: null }, NOW)).toBe("active");
  });

  it("is active until its expiry", () => {
    expect(shareLinkStatus({ revokedAt: null, expiresAt: "2026-12-17T00:00:00.000Z" }, NOW)).toBe(
      "active"
    );
  });

  it("is expired from its expiry on", () => {
    expect(shareLinkStatus({ revokedAt: null, expiresAt: "2026-12-16T12:00:00.000Z" }, NOW)).toBe(
      "expired"
    );
    expect(shareLinkStatus({ revokedAt: null, expiresAt: "2026-01-01T00:00:00.000Z" }, NOW)).toBe(
      "expired"
    );
  });

  it("is revoked whatever its expiry says", () => {
    expect(
      shareLinkStatus(
        { revokedAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z" },
        NOW
      )
    ).toBe("revoked");
  });
});
