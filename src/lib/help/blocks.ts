import type { HelpArticle, HelpBlock, HelpSearchSection } from "./types";

// Pure reads over an article's typed blocks, shared by the page, the search
// index and the tests, so none of them walks the block union on its own and
// misses a kind.

/** Kebab-case a heading into its anchor, so a link or a search result can land
 * on the section (`/help/vault/check-out-and-check-in#undo-a-check-out`). */
export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Every string a person reads in a block, in reading order. */
export function helpBlockTexts(block: HelpBlock): string[] {
  switch (block.type) {
    case "steps":
    case "list":
      return block.items;
    case "image":
      return block.caption ? [block.caption] : [];
    default:
      return [block.text];
  }
}

/**
 * How many sections an article needs before its page lists them ("On this
 * page"). Under this it fits on a screen or two, and the list is one more
 * thing to read past.
 */
export const HELP_TOC_MIN_SECTIONS = 3;

/** An article's headings with their anchors, in page order. */
export function articleHeadings(
  article: Pick<HelpArticle, "body">
): { id: string; text: string }[] {
  return article.body.flatMap((block) =>
    block.type === "h2" ? [{ id: slugifyHeading(block.text), text: block.text }] : []
  );
}

/** `[label](href)`, the one piece of inline syntax an article may use. */
export const HELP_LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g;

/** Strip inline links down to their labels, for plain-text uses. */
export function plainHelpText(text: string): string {
  return text.replace(HELP_LINK_RE, "$1");
}

/**
 * The body's prose split at its headings, links reduced to labels. The lines
 * above the first heading are a section with no anchor.
 */
export function articleSections(article: Pick<HelpArticle, "body">): HelpSearchSection[] {
  const sections: HelpSearchSection[] = [];
  let current: { id: string | null; heading: string | null; parts: string[] } = {
    id: null,
    heading: null,
    parts: [],
  };
  const close = () => {
    if (current.parts.length > 0) {
      sections.push({
        id: current.id,
        heading: current.heading,
        text: plainHelpText(current.parts.join(" ")),
      });
    }
  };
  for (const block of article.body) {
    if (block.type === "h2") {
      close();
      current = { id: slugifyHeading(block.text), heading: block.text, parts: [] };
    } else {
      current.parts.push(...helpBlockTexts(block));
    }
  }
  close();
  return sections;
}
