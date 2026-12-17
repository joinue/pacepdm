import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "@/components/icons";
import { cn } from "@/lib/utils";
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

/** A list of articles as ruled rows: a topic's articles, related articles. */
export function HelpArticleRows({
  rows,
}: {
  rows: { href: string; title: string; detail: string }[];
}) {
  return (
    <ul className="border-t border-foreground/10">
      {rows.map((row) => (
        <li key={row.href}>
          <Link
            href={row.href}
            className="group flex items-center gap-4 border-b border-foreground/10 py-4"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-foreground transition-colors group-hover:text-primary">
                {row.title}
              </span>
              <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                {row.detail}
              </span>
            </span>
            <ArrowRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground/50 transition-all group-hover:translate-x-0.5 group-hover:text-primary"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * The left rail on a topic or an article: where this page sits among its
 * siblings, the current one marked. Desktop only; on a phone the trail and the
 * lists in the page do the same job.
 */
export function HelpRail({
  label,
  items,
}: {
  label: string;
  items: { href: string; title: string; number?: string; current: boolean }[];
}) {
  return (
    <nav aria-label={label}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <ul className="mt-3 border-l border-foreground/10">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={item.current ? "page" : undefined}
              className={cn(
                "-ml-px flex gap-2.5 border-l py-1.5 pl-4 text-sm transition-colors",
                item.current
                  ? "border-primary font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground"
              )}
            >
              {item.number ? (
                <span className="pt-0.5 font-mono text-xs text-muted-foreground/70 tabular-nums">
                  {item.number}
                </span>
              ) : null}
              <span>{item.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** A topic's place in the hub's numbering: "03". */
export function helpSectionNumber(index: number): string {
  return String(index + 1).padStart(2, "0");
}
