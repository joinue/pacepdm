import { Suspense } from "react";
import { getCurrentTenantUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ShieldAlert } from "@/components/icons";
import { PageContainer } from "@/components/ui/page-container";

/**
 * Per-segment permission gate for the admin section.
 *
 * "Can open *some* admin page" was once the only fence, in a parent
 * `admin/layout.tsx`. It is the right rule for the hub (which now applies it
 * itself) but says nothing about the page being asked for. That approximation was
 * harmless while Admin was the only role with any `admin.*` permission — the
 * check was effectively "is Admin". It stopped being harmless the moment a
 * role could hold exactly one of them (see docs/decisions/system-roles.md):
 * a Manager holds `admin.users`, and would otherwise have reached the
 * lifecycle editor, the workflow builder, and the roles screen by URL, each
 * rendering fully and then 403-ing on save.
 *
 * So every admin segment declares its own requirement in a `layout.tsx`:
 *
 *   export default function Layout({ children }: { children: React.ReactNode }) {
 *     return (
 *       <AdminGate permission={PERMISSIONS.ADMIN_LIFECYCLE} fallback={<LifecycleLoading />}>
 *         {children}
 *       </AdminGate>
 *     );
 *   }
 *
 * The permission must be the same one the segment's write routes declare, and
 * the same one its entry in `adminItems` (nav-items.ts) is gated on. Three
 * places, one answer — a new admin page needs all three.
 *
 * This is defence in depth, not the boundary. The boundary is still the
 * permission declared on each route handler; this only stops the UI offering
 * a page whose every action would be refused. `getCurrentTenantUser` is
 * memoised per request, so the extra call costs nothing.
 */
export function AdminGate({
  permission,
  fallback,
  children,
}: {
  permission: string;
  /**
   * The segment's own skeleton, normally its `loading.tsx`. A layout sits
   * above its segment's loading boundary, so while the gate resolves the
   * caller the nearest boundary used to be the dashboard home's: four stat
   * cards and an activity feed flashed on the way into every admin page that
   * had not finished prefetching. The gate now suspends here, inside the
   * segment, with the segment's own shape.
   */
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={fallback ?? null}>
      <Gate permission={permission}>{children}</Gate>
    </Suspense>
  );
}

async function Gate({ permission, children }: { permission: string; children: React.ReactNode }) {
  const tenantUser = await getCurrentTenantUser();
  const permissions = tenantUser.role.permissions as string[];

  if (!hasPermission(permissions, permission)) return <AccessDenied />;

  return <>{children}</>;
}

export function AccessDenied() {
  return (
    <PageContainer>
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <ShieldAlert className="w-12 h-12 text-destructive mb-4" />
        <h2 className="text-xl font-semibold mb-2">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          You do not have permission to access this page. Contact your workspace administrator if
          you believe this is an error.
        </p>
      </div>
    </PageContainer>
  );
}
