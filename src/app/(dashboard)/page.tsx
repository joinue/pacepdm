import { Suspense } from "react";
import { cookies } from "next/headers";
import { getCurrentTenantUser } from "@/lib/auth";
import { createScopedDb, type ScopedDb } from "@/lib/tenant-db";
import { readPreferences } from "@/lib/user-preferences";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { enabledSections } from "@/lib/workspace-sections";
import { PageContainer } from "@/components/ui/page-container";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { GettingStarted } from "./components/getting-started";
import {
  GETTING_STARTED_COOKIE,
  gettingStartedStepCount,
} from "./components/getting-started-cookie";
import * as needsYou from "./components/home/needs-you";
import * as teamQueues from "./components/home/team-queues";
import * as yourReports from "./components/home/your-reports";
import * as whatsNew from "./components/home/whats-new";
import * as activity from "./components/home/activity";
import { ACTIVITY_PARAM } from "./components/home/activity-items";
import {
  ActivitySkeleton,
  GettingStartedSkeleton,
  NeedsYouSkeleton,
} from "./components/home/skeletons";
import { mustRead } from "./components/home/must-read";

/**
 * Home: what is waiting on this person, then what is happening.
 *
 * Each section is its own module (components/home/) with an `available`
 * check, the limit set by permissions and the workspace's switched-off areas,
 * and a server component that renders only what this person is involved in
 * (docs/plans/home-page.md). Sections stream in under their own Suspense, so
 * a slow one does not hold up "Needs you", and a failing one does not blank
 * the page.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const requestedActivity = (await searchParams)[ACTIVITY_PARAM];
  const tenantUser = await getCurrentTenantUser();
  const db = createScopedDb(tenantUser.tenantId);
  const sections = enabledSections(tenantUser.tenant?.settings);

  // Closed on the person's account (their preferences), or in this browser
  // from before that was stored (the cookie).
  const preferences = readPreferences(tenantUser.preferences);
  const permissions = tenantUser.role.permissions as string[];
  const canInvite = hasPermission(permissions, PERMISSIONS.ADMIN_USERS);
  const canChooseSections = hasPermission(permissions, PERMISSIONS.ADMIN_SETTINGS);
  const gettingStartedDismissed =
    preferences.gettingStartedDismissed ||
    (await cookies()).get(GETTING_STARTED_COOKIE)?.value === "1";

  return (
    <PageContainer>
      {/* No visible title: the sidebar already says where you are. The
          heading stays for screen readers and the page outline. */}
      <h1 className="sr-only">Home</h1>

      {!gettingStartedDismissed && (
        <Suspense
          fallback={
            <GettingStartedSkeleton steps={gettingStartedStepCount(canInvite, canChooseSections)} />
          }
        >
          <GettingStartedSlot
            db={db}
            workspaceName={tenantUser.tenant?.name ?? ""}
            canInvite={canInvite}
            canChooseSections={canChooseSections}
            // Done once any section is on, or once the admin has looked and
            // chosen none (the settings page records that).
            hasChosenSections={
              preferences.sectionsReviewed || Object.values(sections).some(Boolean)
            }
          />
        </Suspense>
      )}

      {needsYou.available() && (
        <ErrorBoundary>
          <Suspense fallback={<NeedsYouSkeleton />}>
            <needsYou.NeedsYou db={db} caller={tenantUser} sections={sections} />
          </Suspense>
        </ErrorBoundary>
      )}

      {teamQueues.available(tenantUser, sections) && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <teamQueues.TeamQueues db={db} caller={tenantUser} sections={sections} />
          </Suspense>
        </ErrorBoundary>
      )}

      {yourReports.available(sections) && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <yourReports.YourReports db={db} callerId={tenantUser.id} sections={sections} />
          </Suspense>
        </ErrorBoundary>
      )}

      {whatsNew.available() && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <whatsNew.WhatsNew db={db} callerId={tenantUser.id} sections={sections} />
          </Suspense>
        </ErrorBoundary>
      )}

      {activity.available() && (
        <ErrorBoundary>
          <Suspense fallback={<ActivitySkeleton />}>
            <activity.Activity
              db={db}
              caller={tenantUser}
              sections={sections}
              requested={
                requestedActivity === "mine" || requestedActivity === "everyone"
                  ? requestedActivity
                  : null
              }
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </PageContainer>
  );
}

/** The checklist's counts, asked only while the card is still showing. */
async function GettingStartedSlot({
  db,
  workspaceName,
  canInvite,
  canChooseSections,
  hasChosenSections,
}: {
  db: ScopedDb;
  workspaceName: string;
  canInvite: boolean;
  canChooseSections: boolean;
  hasChosenSections: boolean;
}) {
  const count = (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) =>
    q.then((r) => mustRead(r, "the getting-started counts").count ?? 0);
  const [files, parts, boms, submittedEcos, releasedFiles, teammates] = await Promise.all([
    count(db.from("files").select("*", { count: "exact", head: true }).is("deletedAt", null)),
    count(db.from("parts").select("*", { count: "exact", head: true }).is("deletedAt", null)),
    count(db.from("boms").select("*", { count: "exact", head: true }).is("deletedAt", null)),
    count(
      db
        .from("ecos")
        .select("*", { count: "exact", head: true })
        .is("deletedAt", null)
        .neq("status", "DRAFT")
    ),
    count(
      db
        .from("files")
        .select("*", { count: "exact", head: true })
        .is("deletedAt", null)
        .not("releasedVersion", "is", null)
    ),
    count(db.from("tenant_users").select("*", { count: "exact", head: true }).eq("isActive", true)),
  ]);

  return (
    <GettingStarted
      hasFiles={files > 0}
      hasParts={parts > 0}
      hasBoms={boms > 0}
      hasSubmittedEco={submittedEcos > 0}
      hasReleasedFile={releasedFiles > 0}
      hasTeammate={teammates > 1}
      canInvite={canInvite}
      canChooseSections={canChooseSections}
      hasChosenSections={hasChosenSections}
      workspaceName={workspaceName}
      dismissed={false}
    />
  );
}
