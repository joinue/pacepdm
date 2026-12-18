import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Changing a package. Every link to it shows what is in it now, so the rules
 * worth pinning are: adding to a package with working links asks for the same
 * acknowledgement a new link does, and deleting it revokes its links.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const packageItemFindings = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/folder-access-guards", () => ({ loadFile: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/folder-access", async (original) => {
  const actual = await original<typeof import("@/lib/folder-access")>();
  return { ...actual, getFolderAccessScope: async () => actual.openScope() };
});
// The check's own reads are tested in lib/share-check-server.test.ts.
vi.mock("@/lib/share-check-server", () => ({ packageItemFindings }));

import { DELETE, GET, PATCH } from "./route";
import { logAudit } from "@/lib/audit";

const T = "tenant-1";
const PKG = "11111111-1111-4111-8111-111111111111";
const params = { params: Promise.resolve({ packageId: PKG }) };
const sharer = { id: "u-1", tenantId: T, roleId: "r", role: { permissions: ["share.create"] } };

const patch = (body: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/share-packages/${PKG}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    params
  );
const warning = {
  key: "part:p2:obsolete",
  code: "obsolete",
  level: "confirm",
  message: "RVW-2: Obsolete.",
};

beforeEach(() => {
  vi.clearAllMocks();
  state.user = sharer;
  state.fake = createFakeSupabase({
    share_packages: [
      {
        id: PKG,
        tenantId: T,
        name: "RFQ",
        note: null,
        createdById: "u-1",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
        deletedAt: null,
      },
    ],
    share_package_items: [
      { id: "i1", tenantId: T, packageId: PKG, itemType: "part", itemId: "p1", position: 0 },
    ],
    share_tokens: [],
    parts: [
      { id: "p1", tenantId: T, partNumber: "RVW-1", name: "One", revision: "A", deletedAt: null },
      { id: "p2", tenantId: T, partNumber: "RVW-2", name: "Two", revision: "B", deletedAt: null },
    ],
    files: [],
    boms: [],
  });
  packageItemFindings.mockResolvedValue({ findings: [warning], shown: 1 });
});

describe("GET /api/share-packages/[packageId]", () => {
  it("lists what is in it, by name", async () => {
    const body = await (
      await GET(new NextRequest(`http://localhost/api/share-packages/${PKG}`), params)
    ).json();
    expect(body).toMatchObject({
      name: "RFQ",
      items: [
        { id: "i1", itemType: "part", name: "RVW-1 One", revision: "A", href: "/parts?partId=p1" },
      ],
      hiddenCount: 0,
    });
  });
});

describe("PATCH /api/share-packages/[packageId]", () => {
  it("adds without asking when no link reaches the package yet", async () => {
    const res = await patch({ add: [{ itemType: "part", itemId: "p2" }] });
    expect(res.status).toBe(200);
    expect(packageItemFindings).not.toHaveBeenCalled();
    expect(state.fake.tables.share_package_items.map((i) => [i.itemId, i.position])).toEqual([
      ["p1", 0],
      ["p2", 1],
    ]);
  });

  /** What is added reaches every supplier holding a working link at once. */
  it("asks for the warnings to be acknowledged when links are out, then adds", async () => {
    state.fake.tables.share_tokens = [
      {
        id: "l1",
        tenantId: T,
        resourceType: "package",
        resourceId: PKG,
        includeWip: false,
        revokedAt: null,
        expiresAt: null,
      },
    ];
    const refused = await patch({ add: [{ itemType: "part", itemId: "p2" }] });
    expect(refused.status).toBe(409);
    const body = await refused.json();
    expect(body.details).toMatchObject({ findings: [warning], activeLinks: 1 });
    expect(state.fake.tables.share_package_items).toHaveLength(1);

    const ok = await patch({
      add: [{ itemType: "part", itemId: "p2" }],
      acknowledged: [warning.key],
    });
    expect(ok.status).toBe(200);
    expect(state.fake.tables.share_package_items).toHaveLength(2);
  });

  it("takes an item out, renames, and audits the change", async () => {
    const res = await patch({ name: "Bracket RFQ", remove: ["i1"] });
    expect(res.status).toBe(200);
    expect(state.fake.tables.share_package_items).toEqual([]);
    expect(state.fake.tables.share_packages[0].name).toBe("Bracket RFQ");
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "share_package.update",
        details: expect.objectContaining({
          renamedFrom: "RFQ",
          removed: [{ type: "part", id: "p1" }],
        }),
      })
    );
  });

  it("404s another workspace's package", async () => {
    state.fake.tables.share_packages[0].tenantId = "tenant-2";
    expect((await patch({ name: "x" })).status).toBe(404);
  });
});

describe("DELETE /api/share-packages/[packageId]", () => {
  it("deletes the package and revokes its working links", async () => {
    state.fake.tables.share_tokens = [
      {
        id: "l1",
        tenantId: T,
        resourceType: "package",
        resourceId: PKG,
        includeWip: false,
        revokedAt: null,
        expiresAt: null,
      },
      {
        id: "other",
        tenantId: T,
        resourceType: "part",
        resourceId: "p1",
        includeWip: false,
        revokedAt: null,
        expiresAt: null,
      },
    ];
    const res = await DELETE(
      new NextRequest(`http://localhost/api/share-packages/${PKG}`, { method: "DELETE" }),
      params
    );
    expect(await res.json()).toEqual({ ok: true, linksRevoked: 1 });
    expect(state.fake.tables.share_packages[0].deletedAt).toBeTruthy();
    const revoked = Object.fromEntries(
      state.fake.tables.share_tokens.map((t) => [t.id, !!t.revokedAt])
    );
    expect(revoked).toEqual({ l1: true, other: false });
  });
});
