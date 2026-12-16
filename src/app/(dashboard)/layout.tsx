import { getCurrentTenantUser } from "@/lib/auth";
import { AVATARS_URL, avatarUrlFor } from "@/lib/avatars";
import { preloadFetches } from "@/lib/preload-fetches";
import { AppShell } from "@/components/layout/app-shell";
import { AvatarProvider } from "@/components/providers/avatar-provider";
import { TenantProvider } from "@/components/providers/tenant-provider";
import { NotificationProvider } from "@/components/providers/notification-provider";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const tenantUser = await getCurrentTenantUser();

  // Profile pictures switch themselves on. The row above is read with
  // `select *`, so it has an `avatarKey` (null for most people) from the
  // moment migration 069 is applied and not before. Until then nothing asks
  // for a picture and the profile page offers no upload that could only fail.
  // Once 069 is live everywhere this is always true and can go.
  const avatarsAvailable = "avatarKey" in tenantUser;

  // Everyone else's pictures are one small list that `AvatarProvider` fetches
  // on mount. Starting it from the document means it is usually back by the
  // time the first list of people draws.
  if (avatarsAvailable) preloadFetches([AVATARS_URL]);

  return (
    <TenantProvider
      tenantUser={{
        id: tenantUser.id,
        fullName: tenantUser.fullName,
        email: tenantUser.email,
        tenantId: tenantUser.tenantId,
        tenantName: tenantUser.tenant.name,
        tenantSlug: tenantUser.tenant.slug,
        role: tenantUser.role.name,
        permissions: tenantUser.role.permissions as string[],
      }}
    >
      <AvatarProvider
        selfId={tenantUser.id}
        selfAvatarUrl={avatarUrlFor(tenantUser.avatarKey)}
        available={avatarsAvailable}
      >
        <NotificationProvider>
          <AppShell>{children}</AppShell>
        </NotificationProvider>
      </AvatarProvider>
    </TenantProvider>
  );
}
