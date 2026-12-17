import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The help signals endpoint takes writes from strangers, so the suite covers
// what it stores (and that it stores nobody's identity), what it refuses, and
// the rate limit.

const { inserts, insertError } = vi.hoisted(() => ({
  inserts: [] as { table: string; row: Record<string, unknown> }[],
  insertError: { current: null as unknown },
}));

vi.mock("@/lib/db", () => ({
  getServiceClient: () => ({
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => {
        inserts.push({ table, row });
        return Promise.resolve({ data: null, error: insertError.current });
      },
    }),
  }),
}));

import { POST } from "./route";

let ip = 0;

/** Each request from its own address, unless one is given, so the rate limit
 * only bites in the test about it. */
function post(body: unknown, from = `10.0.0.${++ip}`) {
  return POST(
    new NextRequest("http://localhost/api/help/signals", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", "x-forwarded-for": from },
    })
  );
}

beforeEach(() => {
  inserts.length = 0;
  insertError.current = null;
});

describe("POST /api/help/signals", () => {
  it("records that an article helped, and nothing about who said so", async () => {
    const res = await post({ kind: "helpful", articleRef: "vault/check-out-and-check-in" });
    expect(res.status).toBe(204);
    expect(inserts).toEqual([
      {
        table: "help_signals",
        row: { kind: "helpful", articleRef: "vault/check-out-and-check-in", note: null },
      },
    ]);
  });

  it("keeps the note sent with a No, trimmed", async () => {
    await post({
      kind: "not_helpful",
      articleRef: "vault/check-out-and-check-in",
      note: "  Does not say what happens to my edits.  ",
    });
    expect(inserts[0].row).toEqual({
      kind: "not_helpful",
      articleRef: "vault/check-out-and-check-in",
      note: "Does not say what happens to my edits.",
    });
  });

  it("records a search that found nothing", async () => {
    const res = await post({ kind: "no_results", searchText: " eco template " });
    expect(res.status).toBe(204);
    expect(inserts[0].row).toEqual({ kind: "no_results", searchText: "eco template" });
  });

  it("refuses an article that does not exist", async () => {
    const res = await post({ kind: "helpful", articleRef: "vault/no-such-article" });
    expect(res.status).toBe(400);
    expect(inserts).toEqual([]);
  });

  it("refuses an unknown kind and a search still being typed", async () => {
    expect((await post({ kind: "angry", articleRef: "vault/check-out-and-check-in" })).status).toBe(
      400
    );
    expect((await post({ kind: "no_results", searchText: "ec" })).status).toBe(400);
    expect(inserts).toEqual([]);
  });

  it("slows one address down", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 25; i++) {
      statuses.push(
        (await post({ kind: "no_results", searchText: `query ${i}` }, "10.9.9.9")).status
      );
    }
    expect(statuses.slice(0, 20).every((s) => s === 204)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("says nothing was saved when the database refuses", async () => {
    insertError.current = { message: "relation does not exist" };
    const res = await post({ kind: "helpful", articleRef: "vault/check-out-and-check-in" });
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("Nothing was saved");
    expect(JSON.stringify(body)).not.toContain("relation");
  });
});
