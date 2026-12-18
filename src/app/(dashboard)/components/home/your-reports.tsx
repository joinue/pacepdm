import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { ChevronRight, IssuesIcon, LeadTimesIcon } from "@/components/icons";
import type { ScopedDb } from "@/lib/tenant-db";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { loadYourReports, type ReportItem } from "./your-reports-items";

/**
 * Check 1: the workspace has Issues or Lead times on. Anyone can report an
 * issue or have asked about a lead time, so no permission is needed to see
 * what came back.
 */
export function available(sections: SectionSwitches): boolean {
  return sections.issues || sections.leadTimes;
}

const DAY = 86_400_000;

function badge(
  item: ReportItem,
  now: Date
): { label: string; variant: "info" | "success" | "muted" } {
  if (item.state === "news") return { label: "New", variant: "info" };
  if (item.state === "answered") return { label: "Answered", variant: "success" };
  const days = Math.max(0, Math.floor((now.getTime() - new Date(item.since).getTime()) / DAY));
  return {
    label: days === 0 ? "Asked today" : `Waiting ${days} ${days === 1 ? "day" : "days"}`,
    variant: "muted",
  };
}

export async function YourReports({
  db,
  callerId,
  sections,
}: {
  db: ScopedDb;
  callerId: string;
  sections: SectionSwitches;
}) {
  const now = new Date();
  const { items, more } = await loadYourReports(db, callerId, sections, now);
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="your-reports" className="space-y-2">
      <SectionLabel id="your-reports">Your reports and requests</SectionLabel>
      <div className="divide-y">
        {items.map((item) => {
          const Icon = item.kind === "issue" ? IssuesIcon : LeadTimesIcon;
          const { label, variant } = badge(item, now);
          return (
            <Link
              key={item.key}
              href={item.href}
              className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors outline-none hover:bg-fill focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:ring-inset"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                <Icon className="size-4 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold tracking-tight">{item.title}</div>
                {item.detail && (
                  <div className="truncate text-xs text-muted-foreground">{item.detail}</div>
                )}
              </div>
              <Badge variant={variant} className="shrink-0 text-3xs">
                {label}
              </Badge>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          );
        })}
      </div>
      {more > 0 && (
        <Link
          href={sections.issues ? "/issues?tab=reported" : "/lead-times"}
          className="inline-block pt-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {more} more →
        </Link>
      )}
    </section>
  );
}
