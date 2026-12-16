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
    auth: { getUser: async () => ({ data: { user } }) },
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
