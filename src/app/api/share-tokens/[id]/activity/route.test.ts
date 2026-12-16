import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * A share link's activity carries guests' IP addresses and user agents. The
 * creator of the link may read it; anyone else needs share.create; and a link
 * in another tenant is a 404, not a 403 a prober could learn from.
 */

const state: { fake: FakeSupabase; user: unknown } = {
  fake: createFakeSupabase(),
  user: null,
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const T = "tenant-1";
const LINK = "11111111-1111-4111-8111-111111111111";
const THEIR_LINK = "22222222-2222-4222-8222-222222222222";

const creator = { id: "u-creator", tenantId: T, role: { permissions: ["file.view"] } };
const manager = { id: "u-manager", tenantId: T, role: { permissions: ["share.create"] } };
const bystander = { id: "u-other", tenantId: T, role: { permissions: ["file.view"] } };

const activity = (id = LINK, qs = "") =>
  GET(new NextRequest(`http://localhost/api/share-tokens/${id}/activity${qs}`), {
    params: Promise.resolve({ id }),
  });

const hit = (n: number, tokenId = LINK, tenantId = T) => ({
  id: `a-${tokenId}-${n}`,
  tenantId,
  tokenId,
  resourceType: "file",
  resourceId: "f-1",
  action: "view-content",
  success: true,
  failureReason: null,
  fileId: null,
  ipAddress: "203.0.113.9",
  userAgent: "Mozilla/5.0",
  createdAt: `2026-12-${String(10 + n).padStart(2, "0")}T00:00:00.000Z`,
});

beforeEach(() => {
  state.fake = createFakeSupabase({
    share_tokens: [
      { id: LINK, tenantId: T, createdById: creator.id, resourceType: "file", resourceId: "f-1" },
      { id: THEIR_LINK, tenantId: "tenant-OTHER", createdById: "x", resourceType: "file" },
    ],
    share_token_access: [hit(1), hit(2), hit(3), hit(1, THEIR_LINK, "tenant-OTHER")],
    files: [],
  });
});

describe("GET /api/share-tokens/[id]/activity", () => {
  it("lets the link's creator read its activity without share.create", async () => {
    state.user = creator;
    const res = await activity();
    expect(res.status).toBe(200);
    expect((await res.json()).rows).toHaveLength(3);
  });

  it("lets a holder of share.create read any link's activity", async () => {
    state.user = manager;
    expect((await activity()).status).toBe(200);
  });

  it("403s anyone else", async () => {
    state.user = bystander;
    expect((await activity()).status).toBe(403);
  });

  it("404s a link in another tenant", async () => {
    state.user = manager;
    expect((await activity(THEIR_LINK)).status).toBe(404);
  });

  // Ordering is the database's job and the fake does not sort; this pins
  // the cursor contract only.
  it("hands back a cursor only when the page was full", async () => {
    state.user = manager;
    const full = await (await activity(LINK, "?limit=2")).json();
    expect(full.rows).toHaveLength(2);
    expect(full.nextBefore).toBe(full.rows[1].createdAt);
    const short = await (await activity(LINK, "?limit=5")).json();
    expect(short.rows).toHaveLength(3);
    expect(short.nextBefore).toBeNull();
  });

  it("400s a page size over the cap", async () => {
    state.user = manager;
    expect((await activity(LINK, "?limit=500")).status).toBe(400);
  });
});
