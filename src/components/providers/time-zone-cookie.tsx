"use client";

import { useEffect } from "react";
import { TIMEZONE_COOKIE, isTimeZone } from "@/lib/timezone";

/** A year: the zone only changes when the person moves or travels. */
const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/** The cookie's current value, or null. */
export function readTimeZoneCookie(cookie: string): string | null {
  const entry = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${TIMEZONE_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(TIMEZONE_COOKIE.length + 1)) : null;
}

/** This browser's zone, or null when it reports one `Intl` does not know. */
export function browserTimeZone(): string | null {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isTimeZone(zone) ? zone : null;
}

/** Store this browser's zone for the server. Not `HttpOnly`: the browser is its source. */
export function writeTimeZoneCookie(zone: string): void {
  if (readTimeZoneCookie(document.cookie) === zone) return;
  document.cookie = `${TIMEZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=${MAX_AGE_SECONDS}; samesite=lax`;
}

/**
 * Tells the server this browser's timezone (docs/plans/timezones.md).
 *
 * It writes the `pace-tz` cookie when the browser's zone differs from it, and
 * does nothing else: it never refreshes a page (the dashboard's
 * `TimeZoneProvider` decides that). It sits in the root layout so it runs on
 * the sign-in page, and the cookie is there before the first dashboard
 * request.
 */
export function TimeZoneCookie() {
  useEffect(() => {
    const zone = browserTimeZone();
    if (zone) writeTimeZoneCookie(zone);
  }, []);
  return null;
}
