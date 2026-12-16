import type { MetadataRoute } from "next";
import { HELP_CATEGORIES, allHelpArticles, helpArticleHref, helpCategoryHref } from "@/lib/help";
import { siteOrigin } from "@/lib/site-url";

// The public site's pages: marketing, the legal pages and every help page.
// The app itself is behind a sign-in and is not listed.
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  const paths = [
    "/",
    "/privacy",
    "/terms",
    "/help",
    ...HELP_CATEGORIES.map(helpCategoryHref),
    ...allHelpArticles().map(({ category, article }) => helpArticleHref(category, article)),
  ];
  return paths.map((path) => ({ url: `${origin}${path === "/" ? "" : path}` }));
}
