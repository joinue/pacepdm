import { NextResponse } from "next/server";
import { notFound, withPublicRoute } from "@/lib/api-route";
import { allHelpArticles, getHelpArticle, helpArticlePayload } from "@/lib/help";
import { z } from "@/lib/validation";

// One help article as JSON, for the in-app help sheet (docs/plans/help-center.md,
// Stage 2). One static file per article, the same set the article pages
// prerender: opening the sheet costs one small cached file and no function runs.
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return allHelpArticles().map(({ category, article }) => ({
    category: category.slug,
    slug: article.slug,
  }));
}

const Params = z.object({ category: z.string(), slug: z.string() });

export const GET = withPublicRoute(
  { name: "GET /api/help/articles", params: Params },
  async ({ params }) => {
    const found = getHelpArticle(params.category, params.slug);
    if (!found) throw notFound("No help article at that address.");
    return NextResponse.json(helpArticlePayload(found.category, found.article));
  }
);
