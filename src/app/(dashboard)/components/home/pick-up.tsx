import Link from "next/link";
import { SectionLabel } from "@/components/ui/section-label";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { BomsIcon, ChevronRight, EcosIcon, FileText, PartsIcon } from "@/components/icons";
import { auditActionLabel } from "@/lib/audit-labels";
import type { TenantUserForAccess } from "@/lib/folder-access";
import type { ScopedDb } from "@/lib/tenant-db";
import { loadPickUp, type PickUpType } from "./pick-up-items";

/**
 * Check 1: anyone. It lists only what you changed yourself, named only where
 * you can still open it.
 */
export function available(): boolean {
  return true;
}

const DAY = 86_400_000;

/** How long ago, short enough to leave a file name its room on a phone. */
function ago(at: string, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - new Date(at).getTime()) / DAY));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}

const ICONS: Record<PickUpType, React.ComponentType<{ className?: string }>> = {
  file: FileText,
  part: PartsIcon,
  bom: BomsIcon,
  eco: EcosIcon,
};

export async function PickUp({ db, caller }: { db: ScopedDb; caller: TenantUserForAccess }) {
  const now = new Date();
  const items = await loadPickUp(db, caller, now);
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="pick-up" className="space-y-2">
      <SectionLabel id="pick-up">Pick up where you left off</SectionLabel>
      <div className="divide-y">
        {items.map((item) => {
          const Icon = ICONS[item.type];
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
                {/* A file name or part number differs at its end: keep the end. */}
                <MiddleTruncate
                  text={item.label}
                  className="text-sm font-semibold tracking-tight"
                />
                <div className="truncate text-xs text-muted-foreground">
                  {auditActionLabel(item.action)}
                </div>
              </div>
              <span className="shrink-0 text-xs text-muted-foreground">{ago(item.at, now)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
