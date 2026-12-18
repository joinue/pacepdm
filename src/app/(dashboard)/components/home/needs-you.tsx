import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import {
  AlertTriangle,
  ApprovalsIcon,
  CheckCircle,
  ChevronRight,
  EcosIcon,
  FileText,
  IssuesIcon,
  ProjectsIcon,
} from "@/components/icons";
import type { ScopedDb } from "@/lib/tenant-db";
import type { SectionSwitches } from "@/lib/workspace-sections";
import {
  KIND_LIST,
  KIND_ORDER,
  loadNeedsYou,
  STALE_CHECKOUT_DAYS,
  type NeedsYouCaller,
  type NeedsYouItem,
  type NeedsYouKind,
} from "./needs-you-items";
import { daysBetween } from "@/lib/timezone";
import { workspaceToday } from "@/lib/timezone-server";

/** Every person has this section: what is in it is decided per item. */
export function available(): boolean {
  return true;
}

const ICONS: Record<NeedsYouKind, React.ComponentType<{ className?: string }>> = {
  approval: ApprovalsIcon,
  "project-overdue": ProjectsIcon,
  "eco-rejected": EcosIcon,
  issue: IssuesIcon,
  "project-due": ProjectsIcon,
  "eco-approved": EcosIcon,
  checkout: FileText,
};

const DAY = 86_400_000;

function wholeDays(fromIso: string, to: Date): number {
  return Math.floor((to.getTime() - new Date(fromIso).getTime()) / DAY);
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * How long it has waited, or for a project how far its date is from the
 * workspace's today. A target date is a calendar date: never converted.
 */
function timing(item: NeedsYouItem, now: Date, today: string): { label: string; urgent: boolean } {
  if (item.kind === "project-due" || item.kind === "project-overdue") {
    const days = daysBetween(item.since, today);
    if (days > 0) return { label: `${plural(days, "day")} late`, urgent: true };
    if (days === 0) return { label: "Due today", urgent: true };
    return { label: `Due in ${plural(-days, "day")}`, urgent: false };
  }
  const days = Math.max(0, wholeDays(item.since, now));
  const label = days === 0 ? "Today" : plural(days, "day");
  const urgent = item.kind === "checkout" ? days >= STALE_CHECKOUT_DAYS * 2 : days >= 3;
  return { label, urgent };
}

export async function NeedsYou({
  db,
  caller,
  sections,
}: {
  db: ScopedDb;
  caller: NeedsYouCaller;
  sections: SectionSwitches;
}) {
  const now = new Date();
  const today = await workspaceToday(now);
  const { items, more } = await loadNeedsYou(db, caller, sections, { now, today });
  const moreKinds = KIND_ORDER.filter((k) => (more[k] ?? 0) > 0);

  return (
    <section aria-labelledby="needs-you" className="space-y-2">
      <SectionLabel id="needs-you">Needs you</SectionLabel>
      {items.length === 0 && moreKinds.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle className="size-4 text-success" />
          Nothing is waiting on you.
        </p>
      ) : (
        <div>
          <div className="divide-y">
            {items.map((item) => {
              const Icon = ICONS[item.kind];
              const { label, urgent } = timing(item, now, today);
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
                    <div className="truncate text-sm font-semibold tracking-tight">
                      {item.title}
                    </div>
                    {item.detail && (
                      <div className="truncate text-xs text-muted-foreground">{item.detail}</div>
                    )}
                  </div>
                  <Badge variant={urgent ? "warning" : "muted"} className="shrink-0 text-3xs">
                    {urgent && <AlertTriangle className="mr-0.5 size-3" />}
                    {label}
                  </Badge>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              );
            })}
          </div>
          {moreKinds.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs">
              {moreKinds.map((kind) => (
                <Link
                  key={kind}
                  href={KIND_LIST[kind].href}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {more[kind]} more {KIND_LIST[kind].label} →
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
