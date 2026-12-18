import { requireWorkspaceSection } from "@/lib/workspace-sections-server";
import { getCurrentTenantUser } from "@/lib/auth";
import { createScopedDb } from "@/lib/tenant-db";
import { eligiblePeople, loadBoardLists, loadReportingForm } from "@/lib/project-store";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { BoardSetup } from "./board-setup";

export const metadata = { title: "Project Board Setup" };

/**
 * /admin/projects — what the project board is built from: product lines
 * (its columns), and project types, each with the stages a project of that
 * type moves through.
 *
 * Below them, weekly reporting: the deadline, who is chased and who is told,
 * and the switch that turns the reminders on.
 *
 * Read on the server so everything arrives with the page.
 */
export default async function ProjectBoardSetupPage() {
  await requireWorkspaceSection("projects");
  const tenantUser = await getCurrentTenantUser();
  const db = createScopedDb(tenantUser.tenantId);
  const [{ lines, types, stages }, reporting, people] = await Promise.all([
    loadBoardLists(db),
    loadReportingForm(db),
    eligiblePeople(db),
  ]);

  // The reporting zone is the workspace's, so only someone who may change
  // Admin → Settings can change it from here.
  const canSetTimezone = hasPermission(
    tenantUser.role.permissions as string[],
    PERMISSIONS.ADMIN_SETTINGS
  );

  return (
    <BoardSetup
      lines={lines}
      types={types}
      stages={stages}
      reporting={reporting}
      people={people}
      canSetTimezone={canSetTimezone}
    />
  );
}
