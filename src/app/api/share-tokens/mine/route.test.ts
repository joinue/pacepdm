import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The caller's own share links, for the Shared page. The rules worth pinning:
 * only links the caller made, only with the permission that makes them, and
 * each working link says why it needs a look.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const loadLinkStandings = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
// What a link carries is read and tested in lib/share-link-standing.test.ts.
vi.mock("@/lib/share-link-standing", () => ({ loadLinkStandings }));

import { GET } from "./route";

const T = "tenant-1";
const DAY = 24 * 60 * 60 * 1000;
const V = "44444444-4444-4444-8444-444444444444";
const sharer = { id: "u-1", tenantId: T, role: { permissions: ["share.create"] } };
const viewer = { id: "u-2", tenantId: T, role: { permissions: ["file.view"] } };

const link = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: T,
  token: `tok-${id}`,
  resourceType: "file",
  resourceId: "f-1",
  createdById: "u-1",
  createdAt: new Date(Date.now() - DAY).toISOString(),
  expiresAt: null,
  revokedAt: null,
  allowDownload: true,
  passwordHash: null,
  label: null,
  accessCount: 1,
  lastAccessedAt: "2026-12-01T00:00:00.000Z",
  includeWip: false,
  ...over,
});

const list = (query = "") => GET(new NextRequest(`http://localhost/api/share-tokens/mine${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  state.user = sharer;
  state.fake = createFakeSupabase({
    share_tokens: [],
    files: [{ id: "f-1", tenantId: T, name: "bracket.pdf", deletedAt: null }],
    tenant_users: [{ id: "u-1", tenantId: T, fullName: "Ada Lovelace" }],
    vendors: [{ id: V, tenantId: T, name: "Acme Machining" }],
  });
  loadLinkStandings.mockResolvedValue(new Map());
});

describe("GET /api/share-tokens/mine", () => {
  it("lists only the links the caller made, in this workspace", async () => {
    state.fake.tables.share_tokens = [
      link("mine"),
      link("theirs", { createdById: "u-9" }),
      link("elsewhere", { tenantId: "tenant-2" }),
    ];
    const body = await (await list()).json();
    expect(body.links.map((l: { id: string }) => l.id)).toEqual(["mine"]);
    expect(body.links[0]).toMatchObject({ resourceName: "bracket.pdf", attention: [] });
  });

  it("says why a link needs a look, and counts them", async () => {
    state.fake.tables.share_tokens = [link("revised"), link("fine")];
    loadLinkStandings.mockResolvedValue(
      new Map([
        ["revised", { revisedAt: "2026-12-05T00:00:00", obsolete: false }],
        ["fine", { revisedAt: "2026-11-05T00:00:00", obsolete: false }],
      ])
    );
    const body = await (await list()).json();
    const byId = Object.fromEntries(
      body.links.map((l: { id: string; attention: string[] }) => [l.id, l.attention])
    );
    expect(byId).toEqual({ revised: ["revised"], fine: [] });
    expect(body.attentionCount).toBe(1);
  });

  it("leaves out ended links from the working list, and lists them on their own", async () => {
    state.fake.tables.share_tokens = [
      link("live"),
      link("revoked", { revokedAt: "2026-12-02T00:00:00.000Z" }),
      link("expired", { expiresAt: "2026-01-01T00:00:00.000Z" }),
    ];
    const active = await (await list()).json();
    expect(active.links.map((l: { id: string }) => l.id)).toEqual(["live"]);

    const ended = await (await list("?state=ended")).json();
    expect(ended.links.map((l: { id: string }) => l.id).sort()).toEqual(["expired", "revoked"]);
    // An ended link needs nothing: its attention is not worked out at all.
    expect(ended.links[0].attention).toBeUndefined();
  });

  it("names the supplier, and lists only one supplier's links when asked", async () => {
    state.fake.tables.share_tokens = [
      link("acme", { vendorId: V }),
      link("none"),
      link("acme-old", { vendorId: V, revokedAt: "2026-12-02T00:00:00.000Z" }),
    ];
    const all = await (await list()).json();
    expect(
      Object.fromEntries(
        all.links.map((l: { id: string; vendorName: string | null }) => [l.id, l.vendorName])
      )
    ).toEqual({ acme: "Acme Machining", none: null });

    const acme = await (await list(`?vendorId=${V}`)).json();
    expect(acme.links.map((l: { id: string }) => l.id)).toEqual(["acme"]);
    const ended = await (await list(`?state=ended&vendorId=${V}`)).json();
    expect(ended.links.map((l: { id: string }) => l.id)).toEqual(["acme-old"]);
  });

  it("403s a caller who cannot make share links", async () => {
    state.user = viewer;
    expect((await list()).status).toBe(403);
  });
});
