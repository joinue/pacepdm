import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));
vi.mock("@/lib/db", () => ({ getServiceClient: vi.fn() }));

import { callerFromClaims } from "./auth";
import { ssoProviderIds } from "./sso-jit";

/**
 * The caller is read from verified session-token claims, not fetched from the
 * Auth server. These pin the mapping every page, route and SSO sign-in reads.
 */
describe("callerFromClaims", () => {
  it("is nobody without a verified token or a subject", () => {
    expect(callerFromClaims(null)).toBeNull();
    expect(callerFromClaims(undefined)).toBeNull();
    expect(callerFromClaims({ sub: "" } as never)).toBeNull();
  });

  it("carries the id, email and metadata under the names callers read", () => {
    const caller = callerFromClaims({
      sub: "auth-1",
      email: "ana@example.com",
      user_metadata: { full_name: "Ana" },
      app_metadata: { provider: "email", providers: ["email"] },
    } as never);
    expect(caller).toEqual({
      id: "auth-1",
      email: "ana@example.com",
      user_metadata: { full_name: "Ana" },
      app_metadata: { provider: "email", providers: ["email"] },
    });
  });

  it("leaves email unset when the token has none, so a check for it fails", () => {
    expect(callerFromClaims({ sub: "auth-1", email: "" } as never)?.email).toBeUndefined();
  });

  it("keeps the SSO provider the token names, for just-in-time sign-up", () => {
    const caller = callerFromClaims({
      sub: "auth-1",
      app_metadata: { provider: "sso:abc", providers: ["sso:abc"] },
    } as never);
    expect(ssoProviderIds(caller!)).toEqual(["abc"]);
  });
});
