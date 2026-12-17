import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { SectionLabel } from "@/components/ui/section-label";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { Inbox } from "@/components/icons";
import { auditActionLabel } from "@/lib/audit-labels";
import { recordsForActivity, type ActivityRecord } from "@/lib/audit-log";
import { canViewFolder, getFolderAccessScope, type TenantUserForAccess } from "@/lib/folder-access";
import type { ScopedDb } from "@/lib/tenant-db";

/** Everyone has the feed. Step 2 of docs/plans/home-page.md adds Mine / Everyone. */
export function available(): boolean {
  return true;
}

type LogRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  user: { fullName: string } | null;
};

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

export async function Activity({ db, caller }: { db: ScopedDb; caller: TenantUserForAccess }) {
  const { data } = await db
    .from("audit_logs")
    .select(
      "id, action, entityType, entityId, createdAt, user:tenant_users!audit_logs_userId_fkey(fullName)"
    )
    .order("createdAt", { ascending: false })
    .limit(10);
  const rows = (data ?? []) as LogRow[];

  // The feed is not behind `audit.view`, so a file in a folder this person
  // cannot open stays unnamed. Folder access is resolved only when a row is
  // about a file.
  const scope = rows.some((row) => row.entityType === "file")
    ? await getFolderAccessScope(caller)
    : null;
  const records = await recordsForActivity(
    db,
    rows,
    (folderId) => !!scope && canViewFolder(scope, folderId)
  );

  return (
    <section aria-labelledby="recent-activity" className="space-y-2">
      <SectionLabel id="recent-activity">Recent activity</SectionLabel>
      <Card>
        <CardContent className="space-y-3">
          {rows.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No activity yet"
              description="Start by uploading files to the vault."
            />
          ) : (
            rows.map((log) => (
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
            ))
          )}
        </CardContent>
      </Card>
    </section>
  );
}
