import { getCurrentTenantUser } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { preloadFetches } from "@/lib/preload-fetches";
import { initialProfileRequests } from "./initial-requests";
import { ProfileView } from "./profile-view";

/**
 * /profile — the signed-in person's own account.
 *
 * A server component for two things the view cannot do for itself: start its
 * first requests from the document, and know whether this person signs in
 * through their company, and so has no password to change.
 */
export default async function ProfilePage() {
  const tenantUser = await getCurrentTenantUser();
  const permissions = (tenantUser.role?.permissions as string[] | null) ?? [];
  preloadFetches(initialProfileRequests(hasPermission(permissions, PERMISSIONS.PROJECT_VIEW)));

  return <ProfileView passwordManagedBySso={tenantUser.ssoProvisioned === true} />;
}
