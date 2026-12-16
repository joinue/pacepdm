import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * `eco_items` can point at a part, a file, or — since migration 046 — a BOM.
 * Exactly one, enforced by a CHECK in the database and a `.refine()` on the
 * schema, because an ECO item pointing at two things has no defined meaning on
 * implement. A part item's revision is checked as it is added: an explicit one
 * was never checked, and a blank one was left for `implement_eco` to bump in a
 * way that stranded approved ECOs (AUD-003 CHG-3).
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

import { GET, POST, PUT, DELETE } from "./route";

const TENANT = "tenant-1";
const ECO_ID = "11111111-1111-4111-8111-111111111111";
const BOM_ID = "22222222-2222-4222-8222-222222222222";
const PART_ID = "33333333-3333-4333-8333-333333333333";
const params = { params: Promise.resolve({ ecoId: ECO_ID }) };

function req(method: string, body?: unknown) {
  return new NextRequest(`http://localhost/api/ecos/${ECO_ID}/items`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const add = (body: unknown) => POST(req("POST", body), params);
const items = () => state.fake.rows("eco_items");

beforeEach(() => {
  vi.clearAllMocks();
  state.user = {
    id: "user-1",
    tenantId: TENANT,
    fullName: "Alice",
    roleId: "role-eng",
    role: { permissions: ["eco.edit"] },
  };
  state.fake = createFakeSupabase({
    ecos: [{ id: ECO_ID, tenantId: TENANT, status: "DRAFT", ecoNumber: "ECO-1", deletedAt: null }],
    boms: [
      {
        id: BOM_ID,
        tenantId: TENANT,
        name: "NANO-1000S",
        revision: "B",
        status: "RELEASED",
        deletedAt: null,
      },
    ],
    parts: [
      {
        id: PART_ID,
        tenantId: TENANT,
        partNumber: "PN-1042",
        name: "Bracket",
        revision: "C",
        lifecycleState: "Released",
        category: "Machined",
        deletedAt: null,
      },
    ],
    eco_items: [],
  });
});

describe("POST /api/ecos/[ecoId]/items — BOM items", () => {
  it("adds a BOM to the ECO and seeds fromRevision from the BOM", async () => {
    const res = await add({ bomId: BOM_ID, changeType: "MODIFY" });
    expect(res.status).toBe(200);
    expect(items()[0]).toMatchObject({
      ecoId: ECO_ID,
      bomId: BOM_ID,
      partId: null,
      fileId: null,
      // Records what the structure looked like before the change.
      fromRevision: "B",
    });
  });

  it("carries an explicit toRevision through", async () => {
    await add({ bomId: BOM_ID, changeType: "MODIFY", toRevision: "C" });
    expect(items()[0].toRevision).toBe("C");
  });

  it("returns 404 for a BOM in another tenant", async () => {
    state.fake.tables.boms[0].tenantId = "tenant-OTHER";
    const res = await add({ bomId: BOM_ID, changeType: "MODIFY" });
    expect(res.status).toBe(404);
    expect(items()).toHaveLength(0);
  });

  it("refuses the same BOM twice on one ECO", async () => {
    state.fake.tables.eco_items = [{ id: "existing", ecoId: ECO_ID, bomId: BOM_ID }];
    const res = await add({ bomId: BOM_ID, changeType: "MODIFY" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already in this eco/i);
  });

  it("requires exactly one target", async () => {
    // Two targets has no defined meaning on implement.
    const both = await add({ bomId: BOM_ID, partId: PART_ID, changeType: "MODIFY" });
    expect(both.status).toBe(400);
    const none = await add({ changeType: "MODIFY" });
    expect(none.status).toBe(400);
    expect(items()).toHaveLength(0);
  });
});

describe("POST /api/ecos/[ecoId]/items — part revisions", () => {
  it("accepts a blank To revision when the next one can be worked out, and leaves it for submit", async () => {
    const res = await add({ partId: PART_ID, changeType: "MODIFY" });
    expect(res.status).toBe(200);
    expect(items()[0]).toMatchObject({ partId: PART_ID, fromRevision: "C", toRevision: null });
    expect((await res.json()).part).toMatchObject({ partNumber: "PN-1042" });
  });

  it("keeps a later explicit revision", async () => {
    const res = await add({ partId: PART_ID, changeType: "MODIFY", toRevision: "E" });
    expect(res.status).toBe(200);
    expect(items()[0].toRevision).toBe("E");
  });

  it("refuses the revision the part is already at", async () => {
    const res = await add({ partId: PART_ID, changeType: "MODIFY", toRevision: "C" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/PN-1042 is already at revision C/);
    expect(items()).toHaveLength(0);
  });

  /** A new part's first release keeps its revision, once the database allows it. */
  it("lets a part that has never been released name the revision it is at", async () => {
    state.fake.rpcResults.implement_eco_capabilities = {
      data: { firstReleaseKeepsRevision: true },
      error: null,
    };
    Object.assign(state.fake.tables.parts[0], { lifecycleState: "WIP" });

    const res = await add({ partId: PART_ID, changeType: "ADD", toRevision: "C" });
    expect(res.status).toBe(200);
    expect(items()[0].toRevision).toBe("C");
  });

  it("still refuses it for a part that is already released", async () => {
    state.fake.rpcResults.implement_eco_capabilities = {
      data: { firstReleaseKeepsRevision: true },
      error: null,
    };
    Object.assign(state.fake.tables.parts[0], { lifecycleState: "Released" });

    const res = await add({ partId: PART_ID, changeType: "MODIFY", toRevision: "C" });
    expect(res.status).toBe(400);
  });

  it("refuses a revision that goes backwards", async () => {
    const res = await add({ partId: PART_ID, changeType: "MODIFY", toRevision: "B" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/B comes before it/);
  });

  it("asks for a revision when it cannot follow on from the current one", async () => {
    // Z is a reserved letter; the old bump raised on it only at implement,
    // after approval, where nothing could be changed.
    state.fake.tables.parts[0].revision = "Z";
    const res = await add({ partId: PART_ID, changeType: "MODIFY" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/cannot be followed on from automatically/);

    const withRevision = await add({ partId: PART_ID, changeType: "MODIFY", toRevision: "AA" });
    expect(withRevision.status).toBe(200);
  });

  it("refuses a part in the trash", async () => {
    state.fake.tables.parts[0].deletedAt = "2026-09-01T00:00:00Z";
    expect((await add({ partId: PART_ID, changeType: "MODIFY" })).status).toBe(404);
  });

  it("only adds to a draft ECO", async () => {
    state.fake.tables.ecos[0].status = "APPROVED";
    expect((await add({ partId: PART_ID, changeType: "MODIFY" })).status).toBe(400);
  });
});

describe("GET and DELETE /api/ecos/[ecoId]/items", () => {
  beforeEach(() => {
    state.fake.tables.eco_items = [
      {
        id: "item-1",
        ecoId: ECO_ID,
        partId: PART_ID,
        fileId: null,
        bomId: null,
        changeType: "MODIFY",
        reason: null,
        fromRevision: "C",
        toRevision: "D",
      },
      { id: "other-eco-item", ecoId: "another-eco", partId: PART_ID, fileId: null, bomId: null },
    ];
  });

  it("lists this ECO's items with their parts", async () => {
    const res = await GET(req("GET"), params);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ id: "item-1", part: { partNumber: "PN-1042" } });
  });

  it("lists every item with its part, past one PostgREST response and one URL", async () => {
    // An ECO sweeping a product line: 1,200 items naming 1,200 parts. An
    // unpaged read stops at 1,000 items, and one `.in()` of 1,200 part ids is
    // refused for its URL length.
    state.fake.tables.parts = Array.from({ length: 1200 }, (_, i) => ({
      id: `part-${String(i).padStart(4, "0")}`,
      tenantId: TENANT,
      partNumber: `PN-${i}`,
      name: `Part ${i}`,
      revision: "A",
      lifecycleState: "Released",
      category: "Machined",
      deletedAt: null,
    }));
    state.fake.tables.eco_items = state.fake.tables.parts.map((p, i) => ({
      id: `item-${String(i).padStart(4, "0")}`,
      ecoId: ECO_ID,
      partId: p.id,
      fileId: null,
      bomId: null,
      changeType: "MODIFY",
      reason: null,
      fromRevision: "A",
      toRevision: "B",
    }));

    const res = await GET(req("GET"), params);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{ part: unknown }>;
    expect(body).toHaveLength(1200);
    expect(body.every((item) => item.part !== null)).toBe(true);
  });

  it("404s an ECO in another tenant", async () => {
    state.fake.tables.ecos[0].tenantId = "tenant-OTHER";
    expect((await GET(req("GET"), params)).status).toBe(404);
  });

  it("removes an item from a draft, and only from this ECO", async () => {
    const res = await DELETE(req("DELETE", { itemId: "item-1" }), params);
    expect(res.status).toBe(200);
    await DELETE(req("DELETE", { itemId: "other-eco-item" }), params);
    expect(items().map((i) => i.id)).toEqual(["other-eco-item"]);
  });

  it("does not remove items once the ECO is submitted", async () => {
    state.fake.tables.ecos[0].status = "SUBMITTED";
    const res = await DELETE(req("DELETE", { itemId: "item-1" }), params);
    expect(res.status).toBe(400);
    expect(items()).toHaveLength(2);
  });
});

/**
 * Migration 083: an item added as Remove makes its part obsolete at release,
 * and a part item carries the design fields the ECO changes. Both wait for
 * the database: the app asks `implement_eco_capabilities()` and offers
 * neither on a database one step behind.
 */
describe("Remove, and field changes on a part item", () => {
  const live = () => {
    state.fake.rpcResults.implement_eco_capabilities = {
      data: {
        firstReleaseKeepsRevision: true,
        removeMakesObsolete: true,
        itemCarriesChanges: true,
      },
      error: null,
    };
  };
  const change = (body: unknown) => PUT(req("PUT", body), params);

  beforeEach(() => {
    Object.assign(state.fake.tables.parts[0], {
      description: null,
      material: "AL6061",
      weight: 0.5,
      weightUnit: "kg",
      unit: "EA",
    });
  });

  it("adds a part as Remove without asking what revision it becomes", async () => {
    live();
    // PN-1042 is Released at C. A Modify with no way to follow on would be
    // refused; a Remove becomes no revision at all.
    const res = await add({ partId: PART_ID, changeType: "REMOVE", toRevision: "C" });
    expect(res.status).toBe(200);
    expect(items()[0]).toMatchObject({ changeType: "REMOVE", toRevision: null, fromRevision: "C" });
  });

  /** The function would release the part: the opposite of what was asked. */
  it("refuses a Remove until the database can act on it", async () => {
    const res = await add({ partId: PART_ID, changeType: "REMOVE" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/migration 083/);
    expect(items()).toHaveLength(0);
  });

  it("stores only the fields that differ from the part, and only design fields", async () => {
    live();
    const res = await add({
      partId: PART_ID,
      changeType: "MODIFY",
      toRevision: "D",
      changes: { name: "Bracket", material: "AL7075", partNumber: "HACK", revision: "Z" },
    });
    expect(res.status).toBe(200);
    expect(items()[0].proposedChanges).toEqual({ material: "AL7075" });
    expect((await res.json()).changes).toEqual({ material: "AL7075" });
  });

  it("does not name the column on a database that does not have it", async () => {
    const res = await add({ partId: PART_ID, changeType: "MODIFY", toRevision: "D" });
    expect(res.status).toBe(200);
    expect(items()[0]).not.toHaveProperty("proposedChanges");
  });

  it("refuses field changes until the database can apply them", async () => {
    const res = await add({
      partId: PART_ID,
      changeType: "MODIFY",
      toRevision: "D",
      changes: { material: "AL7075" },
    });
    expect(res.status).toBe(400);
    expect(items()).toHaveLength(0);
  });

  describe("PUT", () => {
    beforeEach(() => {
      live();
      state.fake.tables.eco_items = [
        {
          id: "item-1",
          ecoId: ECO_ID,
          partId: PART_ID,
          fileId: null,
          bomId: null,
          changeType: "MODIFY",
          toRevision: "D",
          proposedChanges: null,
        },
        {
          id: "item-2",
          ecoId: ECO_ID,
          partId: null,
          fileId: null,
          bomId: BOM_ID,
          changeType: "MODIFY",
          toRevision: null,
          proposedChanges: null,
        },
      ];
    });

    it("sets the changes on a part item", async () => {
      const res = await change({ itemId: "item-1", changes: { material: "AL7075", weight: 0.75 } });
      expect(res.status).toBe(200);
      expect(items()[0].proposedChanges).toEqual({ material: "AL7075", weight: 0.75 });
      expect((await res.json()).changes).toEqual({ material: "AL7075", weight: 0.75 });
    });

    it("clears them when nothing differs from the part any more", async () => {
      items()[0].proposedChanges = { material: "AL7075" };
      const res = await change({ itemId: "item-1", changes: { material: "AL6061" } });
      expect(res.status).toBe(200);
      expect(items()[0].proposedChanges).toBeNull();
    });

    it("refuses once the ECO is submitted: the changes are what is being approved", async () => {
      state.fake.tables.ecos[0].status = "SUBMITTED";
      const res = await change({ itemId: "item-1", changes: { material: "AL7075" } });
      expect(res.status).toBe(400);
      expect(items()[0].proposedChanges).toBeNull();
    });

    it("refuses an item that is not a part", async () => {
      expect((await change({ itemId: "item-2", changes: { name: "x" } })).status).toBe(400);
    });

    it("404s an item from another ECO", async () => {
      items()[0].ecoId = "another-eco";
      expect((await change({ itemId: "item-1", changes: { name: "x" } })).status).toBe(404);
    });
  });
});
