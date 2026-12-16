import { AdminGate } from "../admin-gate";
import AdminRolesLoading from "./loading";
import { PERMISSIONS } from "@/lib/permissions";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AdminGate permission={PERMISSIONS.ADMIN_ROLES} fallback={<AdminRolesLoading />}>
      {children}
    </AdminGate>
  );
}
