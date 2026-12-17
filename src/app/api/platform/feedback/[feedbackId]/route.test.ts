import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

const ID = "8a6e0f1e-2b9e-4f7a-9a51-0c1d2e3f4a5b";

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  session: null as { id: string; email: string } | null,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(null),
  getSession: () => Promise.resolve(state.session),
}));

import { PATCH } from "./route";

const patch = (status: string) =>
  PATCH(
    new NextRequest(`http://localhost/api/platform/feedback/${ID}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    }),
    { params: Promise.resolve({ feedbackId: ID }) }
  );

beforeEach(() => {
  vi.stubEnv("PACE_OPERATOR_EMAILS", "Owner@Pace.test, other@pace.test");
  state.fake = createFakeSupabase({
    platform_feedback: [{ id: ID, kind: "bug", status: "open", tenantId: "tenant-1" }],
  });
});

describe("PATCH /api/platform/feedback/[feedbackId]", () => {
  it("lets a platform admin move a report along", async () => {
    state.session = { id: "auth-1", email: "owner@pace.test" };
    const res = await patch("triaged");

    expect(res.status).toBe(200);
    expect(state.fake.tables.platform_feedback[0].status).toBe("triaged");
  });

  it("is not there for anyone else, signed in or not", async () => {
    state.session = { id: "auth-2", email: "admin@acme.test" };
    expect((await patch("resolved")).status).toBe(404);
    state.session = null;
    expect((await patch("resolved")).status).toBe(404);
    expect(state.fake.tables.platform_feedback[0].status).toBe("open");
  });

  it("refuses a status outside the four", async () => {
    state.session = { id: "auth-1", email: "owner@pace.test" };
    expect((await patch("closed")).status).toBe(400);
  });
});
