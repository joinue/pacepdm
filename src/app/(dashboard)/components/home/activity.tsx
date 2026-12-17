import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { SectionLabel } from "@/components/ui/section-label";
import { FormattedDate } from "@/components/ui/formatted-date";
import { auditActionLabel } from "@/lib/audit-labels";
import { recordsForActivity, type ActivityRecord } from "@/lib/audit-log";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";
import type { ScopedDb } from "@/lib/tenant-db";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import type { SectionSwitches } from "@/lib/workspace-sections";
import { ACTIVE_DAYS, loadActivity, type ActivityRow, type ActivityScope } from "./activity-items";
import { ActivityTabs } from "./activity-tabs";

/** Everyone has the feed: Everyone else is readable by any session. */
export function available(): boolean {
  return true;
}

/** The record an activity row is about: a link, or its name once it is deleted. */
function RecordName({ record }: { record: ActivityRecord | undefined }) {
  if (!record) return null;
  return (
    <>
      <span className="text-muted-foreground">{" · "}</span>
      {record.href ? (
        <Link href={record.href} className="text-primary hover:underline">
          {record.label}
        </Link>
      ) : (
        <span>{record.label}</span>
      )}
    </>
  );
}

function Feed({ rows, records }: { rows: ActivityRow[]; records: Map<string, ActivityRecord> }) {
  return (
    <Card>
      <CardContent className="space-y-3">
        {rows.map((log) => (
          <div key={log.id} className="flex items-baseline justify-between gap-4 py-1 text-sm">
            <p className="min-w-0 truncate">
              <span className="font-medium">{log.user?.fullName ?? "System"}</span>
              <span className="text-muted-foreground">
                {" · "}
                {auditActionLabel(log.action)}
              </span>
              <RecordName record={records.get(log.id)} />
            </p>
            <FormattedDate
              date={log.createdAt}
              className="shrink-0 text-xs tabular-nums text-muted-foreground"
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export async function Activity({
  db,
  caller,
  sections,
  requested,
}: {
  db: ScopedDb;
  caller: TenantUserForAccess;
  sections: SectionSwitches;
  /** From the URL; null when it says nothing. */
  requested: ActivityScope | null;
}) {
  const [mine, everyone] = await Promise.all([
    loadActivity(db, caller, sections, "mine"),
    loadActivity(db, caller, sections, "everyone"),
  ]);

  // Name the records both feeds mention in one pass. The feed is not behind
  // `audit.view`, so a file in a folder this person cannot open stays
  // unnamed; folder access is resolved only when a row is about a file.
  const rows = [...mine, ...everyone];
  const scope = rows.some((row) => row.entityType === "file")
    ? await getFolderAccessScope(caller)
    : null;
  const records = await recordsForActivity(
    db,
    rows,
    (folderId) => !!scope && canViewFolder(scope, folderId),
    {
      canSeeProjects:
        sections.projects &&
        hasPermission(
          Array.isArray(caller.role.permissions) ? (caller.role.permissions as string[]) : [],
          PERMISSIONS.PROJECT_VIEW
        ),
    }
  );

  // Your work first; when nothing has happened to it, the page opens on
  // everyone's activity rather than an empty list.
  const serverDefault: ActivityScope = mine.length > 0 ? "mine" : "everyone";

  return (
    <section aria-labelledby="recent-activity" className="space-y-2">
      <SectionLabel id="recent-activity">Recent activity</SectionLabel>
      {everyone.length === 0 ? (
        // Your work is a subset of everyone else's, so both are empty.
        <p className="text-sm text-muted-foreground">
          Nothing from your teammates yet. When someone else changes a file, part, BOM or ECO, it
          shows here.
        </p>
      ) : (
        <ActivityTabs
          initial={requested ?? serverDefault}
          serverDefault={serverDefault}
          mine={
            mine.length > 0 ? (
              <Feed rows={mine} records={records} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Nobody else has changed anything of yours in the last {ACTIVE_DAYS} days.
              </p>
            )
          }
          everyone={<Feed rows={everyone} records={records} />}
        />
      )}
    </section>
  );
}
