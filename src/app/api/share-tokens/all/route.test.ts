import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The workspace's list of share links. A link could only be found from the
 * record it points at; this answers "what have we got out there". Each row
 * carries the public URL across every folder, so it takes an admin
 * permission, not the one that lets a person share what they can see.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const T = "tenant-1";
const admin = { id: "u-1", tenantId: T, role: { permissions: ["admin.settings"] } };
const sharer = { id: "u-2", tenantId: T, role: { permissions: ["share.create", "file.view"] } };

const list = (query = "") => GET(new NextRequest(`http://localhost/api/share-tokens/all${query}`));

const link = (over: Record<string, unknown>) => ({
  tenantId: T,
  token: `tok-${over.id}`,
  resourceType: "file",
  resourceId: "file-1",
  createdById: "u-2",
  createdAt: "2026-12-01T00:00:00.000Z",
  expiresAt: null,
  revokedAt: null,
  allowDownload: true,
  passwordHash: null,
  label: null,
  accessCount: 3,
  lastAccessedAt: null,
  includeWip: false,
  ...over,
});

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    tenant_users: [{ id: "u-2", tenantId: T, fullName: "Grace Hopper" }],
    files: [
      { id: "file-1", tenantId: T, name: "bracket.pdf", deletedAt: null },
      { id: "file-2", tenantId: T, name: "old.pdf", deletedAt: "2026-11-01T00:00:00.000Z" },
    ],
    boms: [{ id: "bom-1", tenantId: T, name: "Gearbox", revision: "B", deletedAt: null }],
    parts: [{ id: "part-1", tenantId: T, partNumber: "PN-1", name: "Housing", deletedAt: null }],
    releases: [{ id: "rel-1", tenantId: T, name: "R2026.02" }],
    share_tokens: [],
  });
});

describe("GET /api/share-tokens/all", () => {
  it("names what each link points at, who made it, and where it opens", async () => {
    state.fake.tables.share_tokens = [
      link({ id: "l-1", createdAt: "2026-12-04T00:00:00.000Z" }),
      link({
        id: "l-2",
        resourceType: "bom",
        resourceId: "bom-1",
        createdAt: "2026-12-03T00:00:00.000Z",
      }),
      link({
        id: "l-3",
        resourceType: "part",
        resourceId: "part-1",
        createdAt: "2026-12-02T00:00:00.000Z",
      }),
      link({
        id: "l-4",
        resourceType: "release",
        resourceId: "rel-1",
        createdAt: "2026-12-01T00:00:00.000Z",
      }),
    ];
    const { links, nextBefore } = await (await list()).json();
    expect(links.map((l: { resourceName: string }) => l.resourceName)).toEqual([
      "bracket.pdf",
      "Gearbox (Rev B)",
      "PN-1 Housing",
      "R2026.02",
    ]);
    expect(links.map((l: { resourceHref: string }) => l.resourceHref)).toEqual([
      "/vault?fileId=file-1",
      "/boms/bom-1",
      "/parts?partId=part-1",
      "/releases/rel-1",
    ]);
    expect(links[0]).toMatchObject({ createdByName: "Grace Hopper", status: "active" });
    expect(nextBefore).toBeNull();
  });

  it("lists working links by default, and the expired and revoked ones when asked", async () => {
    state.fake.tables.share_tokens = [
      link({ id: "live" }),
      link({ id: "later", expiresAt: "2099-01-01T00:00:00.000Z" }),
      link({ id: "expired", expiresAt: "2020-01-01T00:00:00.000Z" }),
      link({ id: "revoked", revokedAt: "2026-12-02T00:00:00.000Z" }),
    ];
    const active = (await (await list()).json()).links as { id: string }[];
    expect(active.map((l) => l.id).sort()).toEqual(["later", "live"]);

    const ended = (await (await list("?state=ended")).json()).links as {
      id: string;
      status: string;
    }[];
    expect(Object.fromEntries(ended.map((l) => [l.id, l.status]))).toEqual({
      expired: "expired",
      revoked: "revoked",
    });
  });

  it("keeps the name of a deleted file and drops its link", async () => {
    state.fake.tables.share_tokens = [link({ id: "l-1", resourceId: "file-2" })];
    const { links } = await (await list()).json();
    expect(links[0]).toMatchObject({ resourceName: "old.pdf", resourceHref: null });
  });

  it("never returns a password hash", async () => {
    state.fake.tables.share_tokens = [link({ id: "l-1", passwordHash: "salt:hash" })];
    const text = JSON.stringify(await (await list()).json());
    expect(text).not.toContain("salt:hash");
    expect(text).toContain('"hasPassword":true');
  });

  it("pages, and says where the next page starts", async () => {
    // Newest first, as the database returns them: the test double does not sort.
    state.fake.tables.share_tokens = Array.from({ length: 51 }, (_, i) => 50 - i).map((n) =>
      link({ id: `l-${n}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString() })
    );
    const first = await (await list()).json();
    expect(first.links).toHaveLength(50);
    expect(first.nextBefore).toBe(first.links[49].createdAt);

    const second = await (await list(`?before=${encodeURIComponent(first.nextBefore)}`)).json();
    expect(second.links.map((l: { id: string }) => l.id)).toEqual(["l-0"]);
    expect(second.nextBefore).toBeNull();
  });

  it("does not list another workspace's links", async () => {
    state.fake.tables.share_tokens = [link({ id: "theirs", tenantId: "tenant-2" })];
    expect((await (await list()).json()).links).toEqual([]);
  });

  /** Sharing what you can see is not a licence to read every link in the workspace. */
  it("403s someone who can create links but does not manage the workspace", async () => {
    state.user = sharer;
    expect((await list()).status).toBe(403);
  });
});
