import { getServiceClient } from "@/lib/db";
import { getCurrentTenantUser } from "@/lib/auth";
import { workspaceLogoUrlFor } from "@/lib/workspace-logo";
import { workspaceTimeZone } from "@/lib/timezone-server";
import { SettingsClient } from "./settings-client";

export default async function SettingsPage() {
  const tenantUser = await getCurrentTenantUser();
  const db = getServiceClient();

  const [{ data: tenant }, zone] = await Promise.all([
    db.from("tenants").select("settings").eq("id", tenantUser.tenantId).single(),
    workspaceTimeZone(),
  ]);
  // A workspace whose only zone is still project reporting's sees that zone
  // here, so the next save of this page moves it across
  // (docs/plans/timezones.md).
  const settings = (tenant?.settings as Record<string, unknown>) ?? {};

  return (
    <SettingsClient
      tenantName={tenantUser.tenant.name}
      tenantSlug={tenantUser.tenant.slug}
      // The upload is offered once migration 080 has added the column.
      logo={
        "logoKey" in tenantUser.tenant
          ? { url: workspaceLogoUrlFor(tenantUser.tenant.logoKey) }
          : null
      }
      initialSettings={{ ...settings, timezone: zone ?? "" }}
    />
  );
}
