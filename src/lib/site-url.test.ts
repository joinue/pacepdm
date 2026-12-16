import { afterEach, describe, expect, it, vi } from "vitest";
import { siteOrigin } from "./site-url";

describe("siteOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses the marketing URL when one is set", () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETING_URL", "https://example.com/");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.pacepdm.com");
    expect(siteOrigin()).toBe("https://example.com");
  });

  it("takes app. off the app's origin otherwise", () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETING_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.pacepdm.com");
    expect(siteOrigin()).toBe("https://pacepdm.com");
  });

  it("falls back to the production address", () => {
    vi.stubEnv("NEXT_PUBLIC_MARKETING_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    expect(siteOrigin()).toBe("https://pacepdm.com");
  });
});
