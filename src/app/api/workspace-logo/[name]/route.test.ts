import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Storage is not tenant-aware: the folder a key starts with is the only
 * thing between one workspace's logo and another's. These tests pin that the
 * folder is always the caller's own, and that no name can climb out of it.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const get = (name: string) =>
  GET(new NextRequest(`http://localhost/api/workspace-logo/${encodeURIComponent(name)}`), {
    params: Promise.resolve({ name }),
  });

beforeEach(() => {
  state.fake = createFakeSupabase();
  state.fake.objects.set("tenant-1/logo/logo-1000.webp", { size: 64, contentType: "image/webp" });
  state.fake.objects.set("tenant-2/logo/logo-3000.webp", { size: 64, contentType: "image/webp" });
  state.user = { id: "raul", tenantId: "tenant-1", role: { permissions: [] as string[] } };
});

describe("GET /api/workspace-logo/[name]", () => {
  it("serves the workspace's logo to any member, cacheable for good by this browser only", async () => {
    const res = await get("logo-1000");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
  });

  it("does not find another workspace's logo, even by its exact name", async () => {
    expect((await get("logo-3000")).status).toBe(404);
  });

  it("refuses a name that tries to leave the folder", async () => {
    for (const name of [
      "../../tenant-2/logo/logo-3000",
      "tenant-2/logo/logo-3000",
      "logo-1000.webp",
    ]) {
      expect((await get(name)).status, name).toBe(400);
    }
  });

  it("returns 401 when nobody is signed in", async () => {
    state.user = null;
    expect((await get("logo-1000")).status).toBe(401);
  });
});
