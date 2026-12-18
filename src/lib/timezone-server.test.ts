import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  acceptLanguage: "",
  settings: {} as Record<string, unknown>,
  read: { data: null as unknown, error: null as unknown },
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
vi.mock("@/lib/tenant-db", () => ({
  createScopedDb: () => ({
    from: () => ({ select: () => ({ maybeSingle: async () => state.read }) }),
  }),
}));
vi.mock("@/lib/log", () => ({ log: { error: vi.fn(), warn: vi.fn() } }));

import { requestLocale, workspaceTimeZone } from "./timezone-server";

beforeEach(() => {
  state.acceptLanguage = "";
  state.settings = {};
  state.read = { data: null, error: null };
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
  it("prefers the workspace's own zone", async () => {
    state.settings = { timezone: "America/Phoenix" };
    expect(await workspaceTimeZone()).toBe("America/Phoenix");
  });

  it("falls back to reporting's old zone", async () => {
    state.read = { data: { timezone: "Europe/Kyiv" }, error: null };
    expect(await workspaceTimeZone()).toBe("Europe/Kyiv");
  });

  it("answers none rather than failing the page when that read fails", async () => {
    state.read = { data: null, error: { message: "boom" } };
    expect(await workspaceTimeZone()).toBeNull();
  });
});
