import { AdminGate } from "../admin-gate";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The project board's settings need `project.configure`: the permission the
 * product line and stage routes declare, and the one the sidebar entry is
 * gated on.
 *
 * It is not an `admin.*` permission, on purpose: a Manager sets the board up
 * without holding the admin family. One edge follows from that. The parent
 * `admin/layout.tsx` admits only roles holding some `admin.*` permission, so
 * a custom role with `project.configure` and none of those is refused there
 * before it reaches this gate. Manager holds `admin.users` and gets through.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminGate permission={PERMISSIONS.PROJECT_CONFIGURE}>{children}</AdminGate>;
}
