import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { buttonVariants } from "@/components/ui/button";
import { NOT_FOUND_TITLE } from "@/lib/platform-admin";

export const metadata: Metadata = {
  title: NOT_FOUND_TITLE,
};

/**
 * Any URL that matches no route at all. It renders inside the root layout, so
 * it has the theme and tokens but not the signed-in shell, and it reads no
 * session: signed-out visitors see it too, on both the app and marketing
 * hosts, because the proxy only sends paths in `APP_SECTIONS` to sign in.
 * "Home" is the marketing page on the apex and the dashboard (or sign-in) on
 * the app host. A `notFound()` thrown from a dashboard page is caught by
 * `(dashboard)/not-found.tsx` instead and keeps the app's chrome.
 */
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
      <Logo variant="tile" size={48} className="mb-8" />
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">This page is not here</h1>
      <p className="mt-3 max-w-sm text-sm text-muted-foreground">
        The link may be mistyped, or what it pointed to has moved or been removed.
      </p>
      <Link href="/" className={`mt-8 ${buttonVariants({ size: "sm" })}`}>
        Go to Home
      </Link>
    </main>
  );
}
