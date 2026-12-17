import Link from "next/link";
import { HelpCircle } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * The "?" beside a page title or a dialog title: the door to the help article
 * that explains it.
 *
 * A plain link to the article's page. Inside the app, `HelpSheetProvider`
 * answers the click by opening the article in the help panel over the screen,
 * so nobody loses their place. `app-links.test.ts` fails when `article` (or
 * `section`) does not exist.
 *
 * One per page title or dialog at most. A "?" beside every field teaches
 * people to ignore them; a sentence with a `HelpArticleLink` serves a single
 * setting better.
 */
export function HelpButton({
  article,
  section,
  label,
  className,
}: {
  /** `"category-slug/article-slug"`. */
  article: string;
  /** A heading's anchor in that article, to open on. */
  section?: string;
  /** Accessible name and tooltip, said as what it explains: "How BOMs work". */
  label: string;
  className?: string;
}) {
  return (
    <Link
      href={`/help/${article}${section ? `#${section}` : ""}`}
      // In the app the panel opens instead, so there is no page worth warming,
      // and a prefetch on app.pacepdm.com is redirected to the apex and
      // blocked as a cross-site redirect.
      prefetch={false}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className
      )}
    >
      <HelpCircle className="size-4" />
    </Link>
  );
}
