import { PageContainer } from "@/components/ui/page-container";
import { PageHeaderSkeleton } from "@/components/ui/page-skeleton";
import { NOTIFICATION_TYPES } from "@/lib/notification-types";
import { ProfileCardsSkeleton } from "./components/profile-skeleton";

/** A bare "Profile" title over the page's four cards. */
export default function ProfileLoading() {
  return (
    <PageContainer width="narrow">
      <PageHeaderSkeleton description={false} />
      <ProfileCardsSkeleton prefRows={NOTIFICATION_TYPES.length} />
    </PageContainer>
  );
}
