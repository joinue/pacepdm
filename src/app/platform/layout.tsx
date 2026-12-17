import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getPlatformAdmin } from "@/lib/platform-admin";
import { appHomeHref } from "@/lib/platform-feedback";
import { PlatformShell } from "./components/platform-shell";

export const metadata: Metadata = {
  title: { default: "Platform admin", template: "%s · PACE admin" },
  robots: { index: false, follow: false },
};

/**
 * The platform admin portal: PACE's own back office, served on admin.<domain>
 * (the proxy rewrites `/` here). Open only to the emails in
 * PACE_OPERATOR_EMAILS. Anyone else signed in gets a 404, so the portal never
 * confirms it exists; signed out, they are asked to sign in first.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  if (!(await getSession())) redirect("/login?next=/platform");
  const admin = await getPlatformAdmin();
  if (!admin) notFound();

  const appHref = appHomeHref((await headers()).get("host") ?? "");

  return (
    <PlatformShell email={admin.email ?? ""} appHref={appHref}>
      {children}
    </PlatformShell>
  );
}
