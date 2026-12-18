import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Minting a share link. The rules worth pinning are what a link may be
 * created for and with: the work-in-progress opt-in exists only where there
 * is a released/unreleased line to cross (parts, files and BOMs, not a
 * release), the target must be visible to the caller, and the stored row
 * never comes back with its password hash.
 *
 * Listing: a link says who made it and whether it still works.
 */

const state: { fake: FakeSupabase; user: unknown } = {
  fake: createFakeSupabase(),
  user: null,
};
const loadFile = vi.hoisted(() => vi.fn());
const loadShareFindings = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/folder-access-guards", () => ({ loadFile }));
// What the check reads has its own tests (lib/share-check-server.test.ts).
vi.mock("@/lib/share-check-server", () => ({ loadShareFindings }));

import { GET, POST } from "./route";
import { logAudit } from "@/lib/audit";
import { notFound } from "@/lib/api-route";

const T = "tenant-1";
const FILE = "11111111-1111-4111-8111-111111111111";
const BOM = "22222222-2222-4222-8222-222222222222";
const RELEASE = "33333333-3333-4333-8333-333333333333";
const VENDOR = "44444444-4444-4444-8444-444444444444";
const OTHER_VENDOR = "55555555-5555-4555-8555-555555555555";

const sharer = { id: "u-1", tenantId: T, role: { permissions: ["share.create", "file.view"] } };
const viewer = { id: "u-2", tenantId: T, role: { permissions: ["file.view"] } };

const create = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/share-tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.user = sharer;
  state.fake = createFakeSupabase({
    boms: [{ id: BOM, tenantId: T, name: "Frame", deletedAt: null }],
    releases: [{ id: RELEASE, tenantId: T, name: "R2026.02" }],
    vendors: [
      { id: VENDOR, tenantId: T, name: "Acme Machining" },
      { id: OTHER_VENDOR, tenantId: "tenant-2", name: "Not ours" },
    ],
    tenant_users: [{ id: "u-1", tenantId: T, fullName: "Ada Lovelace" }],
    share_tokens: [],
  });
  loadFile.mockResolvedValue({ id: FILE, tenantId: T });
  loadShareFindings.mockResolvedValue([]);
});

describe("POST /api/share-tokens", () => {
  it("creates a released-only file link by default", async () => {
    const res = await create({ resourceType: "file", resourceId: FILE });
    expect(res.status).toBe(200);
    expect((await res.json()).includeWip).toBe(false);
  });

  it("lets a file link opt into work in progress, and audits that it did", async () => {
    const res = await create({ resourceType: "file", resourceId: FILE, includeWip: true });
    expect(res.status).toBe(200);
    expect((await res.json()).includeWip).toBe(true);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "share.create",
        details: expect.objectContaining({ includeWip: true }),
      })
    );
  });

  /** A BOM link shows the released revision unless it opts in, as a file link does. */
  it("lets a BOM link opt into work in progress", async () => {
    const res = await create({ resourceType: "bom", resourceId: BOM, includeWip: true });
    expect(res.status).toBe(200);
    expect((await res.json()).includeWip).toBe(true);
  });

  /** A stored flag nothing reads later looks like permission that was granted. */
  it("refuses the work-in-progress opt-in on a release link", async () => {
    const res = await create({ resourceType: "release", resourceId: RELEASE, includeWip: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/no work in progress/);
  });

  it("checks the caller can see the file before minting a link to it", async () => {
    await create({ resourceType: "file", resourceId: FILE });
    expect(loadFile).toHaveBeenCalledWith(expect.anything(), sharer, FILE, "view");
  });

  it("never returns the password hash", async () => {
    const res = await create({ resourceType: "file", resourceId: FILE, password: "hunter2" });
    const body = await res.json();
    expect(body.passwordHash).toBeUndefined();
    expect(body.hasPassword).toBe(true);
  });

  it("403s a caller without share.create", async () => {
    state.user = viewer;
    const res = await create({ resourceType: "file", resourceId: FILE });
    expect(res.status).toBe(403);
  });

  describe("a package link", () => {
    const PKG = "66666666-6666-4666-8666-666666666666";
    beforeEach(() => {
      state.fake.tables.share_packages = [
        { id: PKG, tenantId: T, name: "Bracket RFQ", note: null, deletedAt: null },
      ];
      state.fake.tables.share_package_items = [];
    });

    it("makes a link to a package, and records what it holds", async () => {
      const res = await create({ resourceType: "package", resourceId: PKG });
      expect(res.status).toBe(200);
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: "package",
          details: expect.objectContaining({ name: "Bracket RFQ", items: [] }),
        })
      );
    });

    it("404s a package that is deleted or another workspace's", async () => {
      state.fake.tables.share_packages[0].deletedAt = "2026-12-01T00:00:00Z";
      expect((await create({ resourceType: "package", resourceId: PKG })).status).toBe(404);
      state.fake.tables.share_packages[0] = {
        id: PKG,
        tenantId: "tenant-2",
        name: "x",
        deletedAt: null,
      };
      expect((await create({ resourceType: "package", resourceId: PKG })).status).toBe(404);
    });
  });

  describe("the supplier it is for", () => {
    it("stores the supplier, names it in the reply, and audits it", async () => {
      const res = await create({ resourceType: "file", resourceId: FILE, vendorId: VENDOR });
      expect(res.status).toBe(200);
      expect((await res.json()).vendorName).toBe("Acme Machining");
      expect(state.fake.tables.share_tokens[0]).toMatchObject({ vendorId: VENDOR });
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.objectContaining({ vendorId: VENDOR, vendorName: "Acme Machining" }),
        })
      );
    });

    /** The foreign key would accept another workspace's vendor; the route does not. */
    it("refuses another workspace's vendor, and makes no link", async () => {
      const res = await create({ resourceType: "file", resourceId: FILE, vendorId: OTHER_VENDOR });
      expect(res.status).toBe(404);
      expect(state.fake.tables.share_tokens).toEqual([]);
    });

    it("leaves the column off a link with no supplier", async () => {
      await create({ resourceType: "file", resourceId: FILE });
      expect(state.fake.tables.share_tokens[0]).not.toHaveProperty("vendorId");
    });
  });

  describe("warnings", () => {
    const approved = {
      key: "change:e-1:APPROVED",
      code: "change-approved",
      level: "confirm",
      message: "ECO-0001 is approved and waiting to be released.",
    };
    const draft = {
      key: "change:e-2:DRAFT",
      code: "change-drafted",
      level: "note",
      message: "ECO-0002 is a draft change order that lists this file.",
    };

    /** The dialog cannot be skipped: the route reads the warnings itself. */
    it("refuses a link whose warning has not been acknowledged, and says what it is", async () => {
      loadShareFindings.mockResolvedValue([approved]);
      const res = await create({ resourceType: "file", resourceId: FILE });
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toMatch(/warnings that have not been confirmed/);
      expect(body.details.findings).toEqual([approved]);
      expect(state.fake.tables.share_tokens).toEqual([]);
    });

    /** A tick made before a warning existed does not cover it. */
    it("refuses when a different warning was acknowledged", async () => {
      loadShareFindings.mockResolvedValue([approved]);
      const res = await create({
        resourceType: "file",
        resourceId: FILE,
        acknowledged: ["change:e-1:IN_REVIEW"],
      });
      expect(res.status).toBe(409);
    });

    it("creates the link once the warning is acknowledged, and records what was said", async () => {
      loadShareFindings.mockResolvedValue([approved, draft]);
      const res = await create({
        resourceType: "file",
        resourceId: FILE,
        acknowledged: [approved.key],
      });
      expect(res.status).toBe(200);
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "share.create",
          details: expect.objectContaining({
            warnings: [{ code: "change-approved", message: approved.message }],
          }),
        })
      );
    });

    it("asks nothing for a note", async () => {
      loadShareFindings.mockResolvedValue([draft]);
      const res = await create({ resourceType: "file", resourceId: FILE });
      expect(res.status).toBe(200);
      const details = vi.mocked(logAudit).mock.calls[0][0].details as Record<string, unknown>;
      expect(details.warnings).toBeUndefined();
    });

    it("checks the link as it will be made, work in progress included", async () => {
      await create({ resourceType: "file", resourceId: FILE, includeWip: true });
      expect(loadShareFindings).toHaveBeenCalledWith(expect.anything(), sharer, {
        resourceType: "file",
        resourceId: FILE,
        includeWip: true,
      });
    });
  });
});

