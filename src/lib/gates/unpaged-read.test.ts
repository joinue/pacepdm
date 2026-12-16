import { describe, it, expect } from "vitest";
// The matcher behind lint:conventions' `unpaged-read` rule. A gate's passing
// result is worthless until its failing result is shown, so each case below
// that should fail is asserted to fail.
import { findUnpagedReads } from "../../../scripts/lib/unpaged-read.mjs";

const flags = (source: string) => findUnpagedReads(source).length;

describe("unpaged-read", () => {
  describe("flags a read with nothing bounding it", () => {
    it.each([
      ["a plain read", `const { data } = await db.from("files").select("id").eq("folderId", id);`],
      [
        "a read split over lines",
        `const { data } = await db
          .from("bom_items")
          .select("*")
          .eq("bomId", bomId)
          .order("sortOrder");`,
      ],
      ["an .in() read", `const { data } = await db.from("parts").select("id").in("id", ids);`],
      [
        "a read assigned and awaited with no bound",
        `let q = db.from("parts").select("*").is("deletedAt", null);
         if (term) q = q.ilike("name", term);
         const { data } = await q;`,
      ],
      [
        "a count fetched as rows",
        `const { data } = await db.from("notifications").select("type").eq("userId", u);`,
      ],
    ])("%s", (_, source) => {
      expect(flags(source)).toBe(1);
    });
  });

  describe("lets a bounded read through", () => {
    it.each([
      ["a single row", `await db.from("parts").select("*").eq("id", id).single();`],
      ["a maybe-single row", `await db.from("parts").select("*").eq("id", id).maybeSingle();`],
      ["a limit", `await db.from("files").select("*").order("updatedAt").limit(50);`],
      [
        "a head count",
        `await db.from("parts").select("*", { count: "exact", head: true }).eq("tenantId", t);`,
      ],
      [
        "a paged read",
        `await selectAll((from, to) =>
           db.from("bom_items").select("*").eq("bomId", id).order("id").range(from, to));`,
      ],
      [
        "a query limited later through its variable",
        `let query = db.from("parts").select("*").order("partNumber");
         if (q) query = query.or(filter);
         const { data } = await query.limit(200);`,
      ],
      [
        "a query built in a function that is ranged",
        `const build = (withCount: boolean) => {
           let query = db.from("parts").select("*").order("id");
           return query;
         };
         const { data } = await build(true).range(0, 999);`,
      ],
      [
        "a write that returns its row",
        `const { data } = await db.from("parts").insert(row).select().single();`,
      ],
      [
        "a write that returns rows",
        `const { data } = await db.from("parts").update(patch).eq("id", id).select("id");`,
      ],
      ["a table bounded by construction", `const { data } = await db.from("roles").select("*");`],
    ])("%s", (_, source) => {
      expect(flags(source)).toBe(0);
    });
  });

  it("reports the statement's first line, where an allow comment goes", () => {
    const source = `x();\nconst { data } = await db\n  .from("files")\n  .select("*");`;
    const [hit] = findUnpagedReads(source);
    expect(source.slice(0, hit.index).split("\n").length).toBe(2);
  });
});
