import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { ChevronRight, EcosIcon, FileText, IssuesIcon, LeadTimesIcon } from "@/components/icons";
import type { ScopedDb } from "@/lib/tenant-db";
import type { SectionSwitches } from "@/lib/workspace-sections";
import {
  CHECKOUT_STALE_DAYS,
  ECO_APPROVED_STALE_DAYS,
  loadTeamQueues,
  workableQueues,
  type TeamQueueCaller,
  type TeamQueueKind,
} from "./team-queues-items";

/** Check 1: there is a queue this person can work. Pure, no queries. */
export function available(caller: TeamQueueCaller, sections: SectionSwitches): boolean {
  return workableQueues(caller, sections).length > 0;
}

const ICONS: Record<TeamQueueKind, React.ComponentType<{ className?: string }>> = {
  issues: IssuesIcon,
  "lead-times": LeadTimesIcon,
  ecos: EcosIcon,
  checkouts: FileText,
};

function plural(n: number, one: string, many: string) {
  return n === 1 ? `1 ${one}` : `${n} ${many}`;
}

const LABELS: Record<TeamQueueKind, (n: number) => string> = {
  issues: (n) => `${plural(n, "new issue", "new issues")} nobody has picked up`,
  "lead-times": (n) => `${plural(n, "lead time", "lead times")} flagged for a check`,
  ecos: (n) =>
    `${plural(n, "ECO", "ECOs")} approved ${ECO_APPROVED_STALE_DAYS}+ days ago, not implemented`,
  checkouts: (n) => `${plural(n, "file", "files")} checked out for ${CHECKOUT_STALE_DAYS}+ days`,
};

const DAY = 86_400_000;

export async function TeamQueues({
  db,
  caller,
  sections,
}: {
  db: ScopedDb;
  caller: TeamQueueCaller;
  sections: SectionSwitches;
}) {
  const now = new Date();
  const lines = await loadTeamQueues(db, caller, sections, now);
  if (lines.length === 0) return null;

  return (
    <section aria-labelledby="team-queues" className="space-y-2">
      <SectionLabel id="team-queues">Team queues</SectionLabel>
      <div className="divide-y">
        {lines.map((line) => {
          const Icon = ICONS[line.kind];
          const days = Math.max(
            0,
            Math.floor((now.getTime() - new Date(line.oldest.since).getTime()) / DAY)
          );
          const oldest = line.oldest.detail
            ? `${line.oldest.title} · ${line.oldest.detail}`
            : line.oldest.title;
          return (
            <Link
              key={line.kind}
              href={line.href}
              className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors outline-none hover:bg-fill focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:ring-inset"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                <Icon className="size-4 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold tracking-tight">
                  {LABELS[line.kind](line.count)}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {line.count === 1 ? oldest : `Oldest: ${oldest}`}
                </div>
              </div>
              <Badge variant="muted" className="shrink-0 text-3xs">
                {days === 0 ? "Today" : plural(days, "day", "days")}
              </Badge>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
