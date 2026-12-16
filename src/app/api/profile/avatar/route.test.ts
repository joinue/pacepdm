import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Setting a picture is a two-step write (the object, then the row), so the
 * tests that matter are the ones about what is left behind when a step fails
 * or a picture is replaced: nothing in the bucket the row does not name. The
 * rest pins who the route can touch (only ever the caller) and what it lets
 * into storage (only what it re-encoded itself).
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

const URL = "http://localhost/api/profile/avatar";
const ctx = { params: Promise.resolve({}) };

async function png(): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = await sharp({
    create: { width: 320, height: 200, channels: 3, background: { r: 40, g: 90, b: 200 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buffer);
}

function upload(bytes: Uint8Array<ArrayBuffer>, type = "image/png", name = "me.png") {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type }));
  return POST(new NextRequest(URL, { method: "POST", body: form }), ctx);
}

const remove = () => DELETE(new NextRequest(URL, { method: "DELETE" }), ctx);

const row = (id: string) => state.fake.rows("tenant_users").find((r) => r.id === id)!;
const storedKeys = () => [...state.fake.objects.keys()];

beforeEach(() => {
  state.audit = [];
  state.fake = createFakeSupabase({
    tenant_users: [
      { id: "user-1", tenantId: "tenant-1", avatarKey: null },
      { id: "user-2", tenantId: "tenant-1", avatarKey: null },
      { id: "user-1", tenantId: "tenant-2", avatarKey: null },
    ],
  });
  state.user = {
    id: "user-1",
    tenantId: "tenant-1",
    avatarKey: null,
    role: { permissions: [] as string[] },
  };
});

describe("POST /api/profile/avatar", () => {
  it("stores a re-encoded picture under the caller's tenant and names it on their row", async () => {
    const res = await upload(await png());

    expect(res.status).toBe(200);
    const [key] = storedKeys();
    expect(key).toMatch(/^tenant-1\/avatars\/user-1-\d+\.webp$/);
    // WebP whatever was sent: the serving route relies on it.
    expect(state.fake.objects.get(key)?.contentType).toBe("image/webp");
    expect(row("user-1").avatarKey).toBe(key);

    const { avatarUrl } = await res.json();
    expect(avatarUrl).toBe(`/api/avatars/${key.split("/").pop()!.replace(".webp", "")}`);
  });

  it("touches nobody else: not a colleague, not the same id in another tenant", async () => {
    await upload(await png());

    expect(row("user-2").avatarKey).toBeNull();
    const elsewhere = state.fake
      .rows("tenant_users")
      .find((r) => r.id === "user-1" && r.tenantId === "tenant-2")!;
    expect(elsewhere.avatarKey).toBeNull();
  });

  it("removes the picture it replaces", async () => {
    const old = "tenant-1/avatars/user-1-1000.webp";
    state.fake.objects.set(old, { size: 10, contentType: "image/webp" });
    state.user!.avatarKey = old;

    await upload(await png());

    expect(state.fake.removedKeys).toEqual([old]);
    expect(storedKeys()).toHaveLength(1);
    expect(storedKeys()[0]).not.toBe(old);
  });

  it("records the change", async () => {
    await upload(await png());

    expect(state.audit).toEqual([
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-1",
        action: "user.avatar_update",
        entityType: "user",
        entityId: "user-1",
      }),
    ]);
  });

  it("refuses a type that is not an image, before anything reaches storage", async () => {
    const res = await upload(new Uint8Array([1, 2, 3]), "application/pdf", "cv.pdf");

    expect(res.status).toBe(422);
    expect(storedKeys()).toEqual([]);
  });

  it("refuses a file that says it is an image and is not", async () => {
    const res = await upload(new TextEncoder().encode("%PDF-1.7 renamed"), "image/png");

    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/could not be read as an image/);
    expect(storedKeys()).toEqual([]);
    expect(row("user-1").avatarKey).toBeNull();
  });

  it("refuses a request with no file", async () => {
    const res = await POST(new NextRequest(URL, { method: "POST", body: new FormData() }), ctx);
    expect(res.status).toBe(400);
  });

  it("leaves no orphan when the row cannot be written, and keeps the old picture", async () => {
    const old = "tenant-1/avatars/user-1-1000.webp";
    state.fake.objects.set(old, { size: 10, contentType: "image/webp" });
    state.fake.rows("tenant_users")[0].avatarKey = old;
    state.user!.avatarKey = old;
    state.fake.failNext.update.tenant_users = { code: "XX000", message: "write refused" };

    const res = await upload(await png());

    expect(res.status).toBe(500);
    expect(storedKeys()).toEqual([old]);
    expect(row("user-1").avatarKey).toBe(old);
    expect(state.audit).toEqual([]);
  });

  it("returns 401 when nobody is signed in", async () => {
    state.user = null;
    expect((await upload(await png())).status).toBe(401);
    expect(storedKeys()).toEqual([]);
  });
});

describe("DELETE /api/profile/avatar", () => {
  it("clears the caller's row, removes the object and records it", async () => {
    const key = "tenant-1/avatars/user-1-1000.webp";
    state.fake.objects.set(key, { size: 10, contentType: "image/webp" });
    state.fake.rows("tenant_users")[0].avatarKey = key;
    state.user!.avatarKey = key;

    const res = await remove();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ avatarUrl: null });
    expect(row("user-1").avatarKey).toBeNull();
    expect(storedKeys()).toEqual([]);
    expect(state.audit).toEqual([expect.objectContaining({ action: "user.avatar_remove" })]);
  });

  it("is quiet when there was no picture to remove", async () => {
    const res = await remove();

    expect(res.status).toBe(200);
    expect(state.fake.removedKeys).toEqual([]);
    expect(state.audit).toEqual([]);
  });
});
