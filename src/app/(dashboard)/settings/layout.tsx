import { HelpButton } from "@/components/help/help-button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsNav } from "./settings-nav";

/**
 * /settings — what each person controls about their own account.
 *
 * Workspace settings are an admin's, under /admin/settings. These are the
 * signed-in person's own, and every route behind them touches only the
 * caller's row. One section per segment, so each has its own address and its
 * own skeleton; the title and the section nav live here and stay put while
 * the section below them changes.
 */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <PageContainer width="narrow">
      <PageHeader
        help={<HelpButton article="your-account/profile" label="Help with your account" />}
        title="Settings"
        description="Your own account in this workspace."
      />
      <SettingsNav />
      {children}
    </PageContainer>
  );
}
