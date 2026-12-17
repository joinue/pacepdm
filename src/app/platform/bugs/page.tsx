import { getServiceClient } from "@/lib/db";
import { platformPageMetadata } from "@/lib/platform-admin";
import { listFeedback } from "@/lib/platform-data";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { FeedbackList } from "../components/feedback-list";

export const generateMetadata = platformPageMetadata("Bug reports");

/** Behind the portal's layout gate, so a cross-tenant read is right here. */
export default async function Page() {
  const items = await listFeedback(getServiceClient(), "bug");
  return (
    <PageContainer width="medium">
      <PageHeader
        title="Bug reports"
        description="What people say is broken, from every workspace."
      />
      <FeedbackList items={items} noun="bug reports" />
    </PageContainer>
  );
}
