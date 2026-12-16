import { AdminGate } from "../admin-gate";
import AdminUsersLoading from "./loading";
import { PERMISSIONS } from "@/lib/permissions";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AdminGate permission={PERMISSIONS.ADMIN_USERS} fallback={<AdminUsersLoading />}>
      {children}
    </AdminGate>
  );
}
