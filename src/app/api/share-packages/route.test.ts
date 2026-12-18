import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Making and listing share packages. What matters: only someone who can share
 * makes one, every item is checked to be the caller's to share before it is
 * stored (the item columns have no foreign key), and a retried create makes
 * one package.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const loadFile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/folder-access-guards", () => ({ loadFile }));

import { GET, POST } from "./route";
import { logAudit } from "@/lib/audit";
import { notFound } from "@/lib/api-route";

const T = "tenant-1";
const sharer = { id: "u-1", tenantId: T, role: { permissions: ["share.create"] } };
const viewer = { id: "u-2", tenantId: T, role: { permissions: ["file.view"] } };

const create = (body: unknown, key?: string) =>
  POST(
    new NextRequest("http://localhost/api/share-packages", {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
      body: JSON.stringify(body),
    })
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.user = sharer;
  state.fake = createFakeSupabase({
    share_packages: [],
    share_package_items: [],
    share_tokens: [],
    parts: [
      { id: "p1", tenantId: T, partNumber: "RVW-1001", deletedAt: null },
      { id: "p-foreign", tenantId: "tenant-2", partNumber: "X", deletedAt: null },
    ],
    boms: [],
    tenant_users: [{ id: "u-1", tenantId: T, fullName: "Ada Lovelace" }],
  });
  loadFile.mockResolvedValue({ id: "f1" });
});

describe("POST /api/share-packages", () => {
  it("makes a package with its items, in the order given, and audits it", async () => {
    const res = await create({
      name: "Bracket RFQ",
      items: [
        { itemType: "part", itemId: "p1" },
        { itemType: "file", itemId: "f1" },
        { itemType: "part", itemId: "p1" },
      ],
    });
    expect(res.status).toBe(200);
    const pkg = await res.json();
    expect(state.fake.tables.share_packages[0]).toMatchObject({
      id: pkg.id,
      tenantId: T,
      name: "Bracket RFQ",
      createdById: "u-1",
    });
    // The repeat is stored once.
    expect(
      state.fake.tables.share_package_items.map((i) => [
        i.itemType,
        i.itemId,
        i.position,
        i.tenantId,
      ])
    ).toEqual([
      ["part", "p1", 0, T],
      ["file", "f1", 1, T],
    ]);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "share_package.create" })
    );
  });

  it("refuses another workspace's part, and a file the caller cannot open, storing nothing", async () => {
    const foreign = await create({ name: "x", items: [{ itemType: "part", itemId: "p-foreign" }] });
    expect(foreign.status).toBe(404);
    loadFile.mockRejectedValue(notFound("File not found"));
    const closed = await create({ name: "x", items: [{ itemType: "file", itemId: "f-closed" }] });
    expect(closed.status).toBe(404);
    expect(state.fake.tables.share_packages).toEqual([]);
    expect(state.fake.tables.share_package_items).toEqual([]);
  });

  it("makes one package when the same request is sent twice", async () => {
    const body = { name: "RFQ", items: [{ itemType: "part", itemId: "p1" }] };
    const first = await (await create(body, "key-1")).json();
    const second = await (await create(body, "key-1")).json();
    expect(second.id).toBe(first.id);
    expect(state.fake.tables.share_packages).toHaveLength(1);
  });

  it("asks for a name and at least one item", async () => {
    expect((await create({ name: "", items: [{ itemType: "part", itemId: "p1" }] })).status).toBe(
      400
    );
    expect((await create({ name: "RFQ", items: [] })).status).toBe(400);
  });

  it("403s a caller who cannot share", async () => {
    state.user = viewer;
    expect(
      (await create({ name: "RFQ", items: [{ itemType: "part", itemId: "p1" }] })).status
    ).toBe(403);
  });
});

describe("GET /api/share-packages", () => {
  it("lists this workspace's packages with their items and working links", async () => {
    state.fake.tables.share_packages = [
      {
        id: "pk1",
        tenantId: T,
        name: "RFQ",
        note: null,
        createdById: "u-1",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
        deletedAt: null,
      },
      {
        id: "pk-gone",
        tenantId: T,
        name: "Old",
        note: null,
        createdById: "u-1",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
        deletedAt: "2026-12-02T00:00:00Z",
      },
      {
        id: "pk-foreign",
        tenantId: "tenant-2",
        name: "Theirs",
        note: null,
        createdById: null,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
        deletedAt: null,
      },
    ];
    state.fake.tables.share_package_items = [
      { id: "i1", tenantId: T, packageId: "pk1", itemType: "part", itemId: "p1" },
      { id: "i2", tenantId: T, packageId: "pk1", itemType: "file", itemId: "f1" },
    ];
    state.fake.tables.share_tokens = [
      {
        id: "l1",
        tenantId: T,
        resourceType: "package",
        resourceId: "pk1",
        revokedAt: null,
        expiresAt: null,
      },
      {
        id: "l2",
        tenantId: T,
        resourceType: "package",
        resourceId: "pk1",
        revokedAt: "2026-12-03T00:00:00Z",
        expiresAt: null,
      },
    ];
    const body = await (await GET(new NextRequest("http://localhost/api/share-packages"))).json();
    expect(body).toEqual([
      expect.objectContaining({
        id: "pk1",
        name: "RFQ",
        createdByName: "Ada Lovelace",
        itemCount: 2,
        activeLinkCount: 1,
      }),
    ]);
  });
});
