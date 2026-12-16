import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Storage is not tenant-aware: the folder a key starts with is the only
 * thing between one workspace's faces and another's. This route is where a
 * name from the URL becomes a key, so these tests are about that and nothing
 * else: the folder is always the caller's own, and no name can climb out.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const get = (name: string) =>
  GET(new NextRequest(`http://localhost/api/avatars/${encodeURIComponent(name)}`), {
    params: Promise.resolve({ name }),
  });

beforeEach(() => {
  state.fake = createFakeSupabase();
  state.fake.objects.set("tenant-1/avatars/ana-1000.webp", { size: 64, contentType: "image/webp" });
  state.fake.objects.set("tenant-2/avatars/other-3000.webp", {
    size: 64,
    contentType: "image/webp",
  });
  state.user = { id: "raul", tenantId: "tenant-1", role: { permissions: [] as string[] } };
});

describe("GET /api/avatars/[name]", () => {
  it("serves a colleague's picture as WebP, cacheable for good by this browser only", async () => {
    const res = await get("ana-1000");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect((await res.arrayBuffer()).byteLength).toBe(64);
  });

  it("does not find another workspace's picture, even by its exact name", async () => {
    expect((await get("other-3000")).status).toBe(404);
  });

  it("refuses a name that tries to leave the folder", async () => {
    for (const name of [
      "../../tenant-2/avatars/other-3000",
      "..%2F..%2Ftenant-2%2Favatars%2Fother-3000",
      "tenant-2/avatars/other-3000",
      "other-3000.webp",
    ]) {
      expect((await get(name)).status, name).toBe(400);
    }
  });

  it("returns 404 for a picture that has been replaced or removed", async () => {
    expect((await get("ana-999")).status).toBe(404);
  });

  it("returns 401 when nobody is signed in", async () => {
    state.user = null;
    expect((await get("ana-1000")).status).toBe(401);
  });
});
