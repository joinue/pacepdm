import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The list a picker outside the board is filled from. Two things matter: it
 * keeps the board's boundary (a project's name is for people who can see the
 * board), and it offers only projects that are still on it.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const member = (permissions: string[]) => ({
  id: "user-1",
  tenantId: "tenant-1",
  fullName: "Alice",
  roleId: "role-1",
  role: { permissions },
});

const call = () =>
  GET(new NextRequest("http://localhost/api/projects/options"), { params: Promise.resolve({}) });

beforeEach(() => {
  state.user = member(["project.view"]);
  state.fake = createFakeSupabase({
    projects: [
      { id: "p-2", tenantId: "tenant-1", name: "Series 9 enclosure", archivedAt: null },
      { id: "p-1", tenantId: "tenant-1", name: "Bracket redesign", archivedAt: null },
      { id: "p-3", tenantId: "tenant-1", name: "Old fixture", archivedAt: "2026-11-01T00:00:00Z" },
      { id: "p-9", tenantId: "tenant-OTHER", name: "Theirs", archivedAt: null },
    ],
  });
});

describe("GET /api/projects/options", () => {
  it("lists this workspace's live projects by name, and nothing else about them", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      projects: [
        { id: "p-1", name: "Bracket redesign" },
        { id: "p-2", name: "Series 9 enclosure" },
      ],
    });
  });

  it("refuses someone who cannot see the board", async () => {
    state.user = member(["changelog.post"]);
    expect((await call()).status).toBe(403);
  });
});
