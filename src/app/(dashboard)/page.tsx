import { getCurrentTenantUser } from "@/lib/auth";
import { getServiceClient } from "@/lib/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  FileText,
  ClipboardList,
  CheckCircle,
  Inbox,
  Bell,
  AlertTriangle,
  ChevronRight,
  Folder as FolderIcon,
} from "lucide-react";
import Link from "next/link";
import { FormattedDate } from "@/components/ui/formatted-date";
import { auditActionLabel } from "@/lib/audit-labels";
import { readPreferences } from "@/lib/user-preferences";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { recordsForActivity, type ActivityRecord } from "@/lib/audit-log";
import { createScopedDb } from "@/lib/tenant-db";
import { canViewFolder, getFolderAccessScope } from "@/lib/folder-access";
import { EmptyState } from "@/components/ui/empty-state";
import { cookies } from "next/headers";
import { GettingStarted } from "./components/getting-started";
import { GETTING_STARTED_COOKIE } from "./components/getting-started-cookie";
import { PageContainer } from "@/components/ui/page-container";
import { selectAllIn } from "@/lib/paged-query";

// Checkouts older than this are surfaced as "stale" — long-held checkouts
// block teammates, so the dashboard nudges the owner to check them back in.
const STALE_CHECKOUT_DAYS = 7;

// ECO statuses that still need the owner's attention. Terminal states
// (REJECTED, IMPLEMENTED, CLOSED) are excluded from the "open" count.
const OPEN_ECO_STATUSES = ["DRAFT", "SUBMITTED", "IN_REVIEW", "APPROVED"];

// Supabase's generated types model the `folder:folders(...)` join as an
// array even though files_folderId_fkey is a to-one relation — we unwrap
// at render time.
type MyCheckoutRow = {
  id: string;
  name: string;
  checkedOutAt: string | null;
  folder: { name: string }[] | { name: string } | null;
};

type PendingDecisionRow = {
  createdAt: string;
  request: { status: string } | null;
};

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  return Math.floor(ms / (24 * 60 * 60 * 1000));
}

function ageLabel(days: number | null): string | null {
  if (days === null) return null;
  if (days === 0) return "today";
  if (days === 1) return "1 day";
  return `${days} days`;
}

function oldestAgeSubtitle(days: number | null): string | null {
  if (days === null) return null;
  if (days === 0) return "Oldest: today";
  if (days === 1) return "Oldest: 1 day ago";
  return `Oldest: ${days} days ago`;
}

