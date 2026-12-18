import { ShieldAlert } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { PageContainer } from "@/components/ui/page-container";
import { getCurrentTenantUser } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { preloadFetches } from "@/lib/preload-fetches";
import { SharedView } from "./shared-view";
import { initialSharedRequests, readSharedLocation } from "./initial-requests";

export const metadata = { title: "Shared" };

/**
 * /shared — the share links you have sent outside the workspace, and which of
 * them need a look: revised since they were last opened, now obsolete, not
 * opened a week on, or about to expire. Someone with "Manage settings" can
 * also see everyone's.
 *
 * Takes "Create share links", the permission that makes them. The first
 * request is started from the document, before the view's bundle has loaded.
 */
export default async function SharedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [tenantUser, params] = await Promise.all([getCurrentTenantUser(), searchParams]);
  const permissions = tenantUser.role.permissions as string[];

  if (!hasPermission(permissions, PERMISSIONS.SHARE_CREATE)) {
    return (
      <PageContainer>
        <EmptyState
          icon={ShieldAlert}
          title="You cannot share outside the workspace"
          description='Sharing needs "Create share links". Ask a workspace administrator if you need it.'
        />
      </PageContainer>
    );
  }

  const canSeeEveryone = hasPermission(permissions, PERMISSIONS.ADMIN_SETTINGS);
  const requested = readSharedLocation({
    get: (name) => {
      const value = params[name];
      return typeof value === "string" ? value : null;
    },
  });
  const location = canSeeEveryone ? requested : { ...requested, who: "mine" as const };
  preloadFetches(initialSharedRequests(location));
  return <SharedView initial={location} canSeeEveryone={canSeeEveryone} />;
}
