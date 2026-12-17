import type { IconType } from "@/components/icons";

// The help center is typed data: each category is a file under `categories/`
// and the routes under `src/app/help/` render it. Article bodies are typed
// blocks, not markdown, so the renderer stays small, the content cannot drift
// into formatting nobody styled, and the tests can check every link and
// heading. Inline links inside block text are written `[label](href)`.
// docs/plans/help-center.md.

export type HelpBlock =
  /** A paragraph. Supports `[label](href)` inline links. */
  | { type: "p"; text: string }
  /** A section heading. Its anchor is `slugifyHeading(text)`. */
  | { type: "h2"; text: string }
  /** An ordered how-to list. Items support inline links. */
  | { type: "steps"; items: string[] }
  /** An unordered list. Items support inline links. */
  | { type: "list"; items: string[] }
  /** A highlighted aside: a caveat, a tip, a thing that surprises people. */
  | { type: "note"; text: string }
  /**
   * A picture of the screen the words around it describe.
   *
   * `shot` names a file in `public/images/help/` without its extension. Every
   * picture is taken by `npm run help:shots` from the E2E workspace, so one
   * command redraws them all when the app changes its look, and nobody keeps
   * screenshots current by hand. The script records each picture's size in
   * `shots.json`; `shots.test.ts` fails on a name with no file.
   *
   * `alt` says what the picture shows to somebody who cannot see it, in a
   * sentence. `caption` (optional) supports inline links.
   */
  | { type: "image"; shot: string; alt: string; caption?: string };

export interface HelpArticle {
  slug: string;
  title: string;
  /** One or two sentences, shown on cards, in search results and as the page's description. */
  summary: string;
  /** Extra search terms that are not in the title or summary. */
  keywords?: string[];
  /** Listed on the hub under "Popular articles". Keep it scarce (POPULAR_HELP_LIMIT). */
  popular?: boolean;
  body: HelpBlock[];
  /** Cross-links as `"category-slug/article-slug"`, shown under the article. */
  related?: string[];
}

export interface HelpCategory {
  slug: string;
  title: string;
  blurb: string;
  icon: IconType;
  articles: HelpArticle[];
}

/** One article in the search index (`/api/help/search-index`). Serializable: no icon. */
export interface HelpSearchDoc {
  title: string;
  summary: string;
  href: string;
  category: string;
  keywords: string;
  /**
   * The body's prose, links reduced to their labels, one entry per section.
   * Searched at a low weight, and kept by section so a result can quote the
   * line that matched and open on its heading.
   */
  sections: HelpSearchSection[];
}

export interface HelpSearchSection {
  /** The heading's anchor, or null for the lines above the first heading. */
  id: string | null;
  heading: string | null;
  text: string;
}

/** One article as the in-app help sheet reads it (`/api/help/articles/...`). */
export interface HelpArticlePayload {
  /** `"category-slug/article-slug"`. */
  ref: string;
  title: string;
  summary: string;
  category: { slug: string; title: string };
  body: HelpBlock[];
}
