import { describe, it, expect, vi, afterEach } from "vitest";
import { missingEnv, publicEnv, serverEnv } from "./env";

afterEach(() => vi.unstubAllEnvs());

function withRequired() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
}

describe("required variables", () => {
  it("returns the value when it is set", () => {
    withRequired();
    expect(publicEnv.supabaseUrl).toBe("https://project.supabase.co");
    expect(publicEnv.supabaseAnonKey).toBe("anon-key");
    expect(serverEnv.supabaseServiceRoleKey).toBe("service-role-key");
  });

  /** The point of the module: the error says which variable, not "key is required". */
  it("throws naming the variable when it is missing", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(() => serverEnv.supabaseServiceRoleKey).toThrow(
      "Missing environment variable SUPABASE_SERVICE_ROLE_KEY"
    );
  });

  /** An unset variable in a hosting dashboard arrives as an empty string. */
  it("treats an empty string as missing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(() => publicEnv.supabaseUrl).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  /** Tests and per-request overrides set variables after this module loads. */
  it("reads the value at the moment it is asked for", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "first");
    expect(serverEnv.supabaseServiceRoleKey).toBe("first");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "second");
    expect(serverEnv.supabaseServiceRoleKey).toBe("second");
  });
});

describe("optional variables", () => {
  it("returns undefined, without throwing, when unset or empty", () => {
    vi.stubEnv("CRON_SECRET", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    vi.stubEnv("NEXT_PUBLIC_MARKETING_URL", "");

    expect(serverEnv.cronSecret).toBeUndefined();
    expect(serverEnv.resendApiKey).toBeUndefined();
    expect(serverEnv.emailFrom).toBeUndefined();
    expect(serverEnv.appUrl).toBeUndefined();
    expect(publicEnv.appUrl).toBeUndefined();
    expect(publicEnv.marketingUrl).toBeUndefined();
  });

  it("returns the value when set", () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example.com");
    expect(serverEnv.cronSecret).toBe("s3cret");
    expect(publicEnv.appUrl).toBe("https://app.example.com");
  });
});

describe("missingEnv", () => {
  it("is empty when the three Supabase values are set", () => {
    withRequired();
    vi.stubEnv("RESEND_API_KEY", "");
    expect(missingEnv()).toEqual([]);
  });

  it("lists every required variable that is absent, without throwing", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("RESEND_API_KEY", "");
    expect(missingEnv()).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
  });

  /** Email is optional, so its absence is not reported at all. */
  it("does not report email as missing when it is simply not configured", () => {
    withRequired();
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "");
    expect(missingEnv()).toEqual([]);
  });

  /** A key with no from-address sends nothing, and only a log line says so. */
  it("reports EMAIL_FROM once the Resend key is set without it", () => {
    withRequired();
    vi.stubEnv("RESEND_API_KEY", "re_123");
    vi.stubEnv("EMAIL_FROM", "");
    expect(missingEnv()).toEqual(["EMAIL_FROM"]);
  });
});
