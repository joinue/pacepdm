import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Setting a logo is a two-step write (the object, then the tenant row), so
 * what matters is what is left behind when a step fails or a logo is
 * replaced: nothing in the bucket the row does not name. The rest pins who
 * may do it and which workspace it lands on.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as Record<string, unknown> | null,
  audit: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({
  logAudit: (entry: Record<string, unknown>) => {
    state.audit.push(entry);
    return Promise.resolve();
  },
}));

import { POST, DELETE } from "./route";

const URL = "http://localhost/api/settings/logo";
const ctx = { params: Promise.resolve({}) };

async function png(): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = await sharp({
    create: {
      width: 600,
      height: 150,
      channels: 4,
      background: { r: 200, g: 40, b: 40, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buffer);
}

function upload(bytes: Uint8Array<ArrayBuffer>, type = "image/png", name = "logo.png") {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type }));
  return POST(new NextRequest(URL, { method: "POST", body: form }), ctx);
}

const remove = () => DELETE(new NextRequest(URL, { method: "DELETE" }), ctx);
const tenant = (id: string) => state.fake.rows("tenants").find((r) => r.id === id)!;
const storedKeys = () => [...state.fake.objects.keys()];

beforeEach(() => {
  state.audit = [];
  state.fake = createFakeSupabase({
    tenants: [
      { id: "tenant-1", name: "Acme", logoKey: null },
      { id: "tenant-2", name: "Other", logoKey: null },
    ],
  });
  state.user = {
    id: "user-1",
    tenantId: "tenant-1",
    role: { permissions: [PERMISSIONS.ADMIN_SETTINGS] as string[] },
  };
});

describe("POST /api/settings/logo", () => {
  it("stores a re-encoded square under the caller's tenant and names it on that tenant", async () => {
    const res = await upload(await png());

    expect(res.status).toBe(200);
    const [key] = storedKeys();
    expect(key).toMatch(/^tenant-1\/logo\/logo-\d+\.webp$/);
    expect(state.fake.objects.get(key)?.contentType).toBe("image/webp");
    expect(tenant("tenant-1").logoKey).toBe(key);
    expect(tenant("tenant-2").logoKey).toBeNull();

    const { logoUrl } = await res.json();
    expect(logoUrl).toBe(`/api/workspace-logo/${key.split("/").pop()!.replace(".webp", "")}`);
    expect(state.audit).toEqual([
      expect.objectContaining({ action: "tenant.logo_update", entityId: "tenant-1" }),
    ]);
  });

  it("removes the logo it replaces", async () => {
    const old = "tenant-1/logo/logo-1000.webp";
    state.fake.objects.set(old, { size: 10, contentType: "image/webp" });
    tenant("tenant-1").logoKey = old;

    await upload(await png());

    expect(state.fake.removedKeys).toEqual([old]);
    expect(storedKeys()).toHaveLength(1);
  });

  it("leaves no orphan when the row cannot be written, and keeps the old logo", async () => {
    const old = "tenant-1/logo/logo-1000.webp";
    state.fake.objects.set(old, { size: 10, contentType: "image/webp" });
    tenant("tenant-1").logoKey = old;
    state.fake.failNext.update.tenants = { code: "XX000", message: "write refused" };

    const res = await upload(await png());

    expect(res.status).toBe(500);
    expect(storedKeys()).toEqual([old]);
    expect(tenant("tenant-1").logoKey).toBe(old);
    expect(state.audit).toEqual([]);
  });

  it("refuses a file that says it is an image and is not", async () => {
    const res = await upload(new TextEncoder().encode("%PDF-1.7 renamed"), "image/png");

    expect(res.status).toBe(422);
    expect(storedKeys()).toEqual([]);
  });

  it("refuses someone without the settings permission", async () => {
    state.user!.role = { permissions: [] };
    expect((await upload(await png())).status).toBe(403);
    expect(storedKeys()).toEqual([]);
  });
});

describe("DELETE /api/settings/logo", () => {
  it("clears the tenant's logo, removes the object and records it", async () => {
    const key = "tenant-1/logo/logo-1000.webp";
    state.fake.objects.set(key, { size: 10, contentType: "image/webp" });
    tenant("tenant-1").logoKey = key;

    const res = await remove();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ logoUrl: null });
    expect(tenant("tenant-1").logoKey).toBeNull();
    expect(storedKeys()).toEqual([]);
    expect(state.audit).toEqual([expect.objectContaining({ action: "tenant.logo_remove" })]);
  });

  it("is quiet when there was no logo to remove", async () => {
    const res = await remove();

    expect(res.status).toBe(200);
    expect(state.fake.removedKeys).toEqual([]);
    expect(state.audit).toEqual([]);
  });
});
