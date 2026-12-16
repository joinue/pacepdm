import { articleSections } from "./blocks";
import { changesAndApprovals } from "./categories/changes-and-approvals";
import { gettingStarted } from "./categories/getting-started";
import { partsAndBoms } from "./categories/parts-and-boms";
import { projects } from "./categories/projects";
import { releases } from "./categories/releases";
import { troubleshooting } from "./categories/troubleshooting";
import { vault } from "./categories/vault";
import { vendors } from "./categories/vendors";
import { workspaceAdmin } from "./categories/workspace-admin";
import { yourAccount } from "./categories/your-account";
import type { HelpArticle, HelpArticlePayload, HelpCategory, HelpSearchDoc } from "./types";

export type {
  HelpArticle,
  HelpArticlePayload,
  HelpBlock,
  HelpCategory,
  HelpSearchDoc,
  HelpSearchSection,
} from "./types";

/** Canonical order. The hub, the sitemap and search all follow it. It follows the sidebar. */
export const HELP_CATEGORIES: HelpCategory[] = [
  gettingStarted,
  vault,
  partsAndBoms,
  changesAndApprovals,
  releases,
  projects,
  vendors,
  workspaceAdmin,
  yourAccount,
  troubleshooting,
];

export function getHelpCategory(slug: string): HelpCategory | undefined {
  return HELP_CATEGORIES.find((c) => c.slug === slug);
}

export function getHelpArticle(
  categorySlug: string,
  articleSlug: string
): { category: HelpCategory; article: HelpArticle } | undefined {
  const category = getHelpCategory(categorySlug);
  const article = category?.articles.find((a) => a.slug === articleSlug);
  return category && article ? { category, article } : undefined;
}

export function helpCategoryHref(category: Pick<HelpCategory, "slug">): string {
  return `/help/${category.slug}`;
}

export function helpArticleHref(
  category: Pick<HelpCategory, "slug">,
  article: Pick<HelpArticle, "slug">
): string {
  return `/help/${category.slug}/${article.slug}`;
}

/** An article's `"category/article"` ref: what `related` lists and what the in-app sheet asks for. */
export function helpArticleRef(
  category: Pick<HelpCategory, "slug">,
  article: Pick<HelpArticle, "slug">
): string {
  return `${category.slug}/${article.slug}`;
}

/** Resolve a `"category/article"` ref, or undefined. */
export function resolveHelpRef(
  ref: string
): { category: HelpCategory; article: HelpArticle } | undefined {
  const [categorySlug, articleSlug] = ref.split("/");
  if (!categorySlug || !articleSlug) return undefined;
  return getHelpArticle(categorySlug, articleSlug);
}

/**
 * How many articles the hub lists under "Popular articles". The cap lives here
 * and a test holds the flagged set to it, so a `popular` flag can never be set
 * and silently not shown.
 */
export const POPULAR_HELP_LIMIT = 6;

export function popularHelpArticles(): { category: HelpCategory; article: HelpArticle }[] {
  return HELP_CATEGORIES.flatMap((category) =>
    category.articles.filter((a) => a.popular).map((article) => ({ category, article }))
  );
}

/** Every article, in canonical order, for the sitemap and static params. */
export function allHelpArticles(): { category: HelpCategory; article: HelpArticle }[] {
  return HELP_CATEGORIES.flatMap((category) =>
    category.articles.map((article) => ({ category, article }))
  );
}

/** The search index served at `/api/help/search-index`. */
export function buildHelpSearchIndex(): HelpSearchDoc[] {
  return allHelpArticles().map(({ category, article }) => ({
    title: article.title,
    summary: article.summary,
    href: helpArticleHref(category, article),
    category: category.title,
    keywords: (article.keywords ?? []).join(" "),
    sections: articleSections(article),
  }));
}

/** One article as the in-app help sheet reads it. */
export function helpArticlePayload(
  category: HelpCategory,
  article: HelpArticle
): HelpArticlePayload {
  return {
    ref: helpArticleRef(category, article),
    title: article.title,
    summary: article.summary,
    category: { slug: category.slug, title: category.title },
    body: article.body,
  };
}
