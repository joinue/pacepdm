import { notFound } from "next/navigation";
import { getCurrentTenantUser } from "@/lib/auth";
import { enabledSections, type SectionId } from "@/lib/workspace-sections";

/**
 * For a section's own page: not found when the workspace has switched the
 * section off. The session is the cached one the layout already resolved, so
 * this costs nothing. The section's routes refuse on their own, in
 * `withTenant`; this is the page's half of the same rule.
 */
export async function requireWorkspaceSection(id: SectionId): Promise<void> {
  const tenantUser = await getCurrentTenantUser();
  if (!enabledSections(tenantUser.tenant?.settings)[id]) notFound();
}
