import { getCurrentTenantUser } from "@/lib/auth";
import { createScopedDb } from "@/lib/tenant-db";
import { listItems } from "@/lib/project-store";
import { BoardSetup } from "./board-setup";

export const metadata = { title: "Project Board Setup" };

/**
 * /admin/projects — the project board's two lists: product lines (its
 * columns) and stages (how far along a card is).
 *
 * Read on the server so the lists arrive with the page. Reporting settings
 * (the weekly deadline, who is chased and who is told) are not here yet; see
 * docs/plans/project-board.md, section 6.
 */
export default async function ProjectBoardSetupPage() {
  const tenantUser = await getCurrentTenantUser();
  const db = createScopedDb(tenantUser.tenantId);
  const [lines, stages] = await Promise.all([
    listItems(db, "product_lines"),
    listItems(db, "project_stages"),
  ]);

  return <BoardSetup lines={lines} stages={stages} />;
}
