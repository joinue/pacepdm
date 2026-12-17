import { getServiceClient } from "@/lib/db";
import { platformPageMetadata } from "@/lib/platform-admin";
import { listFeedback } from "@/lib/platform-data";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { FeedbackList } from "../components/feedback-list";

export const generateMetadata = platformPageMetadata("Feature requests");

/** Behind the portal's layout gate, so a cross-tenant read is right here. */
export default async function Page() {
  const items = await listFeedback(getServiceClient(), "feature");
  return (
    <PageContainer width="medium">
      <PageHeader
        title="Feature requests"
        description="What people wish PACE did, from every workspace."
      />
      <FeedbackList items={items} noun="feature requests" />
    </PageContainer>
  );
}
