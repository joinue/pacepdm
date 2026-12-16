/** What the in-app help panel is asked to show. */
export interface HelpSheetTarget {
  /** `"category-slug/article-slug"`. */
  article: string;
  /** A heading's anchor to open on, when the link named one. */
  section?: string;
}

const ARTICLE_PATH = /^\/help\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/;

/**
 * The article a link points at, or null when it is not a link to one: the
 * hub (`/help`), a topic (`/help/vault`), another site, an app route. Only the
 * relative form counts, which is how the app spells every help link.
 */
export function helpSheetTarget(href: string | null | undefined): HelpSheetTarget | null {
  if (!href || !href.startsWith("/help/")) return null;
  const [withoutHash, hash] = href.split("#");
  const [path] = withoutHash.split("?");
  const match = ARTICLE_PATH.exec(path);
  if (!match) return null;
  const target: HelpSheetTarget = { article: `${match[1]}/${match[2]}` };
  if (hash) target.section = hash;
  return target;
}

/** The article's own page, for "Open in the help center". */
export function helpSheetPageHref(target: HelpSheetTarget): string {
  return `/help/${target.article}${target.section ? `#${target.section}` : ""}`;
}
