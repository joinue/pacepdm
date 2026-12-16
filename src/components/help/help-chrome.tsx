import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "@/components/icons";
import { HelpSearch } from "./help-search";

/** A page title in the help center: "Check out and check in | PACE PDM Help". */
export function helpMetadata({
  path,
  title,
  description,
}: {
  /** The page's path, `/help/...`. */
  path: string;
  title: string;
  description: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, siteName: "PACE PDM", type: "article", url: path },
  };
}

export function helpTitle(page: string): string {
  return `${page} | PACE PDM Help`;
}

/**
 * The row above a topic or an article: where you are in the help center on
 * the left, search on the right.
 */
export function HelpTrail({ trail }: { trail: { href: string; label: string }[] }) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"
      >
        <Link href="/help" className="transition-colors hover:text-foreground">
          Help center
        </Link>
        {trail.map((crumb) => (
          <span key={crumb.href} className="flex items-center gap-1.5">
            <ChevronRight className="size-3.5" />
            <Link href={crumb.href} className="transition-colors hover:text-foreground">
              {crumb.label}
            </Link>
          </span>
        ))}
      </nav>
      <HelpSearch variant="bar" className="sm:w-64" />
    </div>
  );
}

/** A list of articles as rows: a topic's articles, related articles, popular ones. */
export function HelpArticleRows({
  rows,
}: {
  rows: { href: string; title: string; detail: string }[];
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      {rows.map((row) => (
        <Link
          key={row.href}
          href={row.href}
          className="group flex items-center gap-3 border-b border-border px-5 py-4 transition-colors last:border-b-0 hover:bg-muted"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-foreground">{row.title}</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">{row.detail}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
        </Link>
      ))}
    </div>
  );
}
