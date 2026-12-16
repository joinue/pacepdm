// Addresses the help center's static JSON is served at, kept apart from
// `./index.ts` so a client component can name them without bundling every
// article (the search palette does).

/** Every article's title, summary, keywords and prose, for search. */
export const HELP_SEARCH_INDEX_URL = "/api/help/search-index";

/** One article, for the in-app help panel. `ref` is `"category/slug"`. */
export function helpArticleUrl(ref: string): string {
  return `/api/help/articles/${ref}`;
}
