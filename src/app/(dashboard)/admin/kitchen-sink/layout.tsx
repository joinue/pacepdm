import { notFound } from "next/navigation";
import { AdminGate } from "../admin-gate";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The kitchen sink is a development tool, not a feature: outside `next dev`
 * it does not exist. Hiding the sidebar entry in production was not enough,
 * because every workspace's Admin could still open it by URL. Locally it
 * still asks for admin.settings, like the entry that leads to it.
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV !== "development") notFound();
  return <AdminGate permission={PERMISSIONS.ADMIN_SETTINGS}>{children}</AdminGate>;
}
