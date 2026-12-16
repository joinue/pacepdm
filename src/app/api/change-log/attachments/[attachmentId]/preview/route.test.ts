import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * A picture in the feed.
 *
 * What is pinned: the smaller copy is made once and kept, the address can be
 * cached for good, and nothing is served that the download route would not
 * serve. The resizing itself is tested where it lives (change-log-preview).
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
  render: null as unknown as (...args: unknown[]) => Promise<Buffer>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/change-log-preview", async (original) => ({
  ...(await original<typeof import("@/lib/change-log-preview")>()),
  renderPreview: (...args: unknown[]) => state.render(...args),
}));

import { GET } from "./route";

const FILE_ID = "33333333-3333-4333-8333-333333333333";
const POST_ID = "11111111-1111-4111-8111-111111111111";
const FOLDER = `change-log/tenant-1/${POST_ID}`;
const KEY = `${FOLDER}/${FILE_ID}.jpg`;

const preview = (size?: string) =>
  GET(
    new NextRequest(
      `http://localhost/api/change-log/attachments/${FILE_ID}/preview${size ? `?size=${size}` : ""}`
    ),
    { params: Promise.resolve({ attachmentId: FILE_ID }) }
  );

function seed(file: Record<string, unknown> = {}, post: Record<string, unknown> = {}) {
  state.fake = createFakeSupabase({
    change_log_posts: [{ id: POST_ID, tenantId: "tenant-1", deletedAt: null, ...post }],
    change_log_files: [
      {
        id: FILE_ID,
        tenantId: "tenant-1",
        postId: POST_ID,
        storageKey: KEY,
        fileName: "bracket on the bench.jpg",
        contentType: "image/jpeg",
        ...file,
      },
    ],
  });
  state.fake.objects.set((file.storageKey as string) ?? KEY, {
    size: 4096,
    contentType: (file.contentType as string) ?? "image/jpeg",
  });
}

beforeEach(() => {
  state.user = { id: "user-1", tenantId: "tenant-1", role: { permissions: [] as string[] } };
  state.render = vi.fn(async () => Buffer.from("a smaller copy"));
  seed();
});

describe("GET /api/change-log/attachments/[attachmentId]/preview", () => {
  it("makes the smaller copy the first time, keeps it, and says it can be cached for good", async () => {
    const res = await preview();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("a smaller copy");
    expect(state.render).toHaveBeenCalledWith(expect.anything(), "thumb");
    expect(state.fake.objects.get(`${FOLDER}/${FILE_ID}.thumb.webp`)).toMatchObject({
      contentType: "image/webp",
    });
  });

  it("serves the kept copy after that, without making it again", async () => {
    state.fake.objects.set(`${FOLDER}/${FILE_ID}.full.webp`, {
      size: 99,
      contentType: "image/webp",
    });

    const res = await preview("full");

    expect(res.status).toBe(200);
    expect((await res.arrayBuffer()).byteLength).toBe(99);
    expect(state.render).not.toHaveBeenCalled();
  });

  it("keeps the two sizes apart", async () => {
    await preview("thumb");
    await preview("full");
    expect(state.render).toHaveBeenNthCalledWith(1, expect.anything(), "thumb");
    expect(state.render).toHaveBeenNthCalledWith(2, expect.anything(), "full");
    expect(state.fake.objects.has(`${FOLDER}/${FILE_ID}.full.webp`)).toBe(true);
  });

  it("sends a GIF as it was uploaded, because it may move", async () => {
    const key = `${FOLDER}/${FILE_ID}.gif`;
    seed({ storageKey: key, fileName: "fit check.gif", contentType: "image/gif" });

    const res = await preview();

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`https://storage.test/signed/${key}`);
    expect(state.render).not.toHaveBeenCalled();
  });

  it("sends the upload when it cannot be read as an image, and keeps nothing", async () => {
    state.render = vi.fn(async () => {
      throw new Error("Input buffer contains unsupported image format");
    });

    const res = await preview();

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`https://storage.test/signed/${KEY}`);
    expect(state.fake.objects.has(`${FOLDER}/${FILE_ID}.thumb.webp`)).toBe(false);
  });

  it("has no picture for a file that is not one", async () => {
    seed({ fileName: "price sheet.pdf", contentType: "application/pdf" });
    expect((await preview()).status).toBe(404);
  });

  it("does not show what a withdrawn post carried", async () => {
    seed({}, { deletedAt: "2026-12-01T00:00:00Z" });
    expect((await preview()).status).toBe(404);
    expect(state.render).not.toHaveBeenCalled();
  });

  it("does not find another workspace's picture", async () => {
    seed({ tenantId: "tenant-2" }, { tenantId: "tenant-2" });
    expect((await preview()).status).toBe(404);
  });

  it("refuses a size it does not make", async () => {
    expect((await preview("huge")).status).toBe(400);
  });

  it("returns 401 when nobody is signed in", async () => {
    state.user = null;
    expect((await preview()).status).toBe(401);
  });
});
