import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { SectionLabel } from "@/components/ui/section-label";
import { AlertTriangle, ChevronRight, ProjectsIcon } from "@/components/icons";
import type { TenantUserForAccess } from "@/lib/folder-access";
import type { ScopedDb } from "@/lib/tenant-db";
import { daysBetween } from "@/lib/timezone";
import { workspaceToday } from "@/lib/timezone-server";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { canSeeProjects, loadYourProjects } from "./your-projects-items";

/** Check 1: Projects on and `project.view`. */
export function available(caller: TenantUserForAccess, sections: SectionSwitches): boolean {
  return canSeeProjects(caller, sections);
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** How far the target date is from the workspace's today. A calendar date: never converted. */
function timing(targetDate: string, today: string): { label: string; late: boolean } {
  const days = daysBetween(targetDate, today);
  if (days > 0) return { label: `${plural(days, "day")} late`, late: true };
  if (days === 0) return { label: "Due today", late: true };
  return { label: `Due in ${plural(-days, "day")}`, late: false };
}

export async function YourProjects({ db, callerId }: { db: ScopedDb; callerId: string }) {
  const [{ items, more }, today] = await Promise.all([
    loadYourProjects(db, callerId),
    workspaceToday(),
  ]);
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="your-projects" className="space-y-2">
      <SectionLabel id="your-projects">Your projects</SectionLabel>
      <div className="divide-y">
        {items.map((project) => {
          const { label, late } = timing(project.targetDate, today);
          return (
            <Link
              key={project.id}
              href={project.href}
              className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 transition-colors outline-none hover:bg-fill focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:ring-inset"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                <ProjectsIcon className="size-4 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold tracking-tight">{project.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {[project.stage, project.youLead ? "You lead it" : "You are on it"]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <Badge variant={late ? "warning" : "muted"} className="shrink-0 text-3xs">
                {late && <AlertTriangle className="mr-0.5 size-3" />}
                {label}
              </Badge>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          );
        })}
      </div>
      {more > 0 && (
        <Link
          href="/projects"
          className="inline-block pt-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {more} more →
        </Link>
      )}
    </section>
  );
}
