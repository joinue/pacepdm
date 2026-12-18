import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Anyone holding a link can ask for this, with no session. What it must
 * never do is serve a logo for a dead link, or one from another workspace.
 */

const state = vi.hoisted(() => ({ fake: null as unknown as FakeSupabase }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));

import { GET } from "./route";

const TOKEN = "vJk3nQ7pR2sT5uW8xY1zA4bC6dE9fG0h";
let ip = 0;

const get = () =>
  GET(
    new NextRequest(`http://localhost/api/public/share/${TOKEN}/logo`, {
      headers: { "x-forwarded-for": `10.1.0.${++ip % 250}` },
    }),
    { params: Promise.resolve({ token: TOKEN }) }
  );

function seed(token: Record<string, unknown>, logoKey: string | null) {
  state.fake = createFakeSupabase({
    share_tokens: [{ id: "tok-1", tenantId: "tenant-1", token: TOKEN, revokedAt: null, expiresAt: null, ...token }],
    tenants: [
      { id: "tenant-1", name: "Acme", logoKey },
      { id: "tenant-2", name: "Other", logoKey: "tenant-2/logo/logo-2000.webp" },
    ],
  });
  state.fake.objects.set("tenant-1/logo/logo-1000.webp", { size: 64, contentType: "image/webp" });
  state.fake.objects.set("tenant-2/logo/logo-2000.webp", { size: 64, contentType: "image/webp" });
}

beforeEach(() => seed({}, "tenant-1/logo/logo-1000.webp"));

describe("GET /api/public/share/[token]/logo", () => {
  it("serves the logo of the workspace that sent the link", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
  });

  it("serves nothing for a revoked link", async () => {
    seed({ revokedAt: "2026-01-01T00:00:00.000Z" }, "tenant-1/logo/logo-1000.webp");
    expect((await get()).status).toBe(404);
  });

  it("serves nothing when the workspace has no logo", async () => {
    seed({}, null);
    expect((await get()).status).toBe(404);
  });

  it("will not follow a key that points into another workspace", async () => {
    seed({}, "tenant-2/logo/logo-2000.webp");
    expect((await get()).status).toBe(404);
  });
});
