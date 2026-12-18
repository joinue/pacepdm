import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { getCurrentTenantUser } from "@/lib/auth";
import { createScopedDb, type ScopedDb } from "@/lib/tenant-db";
import { readPreferences, type GettingStartedStep } from "@/lib/user-preferences";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { enabledSections } from "@/lib/workspace-sections";
import { PageContainer } from "@/components/ui/page-container";
import { ErrorBoundary } from "@/components/ui/error-boundary";
import { GettingStarted } from "./components/getting-started";
import { GETTING_STARTED_COOKIE } from "./components/getting-started-cookie";
import { arrangeHomeSections, isPinnedHomeSection, type HomeSectionId } from "@/lib/home-sections";
import * as startSomething from "./components/home/start-something";
import { CustomizeHome } from "./components/home/customize-home";
import { HomeShapeCookie } from "./components/home/home-shape-cookie";
import { encodeHomeShape } from "./components/home/home-shape";
import * as needsYou from "./components/home/needs-you";
import * as teamQueues from "./components/home/team-queues";
import * as yourReports from "./components/home/your-reports";
import * as pickUp from "./components/home/pick-up";
import * as yourProjects from "./components/home/your-projects";
import * as changePipeline from "./components/home/change-pipeline";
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
 * (docs/plans/home-page.md), in the order the person chose. "Needs you",
 * when it leads, streams in first, then everything under it at once, so a
 * slow section does not hold it up and a late one does not push the page
 * down. Each has its own error boundary, so a
 * failing one does not blank the page.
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

  const requested =
    requestedActivity === "mine" || requestedActivity === "everyone" ? requestedActivity : null;

  // Check 1 for each section, and how to draw it. Check 2 is each section's
  // own read: one with nothing for this person renders nothing.
  const modules: Record<HomeSectionId, { available: boolean; render: () => ReactNode }> = {
    "start-something": {
      available: startSomething.available(tenantUser, sections),
      render: () => <startSomething.StartSomething caller={tenantUser} sections={sections} />,
    },
    "needs-you": {
      available: needsYou.available(),
      render: () => <needsYou.NeedsYou db={db} caller={tenantUser} sections={sections} />,
    },
    "team-queues": {
      available: teamQueues.available(tenantUser, sections),
      render: () => <teamQueues.TeamQueues db={db} caller={tenantUser} sections={sections} />,
    },
    "your-reports": {
      available: yourReports.available(sections),
      render: () => (
        <yourReports.YourReports db={db} callerId={tenantUser.id} sections={sections} />
      ),
    },
    "pick-up": {
      available: pickUp.available(),
      render: () => <pickUp.PickUp db={db} caller={tenantUser} />,
    },
    "your-projects": {
      available: yourProjects.available(tenantUser, sections),
      render: () => <yourProjects.YourProjects db={db} callerId={tenantUser.id} />,
    },
    "change-pipeline": {
      available: changePipeline.available(),
      render: () => <changePipeline.ChangePipeline db={db} callerId={tenantUser.id} />,
    },
    "whats-new": {
      available: whatsNew.available(),
      render: () => <whatsNew.WhatsNew db={db} callerId={tenantUser.id} sections={sections} />,
    },
    activity: {
      available: activity.available(),
      render: () => (
        <activity.Activity db={db} caller={tenantUser} sections={sections} requested={requested} />
      ),
    },
  };

  // Check 3: the person's own order and what they hid (Customize Home).
  const fullOrder = arrangeHomeSections(preferences.homeOrder);
  const hidden = new Set(preferences.homeHidden);
  const canHave = fullOrder.filter((id) => modules[id].available);
  const shown = canHave.filter((id) => !hidden.has(id) && !isPinnedHomeSection(id));
  const showStart = canHave.includes("start-something") && !hidden.has("start-something");

  const block = (id: HomeSectionId) => (
    <ErrorBoundary key={id}>{modules[id].render()}</ErrorBoundary>
  );
  const activityShown = shown.includes("activity");
  const [lead, ...rest] = shown;

  return (
    <PageContainer>
      {/* No visible title: the sidebar already says where you are. The
          heading stays for screen readers and the page outline. */}
      <h1 className="sr-only">Home</h1>

      {!gettingStartedDismissed && (
        <Suspense fallback={<GettingStartedSkeleton />}>
          <GettingStartedSlot
            db={db}
            workspaceName={tenantUser.tenant?.name ?? ""}
            canInvite={canInvite}
            canChooseSections={canChooseSections}
            skipped={preferences.gettingStartedSkipped}
            // Done once any section is on, or once the admin has looked and
            // chosen none (the settings page records that).
            hasChosenSections={
              preferences.sectionsReviewed || Object.values(sections).some(Boolean)
            }
          />
        </Suspense>
      )}

      {showStart && block("start-something")}

      {lead === "needs-you" ? (
        // "Needs you" first, then everything under it, at once. Each section
        // used to stream in on its own: the ones without a placeholder landed
        // above whatever had already drawn, and a "Needs you" longer or
        // shorter than its placeholder moved everything below. A boundary
        // inside another is only shown once the outer one is, so nothing
        // under "Needs you" can be on screen before it. Everything under it
        // stands in the activity placeholder's place: a section with nothing
        // for this person renders nothing, so a placeholder for each would
        // draw some that then vanish.
        <Suspense
          fallback={
            <>
              <NeedsYouSkeleton />
              {activityShown && <ActivitySkeleton />}
            </>
          }
        >
          {block(lead)}
          <Suspense fallback={activityShown ? <ActivitySkeleton /> : null}>
            {rest.map(block)}
          </Suspense>
        </Suspense>
      ) : (
        // Moved or hidden by this person: everything arrives at once, for the
        // same reason.
        <Suspense fallback={activityShown ? <ActivitySkeleton /> : null}>
          {shown.map(block)}
        </Suspense>
      )}

      <HomeShapeCookie
        value={encodeHomeShape({
          gettingStarted: !gettingStartedDismissed,
          startActions: showStart ? startSomething.startActions(tenantUser, sections).length : 0,
          needsYou: lead === "needs-you",
          activity: activityShown,
        })}
      />
      <CustomizeHome
        shown={canHave}
        hidden={preferences.homeHidden}
        fullOrder={fullOrder}
        gettingStartedShown={!gettingStartedDismissed}
      />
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
  skipped,
}: {
  db: ScopedDb;
  workspaceName: string;
  canInvite: boolean;
  canChooseSections: boolean;
  hasChosenSections: boolean;
  skipped: GettingStartedStep[];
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
      skipped={skipped}
      dismissed={false}
    />
  );
}
