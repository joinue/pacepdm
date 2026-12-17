import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const resetPasswordForEmail = vi.fn();

vi.mock("@/lib/env", () => ({
  publicEnv: { supabaseUrl: "https://db.example.test", supabaseAnonKey: "anon" },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { resetPasswordForEmail } }),
}));
vi.mock("@/lib/app-url", () => ({ requestOrigin: () => "https://app.example.test" }));
vi.mock("@/lib/log", () => ({ log: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const { POST } = await import("./route");

function post(body: unknown) {
  return POST(
    new NextRequest("https://app.example.test/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    })
  );
}

describe("POST /api/auth/forgot-password", () => {
  beforeEach(() => resetPasswordForEmail.mockReset());

  it("sends a link that lands on the reset page, for the address as typed", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: null });
    const res = await post({ email: "  Pat@Example.com " });
    expect(res.status).toBe(200);
    expect(resetPasswordForEmail).toHaveBeenCalledWith("pat@example.com", {
      redirectTo: "https://app.example.test/auth/confirm?next=/reset-password",
    });
  });

  it("asks someone who asked too often to wait", async () => {
    resetPasswordForEmail.mockResolvedValue({
      error: { status: 429, code: "over_email_send_rate_limit", message: "rate limit" },
    });
    const res = await post({ email: "pat@example.com" });
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/Too many reset requests/);
  });

  it("never shows Supabase's own text for anything else", async () => {
    resetPasswordForEmail.mockResolvedValue({
      error: { status: 500, message: "Error sending recovery email: smtp 550" },
    });
    const res = await post({ email: "pat@example.com" });
    expect(res.status).toBe(500);
    const { error } = await res.json();
    expect(error).not.toMatch(/smtp/);
    expect(error).toMatch(/could not send the reset email/);
  });

  it("refuses something that is not an email", async () => {
    expect((await post({ email: "nope" })).status).toBe(400);
  });
});
