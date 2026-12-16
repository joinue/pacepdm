import { AdminGate } from "../admin-gate";
import AdminSsoLoading from "./loading";
import { PERMISSIONS } from "@/lib/permissions";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AdminGate permission={PERMISSIONS.ADMIN_SETTINGS} fallback={<AdminSsoLoading />}>
      {children}
    </AdminGate>
  );
}
