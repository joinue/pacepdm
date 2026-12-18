import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Your own preferences: your row only, read with defaults, and a save that
 * changes the keys it was sent and leaves the rest of the column alone.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET, PATCH } from "./route";

const TENANT = "tenant-1";
const pat = { id: "u-pat", tenantId: TENANT, roleId: "r", role: { permissions: [] } };

const get = () => GET(new NextRequest("http://localhost/api/profile/preferences"));
const patch = (body: unknown) =>
  PATCH(
    new NextRequest("http://localhost/api/profile/preferences", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );

const row = (index: number) => state.fake.rows("tenant_users")[index];

beforeEach(() => {
  state.user = pat;
  state.fake = createFakeSupabase({
    tenant_users: [
      {
        id: "u-pat",
        tenantId: TENANT,
        preferences: { mutedInApp: ["system"], density: "compact" },
      },
      { id: "u-sam", tenantId: TENANT, preferences: {} },
      { id: "u-pat", tenantId: "tenant-2", preferences: { mutedInApp: ["approval"] } },
    ],
  });
});

describe("GET /api/profile/preferences", () => {
  it("returns the caller's preferences, and only what this build understands", async () => {
    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      preferences: {
        mutedInApp: ["system"],
        gettingStartedDismissed: false,
        gettingStartedSkipped: [],
        sectionsReviewed: false,
        timezone: null,
        homeOrder: [],
        homeHidden: [],
      },
    });
  });

  it("returns the defaults for a row with nothing stored", async () => {
    state.user = { ...pat, id: "u-sam" };

    expect(await (await get()).json()).toEqual({
      preferences: {
        mutedInApp: [],
        gettingStartedDismissed: false,
        gettingStartedSkipped: [],
        sectionsReviewed: false,
        timezone: null,
        homeOrder: [],
        homeHidden: [],
      },
    });
  });

  it("is refused without a session", async () => {
    state.user = null;

    expect((await get()).status).toBe(401);
  });
});

describe("PATCH /api/profile/preferences", () => {
  it("replaces the muted list and keeps a key it does not know", async () => {
    const res = await patch({ mutedInApp: ["changelog", "leadtime"] });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      preferences: {
        mutedInApp: ["changelog", "leadtime"],
        gettingStartedDismissed: false,
        gettingStartedSkipped: [],
        sectionsReviewed: false,
        timezone: null,
        homeOrder: [],
        homeHidden: [],
      },
    });
    expect(row(0).preferences).toEqual({
      mutedInApp: ["changelog", "leadtime"],
      density: "compact",
    });
  });

  it("can unmute everything", async () => {
    await patch({ mutedInApp: [] });

    expect(row(0).preferences).toEqual({ mutedInApp: [], density: "compact" });
  });

  it("changes nothing it was not sent", async () => {
    await patch({});

    expect(row(0).preferences).toEqual({ mutedInApp: ["system"], density: "compact" });
  });

  it("touches nobody else, in this workspace or another", async () => {
    await patch({ mutedInApp: ["eco"] });

    expect(row(1).preferences).toEqual({});
    expect(row(2).preferences).toEqual({ mutedInApp: ["approval"] });
  });

  it("refuses a type that does not exist", async () => {
    const res = await patch({ mutedInApp: ["telepathy"] });

    expect(res.status).toBe(400);
    expect(row(0).preferences).toEqual({ mutedInApp: ["system"], density: "compact" });
  });

  it("is refused without a session", async () => {
    state.user = null;

    expect((await patch({ mutedInApp: [] })).status).toBe(401);
  });
});

describe("PATCH /api/profile/preferences — the getting-started card", () => {
  it("remembers that the card was closed, beside what was already stored", async () => {
    const res = await patch({ gettingStartedDismissed: true });

    expect((await res.json()).preferences.gettingStartedDismissed).toBe(true);
    expect(row(0).preferences).toMatchObject({
      gettingStartedDismissed: true,
      mutedInApp: ["system"],
    });
  });
});

describe("PATCH /api/profile/preferences — Customize Home", () => {
  it("stores the order and the hidden sections", async () => {
    const res = await patch({ homeOrder: ["activity", "needs-you"], homeHidden: ["whats-new"] });
    expect(res.status).toBe(200);
    expect(row(0).preferences).toMatchObject({
      homeOrder: ["activity", "needs-you"],
      homeHidden: ["whats-new"],
      density: "compact",
    });
  });

  it("refuses a section Home does not have", async () => {
    expect((await patch({ homeHidden: ["horoscope"] })).status).toBe(400);
  });
});

describe("PATCH /api/profile/preferences — the person's timezone", () => {
  it("stores a chosen zone, and null for Automatic", async () => {
    expect(await (await patch({ timezone: "Europe/Kyiv" })).json()).toMatchObject({
      preferences: { timezone: "Europe/Kyiv" },
    });
    expect(await (await patch({ timezone: null })).json()).toMatchObject({
      preferences: { timezone: null },
    });
  });

  it("refuses a name that is not a zone", async () => {
    expect((await patch({ timezone: "Arizona time" })).status).toBe(400);
  });
});
