import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: {
    id: "user-1",
    tenantId: "tenant-1",
    fullName: "Ada",
    role: { permissions: ["admin.settings"] as string[] },
  },
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

import { PUT } from "./route";

const ctx = { params: Promise.resolve({}) };
const put = (timezone: string) =>
  PUT(
    new NextRequest("http://localhost/api/settings/timezone", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ timezone }),
    }),
    ctx
  );
const saved = () => state.fake.tables.tenants[0].settings as Record<string, unknown>;

beforeEach(() => {
  state.user.role.permissions = ["admin.settings"];
  state.fake = createFakeSupabase({
    tenants: [
      {
        id: "tenant-1",
        name: "Acme",
        settings: { emailReplyTo: "eng@acme.test", timezone: "America/Phoenix" },
      },
      { id: "tenant-2", name: "Other", settings: { timezone: "Asia/Tokyo" } },
    ],
  });
});

describe("PUT /api/settings/timezone", () => {
  it("changes the zone and keeps every other setting", async () => {
    const res = await put("Europe/Berlin");
    expect(res.status).toBe(200);
    expect(saved()).toEqual({ emailReplyTo: "eng@acme.test", timezone: "Europe/Berlin" });
    expect(state.fake.tables.tenants[1].settings).toEqual({ timezone: "Asia/Tokyo" });
  });

  it("refuses a name Intl does not know, and an empty one", async () => {
    expect((await put("Mars/Olympus")).status).toBe(400);
    expect((await put("")).status).toBe(400);
    expect(saved().timezone).toBe("America/Phoenix");
  });

  it("needs the admin settings permission", async () => {
    state.user.role.permissions = ["project.configure"];
    expect((await put("Europe/Berlin")).status).toBe(403);
  });
});
