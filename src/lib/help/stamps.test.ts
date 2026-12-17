import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { HELP_CATEGORIES, helpArticleRef } from "./index";
import { formatHelpDate, helpArticleUpdated, planHelpStamps, type HelpStamp } from "./stamps";
import type { HelpArticle } from "./types";
import stamps from "./updated.json";

// The gate behind every article's "Updated" date, and the tool that fixes it:
// `npm run help:stamp` runs this file with HELP_STAMP=1, which writes
// `updated.json` instead of checking it. See `stamps.ts`.

const WRITE = process.env.HELP_STAMP === "1";
const STAMP_FILE = path.join(process.cwd(), "src/lib/help/updated.json");

/** A fingerprint of the words a reader sees: the title, the summary and the
 * body's prose. Keywords and related links are not what "updated" means, and
 * neither is a picture: `npm run help:shots` redraws them whenever the app
 * changes its look, which says nothing about the article. */
function contentHash(article: HelpArticle): string {
  const words = article.body.filter((block) => block.type !== "image");
  return createHash("sha256")
    .update(JSON.stringify([article.title, article.summary, words]))
    .digest("hex")
    .slice(0, 12);
}

function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

describe("help article stamps", () => {
  it("dates every article for the words it has now", () => {
    const articles = HELP_CATEGORIES.flatMap((category) =>
      category.articles.map((article) => ({
        ref: helpArticleRef(category, article),
        hash: contentHash(article),
      }))
    );
    const { next, stale, orphans } = planHelpStamps(
      articles,
      stamps as Record<string, HelpStamp>,
      today()
    );

    if (WRITE) {
      writeFileSync(STAMP_FILE, `${JSON.stringify(next, null, 2)}\n`);
      return;
    }

    expect(
      stale,
      "These articles changed since they were last dated. Run `npm run help:stamp` and commit updated.json."
    ).toEqual([]);
    expect(
      orphans,
      "These stamps are for articles that no longer exist. Run `npm run help:stamp` and commit updated.json."
    ).toEqual([]);
  });

  it("gives every article a date to show", () => {
    if (WRITE) return;
    for (const category of HELP_CATEGORIES) {
      for (const article of category.articles) {
        const ref = helpArticleRef(category, article);
        expect(helpArticleUpdated(ref), ref).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });
});

describe("planHelpStamps", () => {
  const current: Record<string, HelpStamp> = {
    "a/kept": { updated: "2026-07-02", hash: "aaa" },
    "a/edited": { updated: "2026-07-02", hash: "old" },
    "a/backdated": { updated: "2026-08-15", hash: null },
    "a/removed": { updated: "2026-07-02", hash: "zzz" },
  };
  const plan = planHelpStamps(
    [
      { ref: "a/kept", hash: "aaa" },
      { ref: "a/edited", hash: "new" },
      { ref: "a/backdated", hash: "bbb" },
      { ref: "a/brand-new", hash: "ccc" },
    ],
    current,
    "2026-11-11"
  );

  it("leaves an unchanged article's date alone", () => {
    expect(plan.next["a/kept"]).toEqual({ updated: "2026-07-02", hash: "aaa" });
    expect(plan.stale).not.toContain("a/kept");
  });

  // The failing half of the gate: an edit nobody stamped is reported.
  it("flags an edited article and re-dates it today", () => {
    expect(plan.stale).toContain("a/edited");
    expect(plan.next["a/edited"]).toEqual({
      updated: "2026-11-11",
      hash: "new",
    });
  });

  it("flags a new article and dates it today", () => {
    expect(plan.stale).toContain("a/brand-new");
    expect(plan.next["a/brand-new"].updated).toBe("2026-11-11");
  });

  it("adopts a date a person set by hand", () => {
    expect(plan.next["a/backdated"]).toEqual({
      updated: "2026-08-15",
      hash: "bbb",
    });
  });

  it("reports a stamp whose article is gone, and drops it", () => {
    expect(plan.orphans).toEqual(["a/removed"]);
    expect(plan.next["a/removed"]).toBeUndefined();
  });
});

describe("formatHelpDate", () => {
  it("spells the day out, whatever the reader's time zone", () => {
    expect(formatHelpDate("2026-11-11")).toBe("November 11, 2026");
    expect(formatHelpDate("2026-01-01")).toBe("January 1, 2026");
  });
});
