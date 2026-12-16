import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const FILE_ID = "33333333-3333-4333-8333-333333333333";
const POST_ID = "11111111-1111-4111-8111-111111111111";
const KEY = `change-log/tenant-1/${POST_ID}/${FILE_ID}.pdf`;

const download = () =>
  GET(new NextRequest(`http://localhost/api/change-log/attachments/${FILE_ID}`), {
    params: Promise.resolve({ attachmentId: FILE_ID }),
  });

function seed(post: Record<string, unknown> = {}, file: Record<string, unknown> = {}) {
  state.fake = createFakeSupabase({
    change_log_posts: [{ id: POST_ID, tenantId: "tenant-1", deletedAt: null, ...post }],
    change_log_files: [
      {
        id: FILE_ID,
        tenantId: "tenant-1",
        postId: POST_ID,
        storageKey: KEY,
        fileName: "price sheet.pdf",
        contentType: "application/pdf",
        ...file,
      },
    ],
  });
}

beforeEach(() => {
  state.user = { id: "user-1", tenantId: "tenant-1", role: { permissions: [] as string[] } };
  seed();
});

describe("GET /api/change-log/attachments/[attachmentId]", () => {
  it("sends anyone signed in to the file", async () => {
    const res = await download();
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`https://storage.test/signed/${KEY}`);
  });

  it("does not hand over what a withdrawn post carried", async () => {
    seed({ deletedAt: "2026-12-01T00:00:00Z" });
    expect((await download()).status).toBe(404);
  });

  it("does not find another workspace's attachment", async () => {
    seed({ tenantId: "tenant-2" }, { tenantId: "tenant-2" });
    expect((await download()).status).toBe(404);
  });

  it("returns 401 when nobody is signed in", async () => {
    state.user = null;
    expect((await download()).status).toBe(401);
  });
});
