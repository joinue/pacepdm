import { getCurrentTenantUser } from "@/lib/auth";
import { createScopedDb } from "@/lib/tenant-db";
import { eligiblePeople, listItems, loadReportingForm } from "@/lib/project-store";
import { BoardSetup } from "./board-setup";

export const metadata = { title: "Project Board Setup" };

/**
 * /admin/projects — the project board's two lists: product lines (its
 * columns) and stages (how far along a card is).
 *
 * Below them, weekly reporting: the deadline, who is chased and who is told,
 * and the switch that turns the reminders on.
 *
 * Read on the server so everything arrives with the page.
 */
export default async function ProjectBoardSetupPage() {
  const tenantUser = await getCurrentTenantUser();
  const db = createScopedDb(tenantUser.tenantId);
  const [lines, stages, reporting, people] = await Promise.all([
    listItems(db, "product_lines"),
    listItems(db, "project_stages"),
    loadReportingForm(db),
    eligiblePeople(db),
  ]);

  return <BoardSetup lines={lines} stages={stages} reporting={reporting} people={people} />;
}
