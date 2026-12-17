import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { getPlatformAdmin } from "@/lib/platform-admin";
import { Logo } from "@/components/layout/logo";
import { PlatformNav } from "./components/platform-nav";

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

  return (
    <div className="flex min-h-dvh flex-col bg-frame">
      <header className="flex h-12 shrink-0 items-center gap-3 px-4 sm:px-6">
        <Logo size={22} />
        <span className="text-sm font-semibold tracking-tight">Platform admin</span>
        <PlatformNav />
        <span className="ml-auto hidden truncate text-xs text-muted-foreground sm:inline">
          {admin.email}
        </span>
      </header>
      <main className="flex-1 bg-panel p-4 sm:mx-2.5 sm:mb-2.5 sm:rounded-card sm:p-6 lg:p-7">
        {children}
      </main>
    </div>
  );
}
