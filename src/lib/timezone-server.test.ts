import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  acceptLanguage: "",
  settings: {} as Record<string, unknown>,
}));

vi.mock("react", async (importActual) => ({
  ...(await importActual<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "accept-language": state.acceptLanguage }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: async () => ({
    tenantId: "t1",
    preferences: {},
    tenant: { settings: state.settings },
  }),
}));

import { requestLocale, workspaceTimeZone } from "./timezone-server";

beforeEach(() => {
  state.acceptLanguage = "";
  state.settings = {};
});

describe("requestLocale", () => {
  it("skips a tag that is shaped right but invalid, instead of throwing", async () => {
    state.acceptLanguage = "en-US-US, fr;q=0.8";
    expect(await requestLocale()).toBe("fr");
  });

  it("falls back to en-US with no usable tag", async () => {
    state.acceptLanguage = "*";
    expect(await requestLocale()).toBe("en-US");
  });
});

describe("workspaceTimeZone", () => {
  it("is the workspace's own zone", async () => {
    state.settings = { timezone: "America/Phoenix" };
    expect(await workspaceTimeZone()).toBe("America/Phoenix");
  });

  it("has none when the workspace has not set one", async () => {
    expect(await workspaceTimeZone()).toBeNull();
  });
});
