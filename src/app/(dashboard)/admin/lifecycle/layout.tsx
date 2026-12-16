import { AdminGate } from "../admin-gate";
import LifecycleLoading from "./loading";
import { PERMISSIONS } from "@/lib/permissions";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AdminGate permission={PERMISSIONS.ADMIN_LIFECYCLE} fallback={<LifecycleLoading />}>
      {children}
    </AdminGate>
  );
}
