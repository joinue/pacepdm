import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Checking a password means signing in, so the things worth a test are that
 * it never touches the caller's own session, that it cleans up after itself,
 * and that a check Supabase could not run is never read as an answer.
 */

const supabase = vi.hoisted(() => ({
  createClient: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({ createClient: supabase.createClient }));
vi.mock("@/lib/env", () => ({
  publicEnv: { supabaseUrl: "http://supabase.test", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn(), error: vi.fn() } }));

import { checkPassword } from "./verify-password";
import { log } from "@/lib/log";

beforeEach(() => {
  supabase.signInWithPassword.mockReset().mockResolvedValue({ data: {}, error: null });
  supabase.signOut.mockReset().mockResolvedValue({ error: null });
  supabase.createClient.mockReset().mockReturnValue({
    auth: { signInWithPassword: supabase.signInWithPassword, signOut: supabase.signOut },
  });
  vi.mocked(log.warn).mockClear();
});

describe("checkPassword", () => {
  it("signs in on a client that keeps no session, then ends the one it opened", async () => {
    expect(await checkPassword("pat@example.com", "right-one")).toBe("correct");

    expect(supabase.createClient).toHaveBeenCalledWith("http://supabase.test", "anon", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    expect(supabase.signInWithPassword).toHaveBeenCalledWith({
      email: "pat@example.com",
      password: "right-one",
    });
    expect(supabase.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("says wrong when Supabase refuses the password, and opens nothing to clean up", async () => {
    supabase.signInWithPassword.mockResolvedValue({
      data: {},
      error: { status: 400, code: "invalid_credentials", message: "Invalid login credentials" },
    });

    expect(await checkPassword("pat@example.com", "nope")).toBe("wrong");
    expect(supabase.signOut).not.toHaveBeenCalled();
  });

  it("says throttled, not wrong, when Supabase will not try", async () => {
    supabase.signInWithPassword.mockResolvedValue({
      data: {},
      error: { status: 429, message: "Request rate limit reached" },
    });

    expect(await checkPassword("pat@example.com", "right-one")).toBe("throttled");
  });

  it("throws when the check itself failed", async () => {
    const outage = { status: 503, message: "upstream unavailable" };
    supabase.signInWithPassword.mockResolvedValue({ data: {}, error: outage });

    await expect(checkPassword("pat@example.com", "right-one")).rejects.toBe(outage);
  });

  it("still answers correct when ending the checking session fails", async () => {
    supabase.signOut.mockResolvedValue({ error: { message: "network" } });

    expect(await checkPassword("pat@example.com", "right-one")).toBe("correct");
    expect(log.warn).toHaveBeenCalled();
  });
});
