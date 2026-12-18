import type { ScopedDb } from "@/lib/tenant-db";
import { selectAllIn } from "@/lib/paged-query";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import type { TenantUserForAccess } from "@/lib/folder-access";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { mustRead } from "./must-read";

/**
 * "Your projects" on Home (docs/plans/home-page.md): projects you lead or are
 * a member of that are not archived and not in a finished stage, soonest
 * target date first.
 */

export const YOUR_PROJECTS_LIMIT = 6;
/** Projects one person leads or belongs to: a handful, read well past that. */
const PROJECTS_READ = 200;

export interface YourProject {
  id: string;
  name: string;
  stage: string | null;
  /** A calendar date (YYYY-MM-DD), never converted. */
  targetDate: string;
  youLead: boolean;
  href: string;
}

export interface YourProjects {
  items: YourProject[];
  more: number;
}

/** Check 1: Projects on, and `project.view`, which is also what lets someone be on one. */
export function canSeeProjects(caller: TenantUserForAccess, sections: SectionSwitches): boolean {
  const permissions = Array.isArray(caller.role?.permissions)
    ? (caller.role.permissions as string[])
    : [];
  return sections.projects && hasPermission(permissions, PERMISSIONS.PROJECT_VIEW);
}

type ProjectRow = { id: string; name: string; targetDate: string; stageId: string; leadId: string };
const COLUMNS = "id, name, targetDate, stageId, leadId";

export async function loadYourProjects(db: ScopedDb, callerId: string): Promise<YourProjects> {
  const [ledRead, memberRead, stagesRead] = await Promise.all([
    db
      .from("projects")
      .select(COLUMNS)
      .eq("leadId", callerId)
      .is("archivedAt", null)
      .order("targetDate", { ascending: true })
      .limit(PROJECTS_READ),
    db
      .from("project_members")
      .select("projectId")
      .eq("tenantUserId", callerId)
      .limit(PROJECTS_READ),
    // A workspace's stage list is a board's columns: a handful, never near the cap.
    db.from("project_stages").select("id, name, isDone").limit(500),
  ]);
  const led = (mustRead(ledRead, "the projects you lead").data ?? []) as ProjectRow[];
  const ledIds = new Set(led.map((p) => p.id));
  const memberOf = (
    (mustRead(memberRead, "your project memberships").data ?? []) as { projectId: string }[]
  )
    .map((m) => m.projectId)
    .filter((id) => !ledIds.has(id));
  const joined = await selectAllIn<ProjectRow>([...new Set(memberOf)], (chunk, from, to) =>
    db
      .from("projects")
      .select(COLUMNS)
      .in("id", chunk)
      .is("archivedAt", null)
      .order("id")
      .range(from, to)
  );
  type Stage = { id: string; name: string; isDone: boolean };
  const stages = new Map(
    ((mustRead(stagesRead, "the project stages").data ?? []) as Stage[]).map((s) => [s.id, s])
  );

  const open = [...led, ...joined]
    .filter((p) => !stages.get(p.stageId)?.isDone)
    .sort((a, b) => a.targetDate.localeCompare(b.targetDate) || a.name.localeCompare(b.name));
  return {
    items: open.slice(0, YOUR_PROJECTS_LIMIT).map((p) => ({
      id: p.id,
      name: p.name,
      stage: stages.get(p.stageId)?.name ?? null,
      targetDate: p.targetDate,
      youLead: p.leadId === callerId,
      href: `/projects?project=${p.id}`,
    })),
    more: Math.max(0, open.length - YOUR_PROJECTS_LIMIT),
  };
}
