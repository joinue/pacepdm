"use client";

import { createContext, useContext, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { TimeZoneSource } from "@/lib/timezone";
import { browserTimeZone, readTimeZoneCookie, writeTimeZoneCookie } from "./time-zone-cookie";

/** The reader's clock, as the server resolved it for this request. */
export interface Clock {
  timeZone: string;
  source: TimeZoneSource;
  /** The `Accept-Language` locale the server formatted with, so the browser matches it. */
  locale: string;
}

const ClockContext = createContext<Clock | null>(null);

/** The reader's clock, or null outside the dashboard (the share viewer, the platform pages). */
export function useClock(): Clock | null {
  return useContext(ClockContext);
}

/** Session key that remembers a refresh was already spent on this zone. */
const REFRESHED_KEY = "pace-tz-refreshed";

/**
 * Hands the server's answer to every date on the page, so a date renders with
 * the page instead of after it (docs/plans/timezones.md, Stage 2).
 *
 * One refresh, never a loop. The server rendered with a zone that may not be
 * this browser's: on a browser's first visit there was no cookie yet. When the
 * person has not chosen a zone, the cookie now holds this browser's, and the
 * server used another, the page is refreshed once so it renders with the right
 * one. A person who chose a zone is never refreshed, however far they travel,
 * and a refresh is spent at most once per zone per tab session, so a browser
 * that refuses cookies cannot loop.
 */
export function TimeZoneProvider({ clock, children }: { clock: Clock; children: React.ReactNode }) {
  const router = useRouter();

  useEffect(() => {
    if (clock.source === "preference") return;
    const zone = browserTimeZone();
    if (!zone || zone === clock.timeZone) return;
    writeTimeZoneCookie(zone);
    if (readTimeZoneCookie(document.cookie) !== zone) return;
    if (sessionStorage.getItem(REFRESHED_KEY) === zone) return;
    sessionStorage.setItem(REFRESHED_KEY, zone);
    router.refresh();
  }, [clock.source, clock.timeZone, router]);

  return <ClockContext.Provider value={clock}>{children}</ClockContext.Provider>;
}
