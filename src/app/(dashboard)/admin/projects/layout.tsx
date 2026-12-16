import { AdminGate } from "../admin-gate";
import ProjectBoardSetupLoading from "./loading";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The project board's settings need `project.configure`: the permission the
 * product line and stage routes declare, and the one its admin hub entry is
 * gated on.
 *
 * It is not an `admin.*` permission, on purpose: a Manager sets the board up
 * without holding the admin family. The hub lists it for anyone holding
 * `project.configure`, so a custom role with only that reaches this gate too.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AdminGate permission={PERMISSIONS.PROJECT_CONFIGURE} fallback={<ProjectBoardSetupLoading />}>
      {children}
    </AdminGate>
  );
}
