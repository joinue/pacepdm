import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/** The transition picker lists the caller's tenant's transitions only. */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const get = () =>
  GET(new NextRequest("http://localhost/api/lifecycle/transitions"), {
    params: Promise.resolve({}),
  });

beforeEach(() => {
  state.user = { id: "u1", tenantId: "t1", role: { permissions: [] } };
  state.fake = createFakeSupabase({
    lifecycles: [
      { id: "lc-1", tenantId: "t1", name: "Standard" },
      { id: "lc-x", tenantId: "t2", name: "Theirs" },
    ],
    lifecycle_transitions: [
      {
        id: "tr-2",
        lifecycleId: "lc-1",
        name: "Submit",
        requiresApproval: false,
        fromState: { name: "WIP" },
        toState: { name: "In Review" },
      },
      {
        id: "tr-1",
        lifecycleId: "lc-1",
        name: "Release",
        requiresApproval: true,
        fromState: [{ name: "In Review" }],
        toState: [{ name: "Released" }],
      },
      {
        id: "tr-x",
        lifecycleId: "lc-x",
        name: "Their release",
        requiresApproval: true,
        fromState: { name: "A" },
        toState: { name: "B" },
      },
    ],
  });
});

describe("GET /api/lifecycle/transitions", () => {
  it("lists this tenant's transitions by name, with state names", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      {
        id: "tr-1",
        name: "Release",
        lifecycleName: "Standard",
        fromState: "In Review",
        toState: "Released",
        requiresApproval: true,
      },
      {
        id: "tr-2",
        name: "Submit",
        lifecycleName: "Standard",
        fromState: "WIP",
        toState: "In Review",
        requiresApproval: false,
      },
    ]);
  });

  it("is empty for a tenant with no lifecycles", async () => {
    state.user = { id: "u2", tenantId: "t-none", role: { permissions: [] } };
    expect(await (await get()).json()).toEqual([]);
  });
});
