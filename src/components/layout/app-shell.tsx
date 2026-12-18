"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sidebar } from "./sidebar";
import { Header } from "./header";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { usePageMotion } from "@/hooks/use-page-motion";
import { cn } from "@/lib/utils";

const SIDEBAR_STORAGE_KEY = "pace-pdm:sidebar-open";

/**
 * Read the persisted sidebar-open flag from localStorage. Returns the
 * server-safe default of `true` if localStorage is unavailable (SSR or
 * private mode). Used as the lazy initializer for `desktopOpen` so the
 * value lands on the first client render — no setState-in-effect needed.
 */
function readPersistedSidebarOpen(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  // Lazy initializer reads localStorage on the client's first render. The
  // SSR snapshot uses the default `true` (via the typeof guard), and we
  // suppress the visible mismatch with the `useHasMounted` flag below.
  const [desktopOpen, setDesktopOpen] = useState(readPersistedSidebarOpen);
  const mounted = useHasMounted();
  // The sidebar docks from 1024px; below that it is a drawer over the panel.
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const panelRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  usePageMotion(panelRef, pageRef);

  // Growing the window past the breakpoint drops the drawer version.
  useEffect(() => {
    if (isDesktop) queueMicrotask(() => setMobileOpen(false));
  }, [isDesktop]);

  // Persist on change
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(desktopOpen));
    } catch {
      // ignore
    }
  }, [desktopOpen]);

  // Cmd+\ / Ctrl+\ to toggle the sidebar — Linear-style.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        if (isDesktop) {
          setDesktopOpen((o) => !o);
        } else {
          setMobileOpen((o) => !o);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDesktop]);

  const handleMenuClick = useCallback(() => {
    if (isDesktop) {
      setDesktopOpen((o) => !o);
    } else {
      setMobileOpen(true);
    }
  }, [isDesktop]);

  // The frame: sidebar and top bar are one continuous grey surface, and the
  // work sits in a single rounded panel inset into it, like macOS Mail. From
  // 640px the panel is the scroll container, so its rounded corners clip what
  // scrolls.
  //
  // Below 640px the page itself scrolls, as a native app's screen does, and
  // the panel runs edge to edge. An inner scroller there kept Safari's bars
  // from ever shrinking away, made a tap on the status bar do nothing, and
  // bounced the frame instead of the content. The top bar sticks, frosted,
  // and the panel's content scrolls under it.
  //
  // The page draws under the notch, the status bar and the home indicator
  // (viewportFit: "cover" in the root layout), so the frame pads itself clear
  // of them: on a phone the sticky bar takes the top inset, and the content
  // the bottom one, so it scrolls under the home indicator.
  //
  // --page-sticky-top is where something sticky in a page can stop: under the
  // top bar on a phone, the top of the panel from 640px. The flat table's
  // header uses it.
  return (
    <div className="flex min-h-dvh bg-frame pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] [--page-sticky-top:calc(3rem+env(safe-area-inset-top))] sm:h-dvh sm:pt-[env(safe-area-inset-top)] sm:pb-[env(safe-area-inset-bottom)] sm:[--page-sticky-top:0px]">
      {/* Docked sidebar, from 1024px. Always mounted so its width can animate.
          Collapsed = icon rail (w-12), expanded = full nav (w-52).
          During SSR / pre-hydration we render the default (open) regardless
          of any persisted state, so the server output matches the client's
          first render. After mount, the lazy-initialized desktopOpen value
          (which already reflects localStorage) takes effect. */}
      <div
        className={cn(
          "hidden lg:block shrink-0 transition-[width] duration-420 ease-ios",
          mounted && !desktopOpen ? "lg:w-12" : "lg:w-52"
        )}
      >
        <Sidebar onNavigate={() => {}} collapsed={mounted && !desktopOpen} />
      </div>

      {/* Below 1024px: a frosted drawer over a dim scrim. The scrim, Esc and
          following a link all close it. */}
      <Sheet side="left" closeOnBack={false} open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          showCloseButton={false}
          className="gap-0 bg-frame/94 p-0 data-[side=left]:w-56 dark:bg-sheet"
        >
          <Sidebar onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex flex-col flex-1 min-w-0">
        <div className="sticky top-0 z-30 bg-frame/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 sm:static sm:z-auto sm:bg-transparent sm:pt-0 sm:backdrop-blur-none sm:backdrop-saturate-100">
          <Header onMenuClick={handleMenuClick} desktopSidebarOpen={desktopOpen} />
        </div>
        <main
          ref={panelRef}
          className="relative flex-1 bg-panel sm:mx-2.5 sm:mb-2.5 sm:min-h-0 sm:overflow-y-auto sm:rounded-card lg:ml-0"
        >
          <div
            ref={pageRef}
            className="min-h-full p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-6 lg:p-7"
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
