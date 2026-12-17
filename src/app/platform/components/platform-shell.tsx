import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { buttonVariants } from "@/components/ui/button";
import { ArrowLeft } from "@/components/icons";
import { PlatformNav } from "./platform-nav";

/** The portal's chrome: title, its pages, and the way back to the app. */
export function PlatformShell({
  email,
  appHref,
  children,
}: {
  email: string;
  appHref: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-frame">
      {/* One row from sm up. On a phone the pages drop to a second row of
          their own that scrolls sideways, so the title and the way back to
          the app never get squeezed. */}
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 px-4 pt-2 sm:h-12 sm:flex-nowrap sm:px-6 sm:pt-0">
        <div className="flex h-10 min-w-0 items-center gap-2 sm:h-auto">
          <Logo size={22} />
          <span className="truncate text-sm font-semibold tracking-tight">Platform admin</span>
        </div>
        <div className="order-last -mx-4 w-screen sm:order-none sm:mx-0 sm:w-auto sm:min-w-0">
          <PlatformNav />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          <span className="hidden truncate text-xs text-muted-foreground lg:inline">{email}</span>
          <Link href={appHref} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to app
          </Link>
        </div>
      </header>
      <main className="flex-1 bg-panel p-4 sm:mx-2.5 sm:mb-2.5 sm:rounded-card sm:p-6 lg:p-7">
        {children}
      </main>
    </div>
  );
}
