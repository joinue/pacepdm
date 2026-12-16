import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const VENDOR_ID = "11111111-1111-4111-8111-111111111111";

const state = vi.hoisted(() => ({
  vendor: null as null | Record<string, unknown>,
  updates: [] as Record<string, unknown>[],
  uploads: [] as string[],
  removed: [] as string[],
}));

const client = vi.hoisted(() => ({
  from: () => {
    const chain: Record<string, (...a: unknown[]) => unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.maybeSingle = async () => ({ data: state.vendor, error: null });
    chain.update = (values: unknown) => {
      state.updates.push(values as Record<string, unknown>);
      const done = { eq: () => done, then: (r: (v: unknown) => void) => r({ error: null }) };
      return done;
    };
    return chain;
  },
  storage: {
    from: () => ({
      upload: async (key: string) => {
        state.uploads.push(key);
        return { error: null };
      },
      remove: async (keys: string[]) => {
        state.removed.push(...keys);
        return { error: null };
      },
      createSignedUrl: async () => ({
        data: { signedUrl: "https://signed/logo.png" },
        error: null,
      }),
    }),
  },
}));

const fetchLogo = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => client }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () =>
    Promise.resolve({
      id: "tu-1",
      tenantId: "tenant-1",
      fullName: "Pat",
      roleId: "r",
      role: { id: "r", name: "Engineer", permissions: ["file.edit"] },
    }),
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/log", () => ({ log: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/vendor-logo", () => ({ fetchVendorLogo: fetchLogo }));

import { POST } from "./route";
import { logAudit } from "@/lib/audit";

const call = () =>
  POST(
    new NextRequest(`http://localhost/api/vendors/${VENDOR_ID}/logo-from-website`, {
      method: "POST",
    }),
    {
      params: Promise.resolve({ vendorId: VENDOR_ID }),
    }
  );

beforeEach(() => {
  state.vendor = {
    id: VENDOR_ID,
    name: "Uline",
    website: "https://uline.com",
    thumbnailKey: "old/key.png",
  };
  state.updates.length = 0;
  state.uploads.length = 0;
  state.removed.length = 0;
  fetchLogo.mockReset();
  vi.mocked(logAudit).mockClear();
});

describe("POST /api/vendors/[vendorId]/logo-from-website", () => {
  it("stores the website's logo as the vendor's, replacing the old one, and audits where it came from", async () => {
    fetchLogo.mockResolvedValue({
      ok: true,
      png: Buffer.from("png"),
      source: "https://uline.com/apple-touch-icon.png",
      why: "app icon",
    });
    const res = await call();
    expect(res.status).toBe(200);
    expect(fetchLogo).toHaveBeenCalledWith("https://uline.com");
    expect(state.uploads[0]).toMatch(/vendors.*\.png$/);
    expect(state.updates[0].thumbnailKey).toBe(state.uploads[0]);
    expect(state.removed).toContain("old/key.png");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "vendor.thumbnail.update",
        details: expect.objectContaining({ source: "https://uline.com/apple-touch-icon.png" }),
      })
    );
  });

  it("says why when the website offers nothing usable, and changes nothing", async () => {
    fetchLogo.mockResolvedValue({ ok: false, reason: "The website declares no icon" });
    const res = await call();
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("The website declares no icon");
    expect(state.uploads).toHaveLength(0);
    expect(state.updates).toHaveLength(0);
  });

  it("refuses a vendor with no website", async () => {
    state.vendor = { ...state.vendor, website: null };
    const res = await call();
    expect(res.status).toBe(422);
    expect(fetchLogo).not.toHaveBeenCalled();
  });
});
