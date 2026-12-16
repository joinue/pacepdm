import type { Metadata } from "next";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { Comparison } from "./components/comparison";
import { Faq } from "./components/faq";
import { FeatureBento } from "./components/feature-bento";
import { FinalCta } from "./components/final-cta";
import { Hero } from "./components/hero";
import { HowItWorks } from "./components/how-it-works";
import { Pricing } from "./components/pricing";
import { Principles } from "./components/principles";
import { ViewerSection } from "./components/viewer-section";

const TITLE = "PACE PDM | Product data management for hardware teams";
const DESCRIPTION =
  "A file vault with check-out, readable revisions, multi-level BOMs, change orders with routed approvals and a CAD viewer in the browser. Free while in beta.";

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
      <HowItWorks />
      <Principles />
      <Comparison />
      <Pricing />
      <Faq />
      <FinalCta />
    </MarketingShell>
  );
}
