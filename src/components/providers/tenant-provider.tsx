"use client";

import { createContext, useContext, ReactNode } from "react";
import { enabledSections, type SectionSwitches } from "@/lib/workspace-sections";

interface TenantUserContext {
  id: string;
  fullName: string;
  email: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  /** The workspace's logo (lib/workspace-logo.ts), or null when it has none. */
  tenantLogoUrl?: string | null;
  role: string;
  permissions: string[];
  /** Which optional sections this workspace has on (lib/workspace-sections.ts). */
  sections: SectionSwitches;
  /** One of the people who run PACE (lib/platform-admin.ts): shows the portal link. */
  isPlatformAdmin?: boolean;
}

const TenantContext = createContext<TenantUserContext | null>(null);

export function TenantProvider({
  tenantUser,
  children,
}: {
  /** `sections` may be left out: every section is then on, as it is by default. */
  tenantUser: Omit<TenantUserContext, "sections"> & { sections?: SectionSwitches };
  children: ReactNode;
}) {
  const value: TenantUserContext = {
    ...tenantUser,
    sections: tenantUser.sections ?? enabledSections(null),
  };
  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

/**
 * Which optional sections this workspace has on. Unlike `useTenantUser`, this
 * does not need the provider: outside it (a component rendered on its own)
 * every section reads as on, which is the default.
 */
export function useWorkspaceSections(): SectionSwitches {
  return useContext(TenantContext)?.sections ?? ALL_SECTIONS_ON;
}

const ALL_SECTIONS_ON = enabledSections(null);

export function useTenantUser() {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error("useTenantUser must be used within a TenantProvider");
  }
  return context;
}
