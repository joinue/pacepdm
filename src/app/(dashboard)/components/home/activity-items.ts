import type { ScopedDb } from "@/lib/tenant-db";
import { IN_FILTER_CHUNK } from "@/lib/paged-query";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import type { TenantUserForAccess } from "@/lib/folder-access";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { mustRead } from "./must-read";

/**
 * The Home activity feed: Your work (the default) or Everyone else.
 *
 * **Neither shows your own actions.** You know what you did; the owner's Home
 * was ten rows of their own settings saves (2026-12-17). **Your work** is what
 * other people did to a record you created, own, lead or reported. **Everyone
 * else** is the newest work by anyone but you.
 *
 * **Only work on records shows** (`WORK_TYPES`): files, parts, BOMs, ECOs,
 * issues and projects. Workspace setup (settings, roles, product lines,
 * stages, the logo) is admin housekeeping; it stays in the audit log.
 *
 * "Your work" is collected first, one bounded read per kind of record, then
 * the feed reads audit rows for those ids. Only records changed in the last
 * ACTIVE_DAYS are collected: activity on a record moves its `updatedAt`, so
 * an older record has nothing to show, and a person who created thousands of
 * files does not turn this into thousands of ids.
 */

export const ACTIVITY_LIMIT = 10;
export const ACTIVE_DAYS = 30;
/** Per kind of record. A person rarely has more in play within ACTIVE_DAYS. */
const RECORDS_PER_KIND = 200;

export { ACTIVITY_PARAM, type ActivityScope } from "./activity-scope";
import type { ActivityScope } from "./activity-scope";

export type ActivityRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  user: { fullName: string } | null;
};

/** Audit entity types Home's feed shows. Each is one `recordsForActivity` can name. */
export const WORK_TYPES = ["file", "part", "bom", "eco", "issue", "project"] as const;

/** The work types this reader may see: Issues and Projects only when on, projects only with `project.view`. */
export function visibleWorkTypes(caller: TenantUserForAccess, sections: SectionSwitches): string[] {
  const permissions = Array.isArray(caller.role.permissions)
    ? (caller.role.permissions as string[])
    : [];
  return WORK_TYPES.filter(
    (type) =>
      (type !== "issue" || sections.issues) &&
      (type !== "project" ||
        (sections.projects && hasPermission(permissions, PERMISSIONS.PROJECT_VIEW)))
  );
}

/** By anyone but you. A row with no user (the system) counts. */
const notBy = (callerId: string) => `userId.is.null,userId.neq.${callerId}`;

const LOG_COLUMNS =
  "id, action, entityType, entityId, createdAt, user:tenant_users!audit_logs_userId_fkey(fullName)";

/** Your work, as audit `entityType` → ids. */
export async function myRecordIds(
  db: ScopedDb,
  caller: TenantUserForAccess,
  sections: SectionSwitches,
  now = new Date()
): Promise<Map<string, string[]>> {
  const since = new Date(now.getTime() - ACTIVE_DAYS * 86_400_000).toISOString();
  const permissions = Array.isArray(caller.role.permissions)
    ? (caller.role.permissions as string[])
    : [];
  type Result = { data: unknown; error: { message: string } | null };
  const ids = (q: PromiseLike<Result>, what: string) =>
    q.then((r) => ((mustRead(r, what).data ?? []) as { id: string }[]).map((row) => row.id));
  const recent = (table: string, column: string) =>
    ids(
      db
        .from(table)
        .select("id")
        .eq(column, caller.id)
        .gte("updatedAt", since)
        .order("updatedAt", { ascending: false })
        .limit(RECORDS_PER_KIND),
      `your ${table}`
    );
  const none = Promise.resolve<string[]>([]);
  const projectsOn = sections.projects && hasPermission(permissions, PERMISSIONS.PROJECT_VIEW);

  const [files, parts, boms, ecos, issuesReported, issuesOwned, projectsLed, projectsJoined] =
    await Promise.all([
      recent("files", "createdById"),
      recent("parts", "createdById"),
      recent("boms", "createdById"),
      recent("ecos", "createdById"),
      sections.issues ? recent("issues", "reporterId") : none,
      sections.issues ? recent("issues", "ownerId") : none,
      projectsOn ? recent("projects", "leadId") : none,
      projectsOn
        ? db
            .from("project_members")
            .select("projectId")
            .eq("tenantUserId", caller.id)
            .limit(RECORDS_PER_KIND)
            .then((r: Result) =>
              ((mustRead(r, "your project memberships").data ?? []) as { projectId: string }[]).map(
                (m) => m.projectId
              )
            )
        : none,
    ]);

  const byType = new Map<string, string[]>();
  const put = (type: string, list: string[]) => {
    const unique = [...new Set(list)];
    if (unique.length > 0) byType.set(type, unique);
  };
  put("file", files);
  put("part", parts);
  put("bom", boms);
  put("eco", ecos);
  put("issue", [...issuesReported, ...issuesOwned]);
  put("project", [...projectsLed, ...projectsJoined]);
  return byType;
}

/** The newest rows across several reads, each already newest-first and bounded. */
export function newestRows(lists: ActivityRow[][], limit = ACTIVITY_LIMIT): ActivityRow[] {
  const seen = new Set<string>();
  return lists
    .flat()
    .filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, limit);
}

export async function loadActivity(
  db: ScopedDb,
  caller: TenantUserForAccess,
  sections: SectionSwitches,
  scope: ActivityScope,
  now = new Date()
): Promise<ActivityRow[]> {
  if (scope === "everyone") {
    const { data } = mustRead(
      await db
        .from("audit_logs")
        .select(LOG_COLUMNS)
        .in("entityType", visibleWorkTypes(caller, sections))
        .or(notBy(caller.id))
        .order("createdAt", { ascending: false })
        .limit(ACTIVITY_LIMIT),
      "recent activity"
    );
    return (data ?? []) as ActivityRow[];
  }

  const mine = await myRecordIds(db, caller, sections, now);
  const reads: PromiseLike<ActivityRow[]>[] = [];
  for (const [type, ids] of mine) {
    for (let i = 0; i < ids.length; i += IN_FILTER_CHUNK) {
      reads.push(
        db
          .from("audit_logs")
          .select(LOG_COLUMNS)
          .eq("entityType", type)
          .in("entityId", ids.slice(i, i + IN_FILTER_CHUNK))
          .or(notBy(caller.id))
          .order("createdAt", { ascending: false })
          .limit(ACTIVITY_LIMIT)
          .then(
            (r: { data: unknown; error: { message: string } | null }) =>
              (mustRead(r, "activity on your work").data ?? []) as ActivityRow[]
          )
      );
    }
  }
  return newestRows(await Promise.all(reads));
}
