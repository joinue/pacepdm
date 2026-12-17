import { HelpButton } from "@/components/help/help-button";
import { createScopedDb } from "@/lib/tenant-db";
import { selectAll } from "@/lib/paged-query";
import { getCurrentTenantUser, hasPermission, PERMISSIONS } from "@/lib/auth";
import { AuditLogClient, type AuditUser } from "./audit-log-client";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { ShieldAlert } from "@/components/icons";
import { preload } from "react-dom";

export default async function AuditLogPage() {
  const tenantUser = await getCurrentTenantUser();
  const permissions = tenantUser.role.permissions as string[];

  // Tenant-wide audit data is sensitive — gate it. Per-object history
  // (e.g. a single part's events) should be exposed on detail pages and
  // is intentionally NOT covered by this permission.
  if (!hasPermission(permissions, PERMISSIONS.AUDIT_VIEW)) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <ShieldAlert className="w-12 h-12 text-destructive mb-4" />
        <h2 className="text-xl font-semibold mb-2">Access Denied</h2>
        <p className="text-muted-foreground max-w-md">
          You do not have permission to view the audit log. Contact your workspace administrator if
          you believe this is an error.
        </p>
      </div>
    );
  }

  // The first page of the log, which the client asks for the moment it
  // mounts: the same URL, so the browser pairs the two.
  preload("/api/audit-log", { as: "fetch", crossOrigin: "anonymous" });

  // The people the "User" filter offers: everyone who has ever been in the
  // workspace, since someone since removed still has entries in the log.
  const db = createScopedDb(tenantUser.tenantId);
  const users = await selectAll<AuditUser>((from, to) =>
    db
      .from("tenant_users")
      .select("id, fullName, email")
      .order("fullName")
      .order("id")
      .range(from, to)
  );

  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="workspace-admin/audit-log" label="How the audit log works" />}
        title="Audit Log"
        description="Every change to tenant-visible state, append-only."
      />
      <AuditLogClient users={users} />
    </PageContainer>
  );
}
