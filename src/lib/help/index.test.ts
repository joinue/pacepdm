import { describe, expect, it } from "vitest";
import { HELP_LINK_RE, articleHeadings, helpBlockTexts } from "./blocks";
import {
  HELP_CATEGORIES,
  POPULAR_HELP_LIMIT,
  allHelpArticles,
  buildHelpSearchIndex,
  getHelpArticle,
  helpArticleRef,
  popularHelpArticles,
  resolveHelpRef,
} from "./index";

// What keeps the articles honest: every link lands, every slug is unique, and
// the hub shows everything it is told to. docs/plans/help-center.md.

/** Every string a reader sees in an article, with where it sits. */
function articleTexts() {
  return allHelpArticles().flatMap(({ category, article }) => {
    const ref = helpArticleRef(category, article);
    return [
      { where: `${ref} title`, text: article.title },
      { where: `${ref} summary`, text: article.summary },
      ...article.body.flatMap((block, i) =>
        helpBlockTexts(block).map((text) => ({ where: `${ref} body[${i}]`, text }))
      ),
    ];
  });
}

function inlineLinks() {
  return articleTexts().flatMap(({ where, text }) =>
    [...text.matchAll(HELP_LINK_RE)].map((m) => ({ where, label: m[1], href: m[2] }))
  );
}

/** A `/help/<category>/<article>[#section]` href resolved, or the reason it does not. */
function resolveHelpHref(href: string): string | null {
  const [path, section] = href.split("#");
  const parts = path.split("/").filter(Boolean);
  if (parts[0] !== "help") return "not a help link";
  if (parts.length === 1) return section ? "the hub has no sections" : null;
  if (parts.length === 2) {
    return HELP_CATEGORIES.some((c) => c.slug === parts[1]) && !section ? null : "no such topic";
  }
  const found = parts.length === 3 ? getHelpArticle(parts[1], parts[2]) : undefined;
  if (!found) return "no such article";
  if (section && !articleHeadings(found.article).some((h) => h.id === section)) {
    return `no heading #${section}`;
  }
  return null;
}

describe("help articles", () => {
  it("has at least one article in every topic", () => {
    for (const category of HELP_CATEGORIES)
      expect(category.articles.length, category.slug).toBeGreaterThan(0);
  });

  it("gives every topic and article a unique slug", () => {
    const topics = HELP_CATEGORIES.map((c) => c.slug);
    expect(new Set(topics).size).toBe(topics.length);
    for (const category of HELP_CATEGORIES) {
      const slugs = category.articles.map((a) => a.slug);
      expect(new Set(slugs).size, category.slug).toBe(slugs.length);
      for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });

  it("gives every heading in an article a unique anchor", () => {
    for (const { category, article } of allHelpArticles()) {
      const ids = articleHeadings(article).map((h) => h.id);
      expect(new Set(ids).size, helpArticleRef(category, article)).toBe(ids.length);
    }
  });

  it("resolves every related article, and none lists itself", () => {
    for (const { category, article } of allHelpArticles()) {
      const ref = helpArticleRef(category, article);
      for (const related of article.related ?? []) {
        expect(resolveHelpRef(related), `${ref} -> ${related}`).toBeDefined();
        expect(related, ref).not.toBe(ref);
      }
    }
  });

  // The pages are public, so an article links to other help pages, or out of
  // the site. A path into the app (/vault) would send a reader who is not
  // signed in to a login page; an article names the place instead.
  it("links only to help pages that exist, or out of the site", () => {
    for (const link of inlineLinks()) {
      if (/^(https:|mailto:)/.test(link.href)) continue;
      expect(resolveHelpHref(link.href), `${link.where}: ${link.href}`).toBeNull();
    }
  });

  it("writes no em dashes (copy-style)", () => {
    for (const { where, text } of articleTexts()) expect(text, where).not.toContain("—");
  });

  it("flags no more popular articles than the hub shows", () => {
    expect(popularHelpArticles().length).toBeLessThanOrEqual(POPULAR_HELP_LIMIT);
  });

  it("indexes every article for search", () => {
    const index = buildHelpSearchIndex();
    expect(index).toHaveLength(allHelpArticles().length);
    for (const doc of index) expect(doc.sections.length, doc.href).toBeGreaterThan(0);
  });
});

describe("resolveHelpHref", () => {
  it("refuses an article or a section that does not exist", () => {
    const { category, article } = allHelpArticles()[0];
    expect(resolveHelpHref(`/help/${category.slug}/${article.slug}`)).toBeNull();
    expect(resolveHelpHref(`/help/${category.slug}/not-an-article`)).toBe("no such article");
    expect(resolveHelpHref(`/help/${category.slug}/${article.slug}#not-a-heading`)).toBe(
      "no heading #not-a-heading"
    );
    expect(resolveHelpHref("/vault")).toBe("not a help link");
  });
});
