import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The login page asks whether an email should sign in with SSO. Only an
 * active domain mapping says yes, and the answer names the domain, never the
 * tenant.
 */

const state: { fake: FakeSupabase } = { fake: createFakeSupabase() };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));

import { POST } from "./route";

const resolve = (email: string) =>
  POST(
    new NextRequest("http://localhost/api/auth/sso/resolve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    })
  );

beforeEach(() => {
  state.fake = createFakeSupabase({
    tenant_sso_domains: [
      { domain: "acme.com", status: "active", tenantId: "t1" },
      { domain: "pending.io", status: "pending", tenantId: "t2" },
    ],
  });
});

describe("POST /api/auth/sso/resolve", () => {
  it("routes an email on an active SSO domain to SSO, naming only the domain", async () => {
    const body = await (await resolve("Pat@Acme.com")).json();
    expect(body).toEqual({ useSso: true, domain: "acme.com" });
  });

  it("sends a domain that is not active yet to the password form", async () => {
    expect(await (await resolve("x@pending.io")).json()).toEqual({ useSso: false });
  });

  it("sends an unknown domain to the password form", async () => {
    expect(await (await resolve("x@other.org")).json()).toEqual({ useSso: false });
  });

  it("refuses something that is not an email", async () => {
    expect((await resolve("not-an-email")).status).toBe(400);
  });
});
