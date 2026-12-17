import { getCurrentTenantUser } from "@/lib/auth";
import { issueCustomerFieldOf, issueCustomFieldsOf, issueSeveritiesOf } from "@/lib/issues";
import { preloadFetches } from "@/lib/preload-fetches";
import { requireWorkspaceSection } from "@/lib/workspace-sections-server";
import { issueUrl } from "../initial-requests";
import { IssueView } from "./issue-view";

export const metadata = { title: "Issue" };

/**
 * /issues/[issueId]: one issue. A notification about an issue links here.
 *
 * The issue is not looked up here. The view reads it from its route, which
 * the document has already asked for, and an id that is unknown, withdrawn or
 * another workspace's is answered there with a 404 the view shows inside the
 * app. A second read on the server would only reword that rare case, at the
 * cost of a query on every issue opened (docs/plans/production-readiness.md,
 * item 12, decided the same for BOMs and ECOs).
 */
export default async function IssuePage({ params }: { params: Promise<{ issueId: string }> }) {
  await requireWorkspaceSection("issues");
  const { issueId } = await params;
  const tenantUser = await getCurrentTenantUser();

  preloadFetches([issueUrl(issueId)]);
  return (
    <IssueView
      issueId={issueId}
      severities={issueSeveritiesOf(tenantUser.tenant?.settings)}
      askCustomer={issueCustomerFieldOf(tenantUser.tenant?.settings)}
      customFields={issueCustomFieldsOf(tenantUser.tenant?.settings)}
    />
  );
}
