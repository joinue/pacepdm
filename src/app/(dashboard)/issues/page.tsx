import { getCurrentTenantUser } from "@/lib/auth";
import {
  isIssueTab,
  issueCustomerFieldOf,
  issueCustomFieldsOf,
  issueSeveritiesOf,
  type IssueTab,
} from "@/lib/issues";
import { PERMISSIONS, hasPermission } from "@/lib/permissions";
import { preloadFetches } from "@/lib/preload-fetches";
import { requireWorkspaceSection } from "@/lib/workspace-sections-server";
import { ISSUE_COUNTS_URL, TAB_PARAM, issuesUrl } from "./initial-requests";
import { IssuesView } from "./issues-view";

export const metadata = { title: "Issues" };

/**
 * /issues: problems and complaints reported to engineering.
 *
 * It opens on the tab that is this person's business. Someone who can manage
 * issues sees what is waiting to be picked up; everyone else sees what they
 * reported, because what they came for is what happened to it. `?tab=` says
 * otherwise, and is read here so the request the page starts from the
 * document is the one the view makes.
 */
export default async function IssuesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireWorkspaceSection("issues");
  const tenantUser = await getCurrentTenantUser();
  const params = await searchParams;

  const permissions = Array.isArray(tenantUser.role?.permissions)
    ? (tenantUser.role.permissions as string[])
    : [];
  const asked = params[TAB_PARAM];
  const tab: IssueTab = isIssueTab(asked)
    ? asked
    : hasPermission(permissions, PERMISSIONS.ISSUE_MANAGE)
      ? "new"
      : "reported";

  preloadFetches([issuesUrl(tab), ISSUE_COUNTS_URL]);
  return (
    <IssuesView
      initialTab={tab}
      severities={issueSeveritiesOf(tenantUser.tenant?.settings)}
      askCustomer={issueCustomerFieldOf(tenantUser.tenant?.settings)}
      customFields={issueCustomFieldsOf(tenantUser.tenant?.settings)}
    />
  );
}
