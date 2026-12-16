import type { Metadata } from "next";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { Comparison } from "./components/comparison";
import { Faq } from "./components/faq";
import { FeatureBento } from "./components/feature-bento";
import { FinalCta } from "./components/final-cta";
import { Hero } from "./components/hero";
import { Pricing } from "./components/pricing";
import { Principles } from "./components/principles";
import { ViewerSection } from "./components/viewer-section";

const TITLE = "PACE PDM | Product data management for hardware teams";
const DESCRIPTION =
  "PACE PDM holds your CAD files, parts, BOMs and ECOs, with check-out, revisions and approvals. It runs in a browser and is free while in beta.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: { title: TITLE, description: DESCRIPTION, siteName: "PACE PDM", type: "website" },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

export default function MarketingPage() {
  return (
    <MarketingShell>
      <Hero />
      <FeatureBento />
      <ViewerSection />
      <Principles />
      <Comparison />
      <Pricing />
      <Faq />
      <FinalCta />
    </MarketingShell>
  );
}
