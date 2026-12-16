import { getCurrentTenantUser } from "@/lib/auth";
import { visibleAdminItems } from "@/components/layout/nav-items";
import { AccessDenied } from "./admin-gate";

/**
 * Coarse fence for the admin section: you need to be able to open at least
 * one admin page to be here at all. It is the same rule that decides whether
 * the avatar menu offers "Admin", so the menu never links to a refusal.
 *
 * It is deliberately not the real gate. Each segment declares the specific
 * permission its own pages and routes require via `<AdminGate>` in its
 * `layout.tsx` — a user who can open one admin page passes this check and is
 * still refused every segment but their own. See `admin-gate.tsx`.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const tenantUser = await getCurrentTenantUser();
  const permissions = tenantUser.role.permissions as string[];

  if (visibleAdminItems(permissions).length === 0) return <AccessDenied />;

  return <>{children}</>;
}
