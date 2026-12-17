import { describe, expect, it } from "vitest";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { loadWhatsNew, postTitle, WHATS_NEW_LIMIT } from "./whats-new-items";
import { fakeScopedDb } from "./fake-scoped-db";

const NOW = new Date("2026-12-17T12:00:00Z");
const ON: SectionSwitches = { projects: true, changeLog: true, leadTimes: true, issues: true };
const UPDATES_OFF: SectionSwitches = { ...ON, changeLog: false };

const post = (id: string) => ({
  id,
  body: `Post ${id}\nmore detail`,
  category: "GENERAL",
  createdAt: "2026-12-16T09:00:00Z",
  author: { fullName: "Dana" },
});

describe("postTitle", () => {
  it("is the first line, cut short when long", () => {
    expect(postTitle("  New bracket drawing\nDetails follow")).toBe("New bracket drawing");
    expect(postTitle("x".repeat(200))).toHaveLength(120);
  });
});

describe("loadWhatsNew", () => {
  it("lists posts you have not read, by others, and counts the unread beyond the limit", async () => {
    const posts = Array.from({ length: WHATS_NEW_LIMIT + 3 }, (_, i) => post(`p${i}`));
    const f = fakeScopedDb({
      change_log_posts: { data: posts },
      change_log_reads: { data: [{ postId: "p0" }] },
    });
    const result = await loadWhatsNew(f.db, "u1", ON, NOW);
    expect(result.posts.map((p) => p.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(result.posts[0]).toMatchObject({
      title: "Post p1",
      author: "Dana",
      href: "/updates?post=p1",
    });
    expect(result.morePosts).toBe(2);
    const read = f.reads.find((r) => r.table === "change_log_posts")!;
    // Not your own, but a post whose author has left (null) still counts.
    expect(read.calls).toContainEqual(["or", ["authorId.is.null,authorId.neq.u1"]]);
    expect(read.calls).toContainEqual(["is", ["deletedAt", null]]);
  });

  it("reads no posts when the workspace has Updates off, and still lists releases", async () => {
    const f = fakeScopedDb({
      releases: {
        data: [
          { id: "r1", name: "Bracket Rev B", ecoNumber: "ECO-0012", releasedAt: "2026-12-15" },
        ],
      },
    });
    const result = await loadWhatsNew(f.db, "u1", UPDATES_OFF, NOW);
    expect(f.tablesRead()).not.toContain("change_log_posts");
    expect(result.releases).toEqual([
      expect.objectContaining({ name: "Bracket Rev B", href: "/releases/r1" }),
    ]);
  });

  it("throws when a read fails, rather than saying there is nothing new", async () => {
    const f = fakeScopedDb({ releases: { data: [], error: { message: "boom" } } });
    await expect(loadWhatsNew(f.db, "u1", ON, NOW)).rejects.toThrow(
      "Home could not read recent releases: boom"
    );
  });

  it("does not ask about reads when there are no recent posts", async () => {
    const f = fakeScopedDb({});
    expect(await loadWhatsNew(f.db, "u1", ON, NOW)).toEqual({
      posts: [],
      morePosts: 0,
      releases: [],
    });
    expect(f.tablesRead()).not.toContain("change_log_reads");
  });
});
