import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The list of who has a picture goes to every signed-in page, so the two
 * things to hold are that it names only the caller's workspace and that it
 * hands out addresses, never storage keys.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as Record<string, unknown> | null,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const get = () =>
  GET(new NextRequest("http://localhost/api/avatars"), { params: Promise.resolve({}) });

beforeEach(() => {
  state.fake = createFakeSupabase({
    tenant_users: [
      { id: "ana", tenantId: "tenant-1", avatarKey: "tenant-1/avatars/ana-1000.webp" },
      { id: "raul", tenantId: "tenant-1", avatarKey: null },
      // Left the workspace; their posts still show their face.
      {
        id: "gone",
        tenantId: "tenant-1",
        isActive: false,
        avatarKey: "tenant-1/avatars/gone-2000.webp",
      },
      { id: "other", tenantId: "tenant-2", avatarKey: "tenant-2/avatars/other-3000.webp" },
    ],
  });
  state.user = { id: "raul", tenantId: "tenant-1", role: { permissions: [] as string[] } };
});

describe("GET /api/avatars", () => {
  it("lists the people in the caller's workspace who have a picture, and nobody else", async () => {
    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      avatars: {
        ana: "/api/avatars/ana-1000",
        gone: "/api/avatars/gone-2000",
      },
    });
  });

  it("gives addresses, not storage keys", async () => {
    const body = JSON.stringify(await (await get()).json());
    expect(body).not.toContain("tenant-1/");
  });

  it("leaves out a row whose key is not a picture this app stored", async () => {
    state.fake.rows("tenant_users")[0].avatarKey = "tenant-1/files/drawing.pdf";

    const { avatars } = await (await get()).json();
    expect(Object.keys(avatars)).toEqual(["gone"]);
  });

  it("returns 401 when nobody is signed in", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });
});
