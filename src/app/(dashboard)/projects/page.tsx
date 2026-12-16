import { requireWorkspaceSection } from "@/lib/workspace-sections-server";
import { ShieldAlert } from "@/components/icons";
import { getCurrentTenantUser } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { createScopedDb } from "@/lib/tenant-db";
import { loadBoardLists } from "@/lib/project-store";
import { preloadFetches } from "@/lib/preload-fetches";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer } from "@/components/ui/page-container";
import { ProjectsView } from "./projects-view";
import { PROJECT_PARAM, initialBoardRequests } from "./initial-requests";

export const metadata = { title: "Projects" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /projects — the project board: a card per engineering project, a column
 * per product line.
 *
 * The page reads the lists the board is built from (they change rarely
 * and every card needs them to draw) and starts the card list's request from
 * the document. `?project=<id>` opens that card's drawer, which is how a
 * notification about a card links to it; its request is started here too.
 *
 * The board is kept inside engineering: without `project.view` there is no
 * board to show, and the routes behind it refuse the same people.
 */
export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireWorkspaceSection("projects");
  const [tenantUser, params] = await Promise.all([getCurrentTenantUser(), searchParams]);

  if (!hasPermission(tenantUser.role.permissions as string[], PERMISSIONS.PROJECT_VIEW)) {
    return (
      <PageContainer>
        <EmptyState
          icon={ShieldAlert}
          title="You do not have access to the project board"
          description="Ask a workspace administrator if you need to see it."
        />
      </PageContainer>
    );
  }

  const requested = params[PROJECT_PARAM];
  const openProjectId = typeof requested === "string" && UUID.test(requested) ? requested : null;
  preloadFetches(initialBoardRequests(openProjectId));

  const db = createScopedDb(tenantUser.tenantId);
  // Archived types and stages too: a card's history names the stage it left,
  // and that stage, or its type, may since have been archived.
  // Whether there is any card at all, so a board with none shows its empty
  // state straight away instead of a board of placeholders that collapses.
  const [{ lines, types, stages }, live] = await Promise.all([
    loadBoardLists(db, true),
    db.from("projects").select("id", { count: "exact", head: true }).is("archivedAt", null),
  ]);

  return (
    <ProjectsView
      lines={lines}
      types={types}
      stages={stages}
      initialProjectId={openProjectId}
      // An unanswered count says nothing; draw the placeholders then.
      hasProjects={live.count !== 0}
    />
  );
}
