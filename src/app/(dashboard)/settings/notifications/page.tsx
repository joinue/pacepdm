import { getCurrentTenantUser } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { preloadFetches } from "@/lib/preload-fetches";
import { initialNotificationSettingsRequests } from "./initial-requests";
import { NotificationSettingsView } from "./notification-settings-view";

/**
 * /settings/notifications — what reaches you, and how.
 *
 * A server component so the cards' first requests start from the document
 * rather than after their bundle has loaded and hydrated.
 */
export default async function SettingsNotificationsPage() {
  const tenantUser = await getCurrentTenantUser();
  const permissions = (tenantUser.role?.permissions as string[] | null) ?? [];
  preloadFetches(
    initialNotificationSettingsRequests(hasPermission(permissions, PERMISSIONS.PROJECT_VIEW))
  );

  return <NotificationSettingsView />;
}
