import { beforeEach, describe, expect, it, vi } from "vitest";

// The portal's tab titles must not tell a refused visitor what is there.

const session = vi.hoisted(() => ({ email: null as string | null }));

vi.mock("@/lib/auth", () => ({
  getSession: async () => (session.email ? { email: session.email } : null),
}));
vi.mock("@/lib/env", () => ({
  serverEnv: { operatorEmails: ["owner@example.com"] },
}));
// cache() is per request in Next; here every call should resolve afresh.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));

import { NOT_FOUND_TITLE, platformPageMetadata } from "./platform-admin";

const helpTitle = platformPageMetadata("Help feedback");

beforeEach(() => {
  session.email = null;
});

describe("platformPageMetadata", () => {
  it("gives a platform admin the page's own title", async () => {
    session.email = "Owner@Example.com";
    expect(await helpTitle()).toEqual({ title: "Help feedback" });
  });

  it("gives anyone else the plain 404 title", async () => {
    session.email = "someone@example.com";
    expect(await helpTitle()).toEqual({ title: { absolute: NOT_FOUND_TITLE } });
  });

  it("gives a signed-out visitor the plain 404 title", async () => {
    expect(await helpTitle()).toEqual({ title: { absolute: NOT_FOUND_TITLE } });
  });
});
