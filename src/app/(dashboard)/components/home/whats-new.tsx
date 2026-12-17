import Link from "next/link";
import { SectionLabel } from "@/components/ui/section-label";
import { FormattedDate } from "@/components/ui/formatted-date";
import { ChevronRight, ReleasesIcon, UpdatesIcon } from "@/components/icons";
import type { ScopedDb } from "@/lib/tenant-db";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { UPDATES_PATH } from "@/lib/change-log";
import { loadWhatsNew } from "./whats-new-items";

/**
 * Everyone may have it: any session reads releases, and Updates when the
 * workspace has it on. It renders nothing when there is nothing new.
 */
export function available(): boolean {
  return true;
}

function Row({
  href,
  icon: Icon,
  title,
  detail,
  date,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  detail: string;
  date: string;
}) {
  return (
    <Link
      href={href}
      className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors outline-none hover:bg-fill focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:ring-inset"
    >
      <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
        <Icon className="size-4 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold tracking-tight">{title}</div>
        <div className="truncate text-xs text-muted-foreground">{detail}</div>
      </div>
      <FormattedDate
        date={date}
        variant="date"
        className="shrink-0 text-xs tabular-nums text-muted-foreground"
      />
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

export async function WhatsNew({
  db,
  callerId,
  sections,
}: {
  db: ScopedDb;
  callerId: string;
  sections: SectionSwitches;
}) {
  const { posts, morePosts, releases } = await loadWhatsNew(db, callerId, sections);
  if (posts.length === 0 && releases.length === 0) return null;

  return (
    <section aria-labelledby="whats-new" className="space-y-2">
      <SectionLabel id="whats-new">What&apos;s new</SectionLabel>
      <div className="divide-y">
        {posts.map((post) => (
          <Row
            key={`post:${post.id}`}
            href={post.href}
            icon={UpdatesIcon}
            title={post.title}
            detail={[post.category, post.author].filter(Boolean).join(" · ")}
            date={post.createdAt}
          />
        ))}
        {releases.map((release) => (
          <Row
            key={`release:${release.id}`}
            href={release.href}
            icon={ReleasesIcon}
            title={release.name}
            detail={
              // A release is often named after its ECO; say the number once.
              release.ecoNumber && !release.name.includes(release.ecoNumber)
                ? `Released · ${release.ecoNumber}`
                : "Released"
            }
            date={release.releasedAt}
          />
        ))}
      </div>
      {morePosts > 0 && (
        <Link
          href={UPDATES_PATH}
          className="inline-block pt-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {morePosts} more unread {morePosts === 1 ? "update" : "updates"} →
        </Link>
      )}
    </section>
  );
}
