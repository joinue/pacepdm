import { HelpButton } from "@/components/help/help-button";
import Link from "next/link";
import { ChevronRight } from "@/components/icons";
import { getCurrentTenantUser } from "@/lib/auth";
import { ADMIN_SECTIONS, visibleAdminItems } from "@/components/layout/nav-items";
import { enabledSections } from "@/lib/workspace-sections";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { SectionLabel } from "@/components/ui/section-label";
import { AccessDenied } from "../admin-gate";

/**
 * The admin hub: every admin page the caller can open, and nothing else.
 *
 * Admin pages are not in the sidebar. "Admin" in the avatar menu lands here,
 * and it is offered on the same rule this page filters by, so nobody reaches
 * an empty hub. Each card's page still enforces its own permission in its
 * `layout.tsx`; this list only decides what is offered. A section with nothing
 * the caller can open is left out, heading and all.
 *
 * Somebody who can open no admin page at all is refused here. That fence
 * used to be `admin/layout.tsx`, above every segment's loading boundary, so
 * its await showed the dashboard home's skeleton on the way into each admin
 * page. Every other admin segment has a stricter gate of its own, and each
 * gate's permission is one of the hub's entries, so this page is the only
 * one the coarse rule still decides.
 *
 * It sits in the `(hub)` group so its `loading.tsx` wraps this page alone. At
 * `admin/loading.tsx` it would wrap every admin segment's layout too, and the
 * card grid would flash in front of each page's own skeleton.
 */
export default async function AdminPage() {
  const tenantUser = await getCurrentTenantUser();
  const items = visibleAdminItems(
    tenantUser.role.permissions as string[],
    enabledSections(tenantUser.tenant.settings)
  );
  if (items.length === 0) return <AccessDenied />;
  const sections = ADMIN_SECTIONS.map((section) => ({
    section,
    items: items.filter((item) => item.section === section),
  })).filter((s) => s.items.length > 0);

  return (
    <PageContainer>
      <PageHeader
        help={
          <HelpButton
            article="workspace-admin/workspace-settings"
            label="How workspace admin works"
          />
        }
        title="Admin"
        description={`Manage who can use ${tenantUser.tenant.name}, how changes are approved, and how the workspace is set up.`}
      />
      {sections.map(({ section, items }) => {
        const headingId = `admin-${section.toLowerCase().replace(/[^a-z]+/g, "-")}`;
        return (
          <section key={section} aria-labelledby={headingId} className="space-y-3">
            <SectionLabel id={headingId}>{section}</SectionLabel>
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="group block h-full rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Card className="h-full transition-colors duration-150 group-hover:bg-accent">
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2.5">
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                            <item.icon className="size-4" aria-hidden="true" />
                          </span>
                          <span className="truncate">{item.name}</span>
                          <ChevronRight
                            className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground"
                            aria-hidden="true"
                          />
                        </CardTitle>
                        <CardDescription>{item.description}</CardDescription>
                      </CardHeader>
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </PageContainer>
  );
}
