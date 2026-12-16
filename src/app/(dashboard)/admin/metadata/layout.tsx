import { AdminGate } from "../admin-gate";
import AdminMetadataLoading from "./loading";
import { PERMISSIONS } from "@/lib/permissions";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AdminGate permission={PERMISSIONS.ADMIN_METADATA} fallback={<AdminMetadataLoading />}>
      {children}
    </AdminGate>
  );
}
