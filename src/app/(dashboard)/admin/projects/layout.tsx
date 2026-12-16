import { AdminGate } from "../admin-gate";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The project board's settings need `project.configure`: the permission the
 * product line and stage routes declare, and the one its admin hub entry is
 * gated on.
 *
 * It is not an `admin.*` permission, on purpose: a Manager sets the board up
 * without holding the admin family. The parent `admin/layout.tsx` admits
 * anyone who can open some admin hub entry, so a custom role holding only
 * `project.configure` reaches this gate too.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate permission={PERMISSIONS.PROJECT_CONFIGURE}>{children}</AdminGate>;
}
