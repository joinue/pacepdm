"use client";

import { useEffect } from "react";
import { HOME_SHAPE_COOKIE } from "./home-shape";

const YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Records the shape Home just drew, for its placeholder next time. Renders nothing. */
export function HomeShapeCookie({ value }: { value: string }) {
  useEffect(() => {
    const current = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${HOME_SHAPE_COOKIE}=`))
      ?.slice(HOME_SHAPE_COOKIE.length + 1);
    if (current === value) return;
    document.cookie = `${HOME_SHAPE_COOKIE}=${value}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
  }, [value]);
  return null;
}
