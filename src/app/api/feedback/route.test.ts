import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: {
    id: "user-1",
    tenantId: "tenant-1",
    fullName: "Ada",
    email: "ada@acme.test",
    // No permissions at all: anyone signed in may tell us something is broken.
    role: { permissions: [] as string[] },
  },
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(state.user),
  getSession: () => Promise.resolve(null),
}));

import { POST } from "./route";

const post = (body: Record<string, unknown>) =>
  POST(
    new NextRequest("http://localhost/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  state.fake = createFakeSupabase({ platform_feedback: [] });
});

describe("POST /api/feedback", () => {
  it("files a bug report against the sender's workspace, with who sent it", async () => {
    const res = await post({
      kind: "bug",
      title: "Export hangs",
      body: "At 90%",
      pageUrl: "/boms",
    });

    expect(res.status).toBe(201);
    // The id the screenshots are then sent to.
    expect((await res.json()).id).toBe(state.fake.tables.platform_feedback[0].id);
    expect(state.fake.tables.platform_feedback).toEqual([
      expect.objectContaining({
        tenantId: "tenant-1",
        reporterId: "user-1",
        reporterEmail: "ada@acme.test",
        kind: "bug",
        title: "Export hangs",
        pageUrl: "/boms",
      }),
    ]);
  });

  it("refuses a kind it does not know, and an empty title", async () => {
    expect((await post({ kind: "praise", title: "x", body: "y" })).status).toBe(400);
    expect((await post({ kind: "feature", title: "  ", body: "y" })).status).toBe(400);
    expect(state.fake.tables.platform_feedback).toEqual([]);
  });
});
