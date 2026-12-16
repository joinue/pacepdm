import { withTenant } from "@/lib/api-route";
import { PERMISSIONS } from "@/lib/permissions";
import { listProjects } from "@/lib/project-store";

/**
 * The live projects by name, for anything outside the board that lets a
 * person pick one: an update names the project it is about.
 *
 * Not /api/projects, which works out every card's overdue state, reminder
 * pause and people on the way. A picker needs a name and an id.
 *
 * Same boundary as the board: `project.view`. A project's name is only sent
 * to someone who can open it.
 */
export const GET = withTenant(
  { permission: PERMISSIONS.PROJECT_VIEW },
  async ({ db, tenantUser }) => ({
    projects: (await listProjects(db, tenantUser))
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  })
);
