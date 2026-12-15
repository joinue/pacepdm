import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { createClient } = vi.hoisted(() => ({
  createClient: vi.fn((url: string, key: string, options: unknown) => ({ url, key, options })),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient }));

/** A fresh copy of the module, so each test starts with no client created. */
async function loadDb() {
  vi.resetModules();
  return import("./db");
}

beforeEach(() => {
  createClient.mockClear();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
});

afterEach(() => vi.unstubAllEnvs());

describe("getServiceClient", () => {
  /**
   * It used to build a client per call. Outside a browser every supabase-js
   * client starts a 30-second refresh timer that never stops, so a warm
   * server instance collected one for every call it had served.
   */
  it("creates the client once and hands the same one back", async () => {
    const { getServiceClient } = await loadDb();

    const first = getServiceClient();
    const second = getServiceClient();

    expect(second).toBe(first);
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it("turns off the refresh timer and session storage a service client has no use for", async () => {
    const { getServiceClient } = await loadDb();
    getServiceClient();
    expect(createClient).toHaveBeenCalledWith("https://project.supabase.co", "service-role-key", {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  });

  it("does not create anything until it is first asked for", async () => {
    await loadDb();
    expect(createClient).not.toHaveBeenCalled();
  });

  it("names the variable when the service key is missing", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const { getServiceClient } = await loadDb();
    expect(() => getServiceClient()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
    expect(createClient).not.toHaveBeenCalled();
  });

  it("tries again after a failed first call, once the variable is there", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const { getServiceClient } = await loadDb();
    expect(() => getServiceClient()).toThrow();

    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
    expect(getServiceClient()).toMatchObject({ key: "service-role-key" });
  });
});
