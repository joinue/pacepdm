import { NextResponse } from "next/server";
import { withPublicRoute } from "@/lib/api-route";
import { buildHelpSearchIndex } from "@/lib/help";

// The help center's search index: every article's title, summary, keywords
// and prose by section. Built at build time and served as a static file, so a
// help page does not carry it in its HTML and fetches it only when someone
// reaches for a search field. Public, like the articles it indexes, and
// served on both hosts, since the app's search will read it too.
export const dynamic = "force-static";

export const GET = withPublicRoute({ name: "GET /api/help/search-index" }, async () =>
  NextResponse.json(buildHelpSearchIndex())
);