describe("GET /api/share-tokens", () => {
  const list = () =>
    GET(new NextRequest(`http://localhost/api/share-tokens?resourceType=file&resourceId=${FILE}`));
  const link = (over: Record<string, unknown>) => ({
    tenantId: T,
    token: `tok-${over.id}`,
    resourceType: "file",
    resourceId: FILE,
    createdById: "u-1",
    createdAt: "2026-12-01T00:00:00.000Z",
    expiresAt: null,
    revokedAt: null,
    allowDownload: true,
    passwordHash: null,
    label: null,
    accessCount: 0,
    lastAccessedAt: null,
    includeWip: false,
    ...over,
  });

  it("says who made each link, and when", async () => {
    state.fake.tables.share_tokens = [link({ id: "l-1" })];
    const [row] = await (await list()).json();
    expect(row).toMatchObject({
      createdByName: "Ada Lovelace",
      createdAt: "2026-12-01T00:00:00.000Z",
      status: "active",
    });
    expect(row.url).toMatch(/\/share\/tok-l-1$/);
  });

  /** An expired link used to sit under "Active share links". */
  it("marks an expired link expired and a revoked one revoked", async () => {
    state.fake.tables.share_tokens = [
      link({ id: "l-1", expiresAt: "2020-01-01T00:00:00.000Z" }),
      link({ id: "l-2", revokedAt: "2026-12-02T00:00:00.000Z" }),
    ];
    const rows = (await (await list()).json()) as { id: string; status: string }[];
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toEqual({
      "l-1": "expired",
      "l-2": "revoked",
    });
  });

  it("never returns the password hash", async () => {
    state.fake.tables.share_tokens = [link({ id: "l-1", passwordHash: "salt:hash" })];
    const [row] = await (await list()).json();
    expect(row.passwordHash).toBeUndefined();
    expect(row.hasPassword).toBe(true);
  });

  it("does not list the links on a file the caller cannot see", async () => {
    state.fake.tables.share_tokens = [link({ id: "l-1" })];
    loadFile.mockRejectedValue(notFound("File not found"));
    const res = await list();
    expect(res.status).toBe(404);
    expect(loadFile).toHaveBeenCalledWith(expect.anything(), sharer, FILE, "view");
  });

  it("does not list another workspace's links", async () => {
    state.fake.tables.share_tokens = [link({ id: "l-9", tenantId: "tenant-2" })];
    expect(await (await list()).json()).toEqual([]);
  });
});
