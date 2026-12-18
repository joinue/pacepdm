import { getCurrentTenantUser } from "@/lib/auth";
import { getPlatformAdmin } from "@/lib/platform-admin";
import { AVATARS_URL, avatarUrlFor } from "@/lib/avatars";
import { workspaceLogoUrlFor } from "@/lib/workspace-logo";
import { preloadFetches } from "@/lib/preload-fetches";
import { AppShell } from "@/components/layout/app-shell";
import { AvatarProvider } from "@/components/providers/avatar-provider";
import { TenantProvider } from "@/components/providers/tenant-provider";
import { enabledSections } from "@/lib/workspace-sections";
import { NotificationProvider } from "@/components/providers/notification-provider";
import { HelpSheetProvider } from "@/components/help/sheet/help-sheet-provider";
import { TimeZoneProvider } from "@/components/providers/time-zone-provider";
import { readerTimeZone, requestLocale } from "@/lib/timezone-server";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const tenantUser = await getCurrentTenantUser();
  const [platformAdmin, readerZone, locale] = await Promise.all([
    getPlatformAdmin(),
    readerTimeZone(),
    requestLocale(),
  ]);

  // Everyone else's pictures are one small list that `AvatarProvider` fetches
  // on mount. Starting it from the document means it is usually back by the
  // time the first list of people draws.
  preloadFetches([AVATARS_URL]);

  return (
    <TenantProvider
      tenantUser={{
        id: tenantUser.id,
        fullName: tenantUser.fullName,
        email: tenantUser.email,
        tenantId: tenantUser.tenantId,
        tenantName: tenantUser.tenant.name,
        tenantSlug: tenantUser.tenant.slug,
        tenantLogoUrl: workspaceLogoUrlFor(tenantUser.tenant.logoKey),
        role: tenantUser.role.name,
        permissions: tenantUser.role.permissions as string[],
        sections: enabledSections(tenantUser.tenant.settings),
        isPlatformAdmin: platformAdmin !== null,
      }}
    >
      {/* Every date on the page renders on the server, on the reader's clock. */}
      <TimeZoneProvider clock={{ timeZone: readerZone.zone, source: readerZone.source, locale }}>
        <AvatarProvider selfId={tenantUser.id} selfAvatarUrl={avatarUrlFor(tenantUser.avatarKey)}>
          <NotificationProvider>
            {/* Any link to a help article opens it in a panel over the page. */}
            <HelpSheetProvider>
              <AppShell>{children}</AppShell>
            </HelpSheetProvider>
          </NotificationProvider>
        </AvatarProvider>
      </TimeZoneProvider>
    </TenantProvider>
  );
}
