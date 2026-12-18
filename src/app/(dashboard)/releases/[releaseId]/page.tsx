import { notFound } from "next/navigation";
import { getServiceClient } from "@/lib/db";
import { getCurrentTenantUser } from "@/lib/auth";
import { getReleaseById, hideReleaseFiles } from "@/lib/releases";
import { folderFilter, getFolderAccessScope } from "@/lib/folder-access";
import { ReleasePageClient } from "./release-page-client";

export default async function ReleasePage({ params }: { params: Promise<{ releaseId: string }> }) {
  const tenantUser = await getCurrentTenantUser();
  const db = getServiceClient();
  const { releaseId } = await params;
  const loaded = await getReleaseById(db, tenantUser.tenantId, releaseId);
  if (!loaded) notFound();
  // Files in folders the reader cannot open are left out (AUD-003 ACL-1).
  const { release, filesHidden } = await hideReleaseFiles(
    db,
    tenantUser.tenantId,
    loaded,
    folderFilter(await getFolderAccessScope(tenantUser))
  );

  return <ReleasePageClient release={release} filesHidden={filesHidden} />;
}
