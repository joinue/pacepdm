import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { ChevronRight, EcosIcon } from "@/components/icons";
import type { ScopedDb } from "@/lib/tenant-db";
import { loadChangePipeline } from "./change-pipeline-items";

/**
 * Check 1: anyone. ECOs are readable by any session; whether this person
 * takes part in changes is check 2, made by the read.
 */
export function available(): boolean {
  return true;
}

const DAY = 86_400_000;

export async function ChangePipeline({ db, callerId }: { db: ScopedDb; callerId: string }) {
  const now = new Date();
  const pipeline = await loadChangePipeline(db, callerId, now);
  if (!pipeline) return null;
  const { steps, longest } = pipeline;
  const waited = longest
    ? Math.max(0, Math.floor((now.getTime() - new Date(longest.since).getTime()) / DAY))
    : 0;

  return (
    <section aria-labelledby="change-pipeline" className="space-y-2">
      <SectionLabel id="change-pipeline">Change pipeline</SectionLabel>
      <Link
        // lint-conventions-allow: list-route-navigation — the counts are the
        // whole workspace's ECOs, so the list is where they are.
        href="/ecos"
        className="grid grid-cols-3 gap-2 rounded-lg border border-border p-3 transition-colors outline-none hover:bg-fill focus-visible:ring-4 focus-visible:ring-focus-ring sm:grid-cols-5"
        aria-label={`ECOs: ${steps.map((s) => `${s.count} ${s.label}`).join(", ")}`}
      >
        {steps.map((step) => (
          <div key={step.status} className="min-w-0">
            <div
              className={
                step.count === 0
                  ? "text-lg font-semibold tabular-nums text-muted-foreground"
                  : "text-lg font-semibold tabular-nums"
              }
            >
              {step.count}
            </div>
            <div className="truncate text-xs text-muted-foreground">{step.label}</div>
          </div>
        ))}
      </Link>
      {longest && (
        <Link
          href={`/ecos/${longest.id}`}
          className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors outline-none hover:bg-fill focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:ring-inset"
        >
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
            <EcosIcon className="size-4 text-muted-foreground" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold tracking-tight">{longest.title}</div>
            <div className="truncate text-xs text-muted-foreground">
              Waiting longest for a decision
            </div>
          </div>
          <Badge variant="muted" className="shrink-0 text-3xs">
            {waited === 0 ? "Today" : `${waited} ${waited === 1 ? "day" : "days"}`}
          </Badge>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
        </Link>
      )}
    </section>
  );
}
