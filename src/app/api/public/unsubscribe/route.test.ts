import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { unsubscribeToken } from "@/lib/email/unsubscribe";
import { DEFAULT_EMAIL_PREFS } from "@/lib/notification-types";

/**
 * The unsubscribe link in a notification email, and a mail client's one-click
 * unsubscribe: no session, authorised by the signed token alone.
 */

const store = vi.hoisted(() => ({
  member: null as null | Record<string, unknown>,
  updates: [] as Array<{ values: Record<string, unknown>; filters: Array<[string, unknown]> }>,
}));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: store.member, error: null }) }),
      }),
      update: (values: Record<string, unknown>) => {
        const entry = { values, filters: [] as Array<[string, unknown]> };
        store.updates.push(entry);
        const chain = {
          eq: (col: string, val: unknown) => {
            entry.filters.push([col, val]);
            return chain;
          },
          then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
        };
        return chain;
      },
    }),
  }),
}));

import * as route from "./route";

const { POST } = route;

const ID = "8d0c6a8e-5b39-4c43-9e1f-2a6f1f6f0c11";

function post(token: string, scope?: "type" | "all", oneClick = false) {
  const params = new URLSearchParams({ token, ...(scope ? { scope } : {}) });
  return POST(
    new NextRequest(`http://localhost/api/public/unsubscribe?${params}`, {
      method: "POST",
      ...(oneClick
        ? {
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: "List-Unsubscribe=One-Click",
          }
        : {}),
    })
  );
}

beforeEach(() => {
  store.member = {
    id: ID,
    tenantId: "tenant-1",
    emailPrefs: { mention: false },
    tenant: { name: "Acme" },
  };
  store.updates = [];
});

describe("POST /api/public/unsubscribe", () => {
  it("turns off only the type the link was sent for, keeping the rest", async () => {
    const res = await post(unsubscribeToken({ tenantUserId: ID, type: "approval" }));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ scope: "type", label: "Approvals", workspace: "Acme" });
    expect(store.updates).toHaveLength(1);
    expect(store.updates[0].values.emailPrefs).toEqual({
      ...DEFAULT_EMAIL_PREFS,
      approval: false,
      mention: false,
    });
    expect(store.updates[0].filters).toEqual([
      ["id", ID],
      ["tenantId", "tenant-1"],
    ]);
  });

  it("turns off every notification email when asked", async () => {
    await post(unsubscribeToken({ tenantUserId: ID, type: "approval" }), "all");

    const prefs = store.updates[0].values.emailPrefs as Record<string, boolean>;
    expect(Object.values(prefs).every((on) => on === false)).toBe(true);
  });

  it("accepts a mail client's one-click form post", async () => {
    const res = await post(unsubscribeToken({ tenantUserId: ID, type: "eco" }), undefined, true);

    expect(res.status).toBe(200);
    expect((store.updates[0].values.emailPrefs as Record<string, boolean>).eco).toBe(false);
  });

  it("changes nothing for a forged or broken token", async () => {
    const res = await post("bm90LXNpZ25lZA.c2lnbmF0dXJl");

    expect(res.status).toBe(400);
    expect(store.updates).toHaveLength(0);
  });

  it("has no GET, so a link scanner opening the URL changes nothing", () => {
    expect("GET" in route).toBe(false);
  });
});