/** The record an activity row is about: a link, or its name once it is deleted. */
function ActivityRecordName({ record }: { record: ActivityRecord | undefined }) {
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

export default async function DashboardPage() {
  const tenantUser = await getCurrentTenantUser();
  const tenantId = tenantUser.tenantId;
  const db = getServiceClient();

  // The pending-approval query depends on this user's group memberships,
  // so it's sequenced before the Promise.all fan-out.
  const { data: memberships } = await db
    .from("approval_group_members")
    .select("groupId")
    .eq("userId", tenantUser.id);
  const groupIds = (memberships ?? []).map((m) => m.groupId);

  // Paged (src/lib/paged-query.ts): the count and the oldest age are worked
  // out from every pending decision, and an unpaged read stops at 1,000.
  const pendingDecisionsPromise = selectAllIn(groupIds, (chunk, from, to) =>
    db
      .from("approval_decisions")
      .select("id, createdAt, request:approval_requests!approval_decisions_requestId_fkey(status)")
      .in("groupId", chunk)
      .eq("status", "PENDING")
      .order("createdAt", { ascending: true })
      .order("id")
      .range(from, to)
  ).then((data) => ({ data: data as unknown as PendingDecisionRow[] }));

  const [
    { data: rawPendingDecisions },
    { data: myCheckouts },
    { count: openEcoCount, data: latestEco },
    { count: unreadNotifications },
    { data: recentActivity },
    { count: totalFiles },
    { count: totalParts },
    { count: totalBoms },
  ] = await Promise.all([
    pendingDecisionsPromise,
    db
      .from("files")
      .select("id, name, checkedOutAt, folder:folders!files_folderId_fkey(name)")
      .eq("tenantId", tenantId)
      .is("deletedAt", null)
      .eq("checkedOutById", tenantUser.id)
      .eq("isCheckedOut", true)
      .order("checkedOutAt", { ascending: true }),
    db
      .from("ecos")
      .select("updatedAt", { count: "exact" })
      .eq("tenantId", tenantId)
      .is("deletedAt", null)
      .eq("createdById", tenantUser.id)
      .in("status", OPEN_ECO_STATUSES)
      .order("updatedAt", { ascending: false })
      .limit(1),
    db
      .from("notifications")
      .select("*", { count: "exact", head: true })
      .eq("tenantId", tenantId)
      .eq("userId", tenantUser.id)
      .eq("isRead", false),
    db
      .from("audit_logs")
      .select("*, user:tenant_users!audit_logs_userId_fkey(fullName)")
      .eq("tenantId", tenantId)
      .order("createdAt", { ascending: false })
      .limit(10),
    // Getting-started counts — head-only queries (no row data transferred)
    db
      .from("files")
      .select("*", { count: "exact", head: true })
      .eq("tenantId", tenantId)
      .is("deletedAt", null),
    db
      .from("parts")
      .select("*", { count: "exact", head: true })
      .eq("tenantId", tenantId)
      .is("deletedAt", null),
    db
      .from("boms")
      .select("*", { count: "exact", head: true })
      .eq("tenantId", tenantId)
      .is("deletedAt", null),
  ]);

  // Mirror the /api/approvals filter: only surface decisions whose parent
  // request is still PENDING (the decision row alone can outlive the
  // request when a sibling step rejects or recalls it).
  const myPending = ((rawPendingDecisions ?? []) as PendingDecisionRow[]).filter(
    (d) => d.request?.status === "PENDING"
  );
  const pendingApprovalsCount = myPending.length;
  const oldestPendingApprovalAge = daysSince(myPending[0]?.createdAt ?? null);

  const checkoutRows = (myCheckouts ?? []) as MyCheckoutRow[];
  const checkoutsCount = checkoutRows.length;
  const staleCheckoutsCount = checkoutRows.filter((f) => {
    const age = daysSince(f.checkedOutAt);
    return age !== null && age >= STALE_CHECKOUT_DAYS;
  }).length;

  const latestEcoUpdate = latestEco?.[0]?.updatedAt ?? null;

  // Which record each activity row is about, so the feed can name it and link
  // to it. The feed is not behind `audit.view`, so a file in a folder this
  // person cannot open stays unnamed. Folder access is only resolved when a
  // row is about a file.
  const activity = (recentActivity ?? []) as Array<{
    id: string;
    entityType: string;
    entityId: string;
  }>;
  const folderScope = activity.some((row) => row.entityType === "file")
    ? await getFolderAccessScope(tenantUser)
    : null;
  const activityRecords = await recordsForActivity(
    createScopedDb(tenantId),
    activity,
    (folderId) => !!folderScope && canViewFolder(folderScope, folderId)
  );
  // Closed on the person's account (their preferences), or in this browser
  // from before that was stored (the cookie).
  const gettingStartedDismissed =
    readPreferences(tenantUser.preferences).gettingStartedDismissed ||
    (await cookies()).get(GETTING_STARTED_COOKIE)?.value === "1";

  // What the checklist's later steps ask. Counted only while the card is
  // still showing, so a workspace past its first week does not pay for them.
  const permissions = tenantUser.role.permissions as string[];
  const firstRun = gettingStartedDismissed
    ? null
    : await Promise.all([
        db
          .from("ecos")
          .select("*", { count: "exact", head: true })
          .eq("tenantId", tenantId)
          .is("deletedAt", null)
          .neq("status", "DRAFT"),
        db
          .from("files")
          .select("*", { count: "exact", head: true })
          .eq("tenantId", tenantId)
          .is("deletedAt", null)
          .not("releasedVersion", "is", null),
        db
          .from("tenant_users")
          .select("*", { count: "exact", head: true })
          .eq("tenantId", tenantId)
          .eq("isActive", true),
      ]);

  return (
    <PageContainer>
      {/* No visible title: the sidebar already says where you are. The
          heading stays for screen readers and the page outline. */}
      <h1 className="sr-only">Home</h1>

      <GettingStarted
        hasFiles={(totalFiles ?? 0) > 0}
        hasParts={(totalParts ?? 0) > 0}
        hasBoms={(totalBoms ?? 0) > 0}
        hasSubmittedEco={(firstRun?.[0].count ?? 0) > 0}
        hasReleasedFile={(firstRun?.[1].count ?? 0) > 0}
        hasTeammate={(firstRun?.[2].count ?? 0) > 1}
        canInvite={hasPermission(permissions, PERMISSIONS.ADMIN_USERS)}
        dismissed={gettingStartedDismissed}
      />

      {/* "For you" cards — actionable counts, each with a secondary line
          showing the most relevant follow-up (oldest age, stale count, etc). */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ForYouCard
          href="/approvals"
          icon={CheckCircle}
          title="Approvals waiting on me"
          count={pendingApprovalsCount}
          emptyLabel="All caught up"
          subtitle={pendingApprovalsCount > 0 ? oldestAgeSubtitle(oldestPendingApprovalAge) : null}
          highlight={pendingApprovalsCount > 0}
        />
        <ForYouCard
          href="/vault?view=checkouts"
          icon={FileText}
          title="My checked-out files"
          count={checkoutsCount}
          emptyLabel="Nothing checked out"
          subtitle={
            staleCheckoutsCount > 0
              ? `${staleCheckoutsCount} stale (>${STALE_CHECKOUT_DAYS}d)`
              : checkoutsCount > 0
                ? "All recent"
                : null
          }
          warn={staleCheckoutsCount > 0}
        />
        <ForYouCard
          // lint-conventions-allow: list-route-navigation — a summary card
          // for a count of records; the index is the destination.
          href="/ecos"
          icon={ClipboardList}
          title="My open ECOs"
          count={openEcoCount ?? 0}
          emptyLabel="No open ECOs"
          subtitle={
            (openEcoCount ?? 0) > 0 && latestEcoUpdate ? (
              <>
                Updated <FormattedDate date={latestEcoUpdate} variant="date" />
              </>
            ) : null
          }
        />
        <ForYouCard
          href="/notifications"
          icon={Bell}
          title="Unread notifications"
          count={unreadNotifications ?? 0}
          emptyLabel="No new notifications"
          subtitle={null}
          highlight={(unreadNotifications ?? 0) > 0}
        />
      </div>

      {/* Stale / open checkouts panel — the single biggest HQ-style win.
          Sorted oldest-first so the files most likely blocking teammates
          show at the top. Hidden entirely when the user has nothing out. */}
      {checkoutRows.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your checked-out files</CardTitle>
            <CardDescription>
              Teammates can&apos;t edit these until you check them back in.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <ul className="space-y-0.5">
              {checkoutRows.slice(0, 6).map((file) => {
                const age = daysSince(file.checkedOutAt);
                const isStale = age !== null && age >= STALE_CHECKOUT_DAYS;
                const folderName = Array.isArray(file.folder)
                  ? file.folder[0]?.name
                  : file.folder?.name;
                return (
                  <li key={file.id}>
                    <Link
                      href={`/vault?view=checkouts&fileId=${file.id}`}
                      className="flex items-center gap-3 py-2.5 hover:bg-accent -mx-2 px-2 rounded-lg transition-colors"
                    >
                      <div className="w-8 h-8 rounded-md bg-muted flex items-center justify-center shrink-0">
                        <FileText className="w-4 h-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium truncate">{file.name}</div>
                        {folderName && (
                          <div className="text-xs text-muted-foreground flex items-center gap-1 truncate">
                            <FolderIcon className="w-3 h-3 shrink-0" />
                            <span className="truncate">{folderName}</span>
                          </div>
                        )}
                      </div>
                      {age !== null && (
                        <Badge
                          variant={isStale ? "warning" : "muted"}
                          className="text-3xs shrink-0"
                        >
                          {isStale && <AlertTriangle className="w-3 h-3 mr-0.5" />}
                          {ageLabel(age)}
                        </Badge>
                      )}
                      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                    </Link>
                  </li>
                );
              })}
            </ul>
            {checkoutRows.length > 6 && (
              <div className="pt-3 text-right">
                <Link
                  href="/vault?view=checkouts"
                  className="text-xs text-muted-foreground hover:text-foreground"
                >
                  View all {checkoutRows.length} →
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>Latest actions across the vault</CardDescription>
        </CardHeader>
        <CardContent>
          {!recentActivity || recentActivity.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No activity yet"
              description="Start by uploading files to the vault."
            />
          ) : (
            <div className="space-y-3">
              {recentActivity.map((log) => (
                <div
                  key={log.id}
                  className="flex items-baseline justify-between gap-4 text-sm py-1"
                >
                  <p className="min-w-0 truncate">
                    <span className="font-medium">{log.user?.fullName ?? "System"}</span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {auditActionLabel(log.action)}
                    </span>
                    <ActivityRecordName record={activityRecords.get(log.id)} />
                  </p>
                  <FormattedDate
                    date={log.createdAt}
                    className="shrink-0 text-xs tabular-nums text-muted-foreground"
                  />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}

// ----- ForYouCard ---------------------------------------------------------

type ForYouCardProps = {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  count: number;
  emptyLabel: string;
  subtitle: React.ReactNode;
  highlight?: boolean;
  warn?: boolean;
};

function ForYouCard({
  href,
  icon: Icon,
  title,
  count,
  emptyLabel,
  subtitle,
  highlight,
  warn,
}: ForYouCardProps) {
  const accent = warn
    ? "text-warning"
    : highlight && count > 0
      ? "text-foreground"
      : "text-muted-foreground";

  return (
    <Link href={href}>
      <Card className="hover:shadow-md transition-shadow cursor-pointer h-full">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
          <Icon className={`w-4 h-4 ${accent}`} />
        </CardHeader>
        <CardContent>
          <div className={`text-2xl font-bold tabular-nums ${accent}`}>{count}</div>
          <div className="text-xs text-muted-foreground mt-0.5 min-h-4">
            {count === 0 ? emptyLabel : subtitle}
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
