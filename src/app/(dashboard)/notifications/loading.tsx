import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { NotificationListSkeleton } from "./list-skeleton";

/**
 * Reading width; the "N unread" description. Clear read / Mark all read only
 * appear once there is something to clear, so the header draws no buttons.
 */
export default function NotificationsLoading() {
  return (
    <PageContainer width="narrow">
      <PageHeaderSkeleton />
      <NotificationListSkeleton />
    </PageContainer>
  );
}
