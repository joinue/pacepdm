import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Minting a share link. The rules worth pinning are what a link may be
 * created for and with: the work-in-progress opt-in exists only where there
 * is a released/unreleased line to cross (parts and files), the target must
 * be visible to the caller, and the stored row never comes back with its
 * password hash.
 */

const state: { fake: FakeSupabase; user: unknown } = {
  fake: createFakeSupabase(),
  user: null,
};
const loadFile = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/folder-access-guards", () => ({ loadFile }));

import { POST } from "./route";
import { logAudit } from "@/lib/audit";

const T = "tenant-1";
const FILE = "11111111-1111-4111-8111-111111111111";
const BOM = "22222222-2222-4222-8222-222222222222";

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
    share_tokens: [],
  });
  loadFile.mockResolvedValue({ id: FILE, tenantId: T });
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

  /** A stored flag nothing reads later looks like permission that was granted. */
  it("refuses the work-in-progress opt-in on a BOM link", async () => {
    const res = await create({ resourceType: "bom", resourceId: BOM, includeWip: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/part and file/);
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
});
