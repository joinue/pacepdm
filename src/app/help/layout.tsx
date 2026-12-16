import type { Metadata } from "next";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { siteOrigin } from "@/lib/site-url";

// The help center is part of the public site: the same dark frame, nav and
// footer as the marketing page, served on pacepdm.com/help. The proxy sends
// app.pacepdm.com/help here too. docs/plans/help-center.md.

export const metadata: Metadata = {
  // Canonical and Open Graph links name the public site, whichever host served the page.
  metadataBase: new URL(siteOrigin()),
};

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return <MarketingShell>{children}</MarketingShell>;
}
