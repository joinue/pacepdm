import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

const ID = "8a6e0f1e-2b9e-4f7a-9a51-0c1d2e3f4a5b";

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: {
    id: "user-1",
    tenantId: "tenant-1",
    fullName: "Ada",
    email: "ada@acme.test",
    role: { permissions: [] as string[] },
  },
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(state.user),
  getSession: () => Promise.resolve(null),
}));

import { POST } from "./route";

function send(file: File) {
  const form = new FormData();
  form.append("file", file);
  return POST(
    new NextRequest(`http://localhost/api/feedback/${ID}/screenshots`, {
      method: "POST",
      body: form,
    }),
    { params: Promise.resolve({ feedbackId: ID }) }
  );
}
const png = (name = "shot.png") => new File([new Uint8Array(64)], name, { type: "image/png" });
const report = () => state.fake.tables.platform_feedback[0];

function seed(overrides: Record<string, unknown> = {}) {
  state.fake = createFakeSupabase({
    platform_feedback: [
      {
        id: ID,
        tenantId: "tenant-1",
        reporterId: "user-1",
        kind: "bug",
        screenshotKeys: [],
        ...overrides,
      },
    ],
  });
}

beforeEach(() => seed());

describe("POST /api/feedback/[feedbackId]/screenshots", () => {
  it("stores the picture under the report and lists it on the report", async () => {
    const res = await send(png());

    expect(res.status).toBe(201);
    const [key] = report().screenshotKeys as string[];
    expect(key).toMatch(new RegExp(`^platform-feedback/tenant-1/${ID}/[0-9a-f-]+\\.png$`));
    expect(state.fake.objects.get(key)?.contentType).toBe("image/png");
  });

  it("stops at three", async () => {
    seed({ screenshotKeys: ["a", "b", "c"] });
    expect((await send(png())).status).toBe(422);
    expect(state.fake.objects.size).toBe(0);
  });

  it("takes pictures only", async () => {
    expect((await send(new File(["x"], "notes.pdf"))).status).toBe(422);
  });

  it("is only for the person who sent the report, and only for a bug", async () => {
    seed({ reporterId: "someone-else" });
    expect((await send(png())).status).toBe(404);
    seed({ tenantId: "tenant-2" });
    expect((await send(png())).status).toBe(404);
    seed({ kind: "feature" });
    expect((await send(png())).status).toBe(400);
    expect(state.fake.objects.size).toBe(0);
  });
});
