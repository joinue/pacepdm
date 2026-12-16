import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * A link from an app screen to the help article that explains it. Inside the
 * app it opens the article in the help panel over the screen
 * (`HelpSheetProvider`); anywhere else it is a link to the article's page.
 *
 * `article` is `"category/slug"` and `section` a heading's anchor.
 * `src/lib/help/app-links.test.ts` fails when either does not exist. Use one
 * per screen or section at most, where a sentence of UI copy is not enough.
 */
export function HelpArticleLink({
  article,
  section,
  children,
  className,
}: {
  article: string;
  section?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Link
      href={`/help/${article}${section ? `#${section}` : ""}`}
      // In the app a click opens the help panel, so the page is never
      // navigated to. A prefetch went to app.pacepdm.com/help/..., was
      // redirected to pacepdm.com, and the browser blocked the cross-site
      // redirect: a console error on every screen with a help link.
      prefetch={false}
      className={cn("font-medium text-primary hover:underline", className)}
    >
      {children}
    </Link>
  );
}
