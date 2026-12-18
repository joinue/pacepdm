import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

let user: { id: string } | null = null;

vi.mock("@/lib/env", () => ({
  publicEnv: {
    supabaseUrl: "https://db.example.test",
    supabaseAnonKey: "anon",
    appUrl: "https://app.example.test",
    marketingUrl: "https://example.test",
  },
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: user ? { claims: { sub: user.id } } : null }) },
  }),
}));

const { updateSession } = await import("./middleware");

function visit(url: string) {
  return updateSession(new NextRequest(url, { headers: { host: new URL(url).host } }));
}

describe("updateSession: paths the app does not have", () => {
  beforeEach(() => {
    user = null;
  });

  it("sends a signed-out visitor to an app section to sign in", async () => {
    const res = await visit("https://app.example.test/vault/123");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.example.test/login?next=%2Fvault%2F123");
  });

  it("lets a signed-out visitor to an unknown path through to the 404", async () => {
    const res = await visit("https://app.example.test/no-such-page");
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("serves the 404 on the marketing host instead of bouncing to the app", async () => {
    const res = await visit("https://example.test/no-such-page");
    expect(res.headers.get("location")).toBeNull();
  });

  it("still sends app and auth paths on the marketing host to the app", async () => {
    expect((await visit("https://example.test/boms")).headers.get("location")).toBe(
      "https://app.example.test/boms"
    );
    expect((await visit("https://example.test/login")).headers.get("location")).toBe(
      "https://app.example.test/login"
    );
  });
});

describe("updateSession: the admin subdomain", () => {
  beforeEach(() => {
    user = null;
  });

  it("asks a signed-out visitor to sign in on the admin host itself", async () => {
    const res = await visit("https://admin.example.test/");
    expect(res.headers.get("location")).toBe("https://admin.example.test/login?next=%2Fplatform");
    // The sign-in page is served there, not bounced to the app.
    expect((await visit("https://admin.example.test/login")).headers.get("location")).toBeNull();
  });

  it("shows the portal at the root once signed in", async () => {
    user = { id: "u1" };
    const res = await visit("https://admin.example.test/");
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://admin.example.test/platform");
  });

  it("sends the app's own pages back to the app", async () => {
    user = { id: "u1" };
    expect((await visit("https://admin.example.test/vault")).headers.get("location")).toBe(
      "https://app.example.test/vault"
    );
  });

  it("moves the portal off the app subdomain", async () => {
    user = { id: "u1" };
    expect((await visit("https://app.example.test/platform/bugs")).headers.get("location")).toBe(
      "https://admin.example.test/platform/bugs"
    );
  });
});

describe("updateSession: the signed-in marker for the public site", () => {
  beforeEach(() => {
    user = null;
  });

  it("leaves a marker on the parent domain while signed in to the app", async () => {
    user = { id: "u1" };
    const res = await visit("https://app.example.test/vault");
    const marker = res.cookies.get("pace_signed_in");
    expect(marker?.value).toBe("1");
    expect(marker?.domain).toBe("example.test");
  });

  it("clears the marker once signed out", async () => {
    const req = new NextRequest("https://app.example.test/login", {
      headers: { host: "app.example.test", cookie: "pace_signed_in=1" },
    });
    const marker = (await updateSession(req)).cookies.get("pace_signed_in");
    expect(marker?.value).toBe("");
    expect(marker?.maxAge).toBe(0);
  });

  it("never touches the marker on the public site, which cannot see the session", async () => {
    const res = await visit("https://example.test/");
    expect(res.cookies.get("pace_signed_in")).toBeUndefined();
  });
});
