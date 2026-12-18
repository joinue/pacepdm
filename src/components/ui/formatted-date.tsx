"use client";

import { useHasMounted } from "@/hooks/use-has-mounted";
import { useClock } from "@/components/providers/time-zone-provider";
import { formatInstant, type InstantVariant } from "@/lib/timezone";

interface FormattedDateProps {
  date: string | Date;
  /** "date" = 12/17/2026, "datetime" = 12/17/2026, 9:37:05 AM */
  variant?: Extract<InstantVariant, "date" | "datetime">;
  className?: string;
}

/**
 * A moment on the reader's clock. Never a calendar date (a target date, an
 * effectivity date): that would show the day before anywhere west of UTC.
 *
 * Inside the dashboard the server knows the reader's zone and locale
 * (`TimeZoneProvider`), so the date renders with the page. Node and the
 * browser carry their own formatting data and can differ by a character for
 * the same zone and locale, hence `suppressHydrationWarning`.
 *
 * Outside it (the share viewer, the platform pages) nothing on the server
 * knows the reader, so it renders empty and fills in with the browser's zone
 * once mounted, as it always has.
 */
export function FormattedDate({ date, variant = "datetime", className }: FormattedDateProps) {
  const clock = useClock();
  const mounted = useHasMounted();

  if (clock) {
    return (
      <span className={className} suppressHydrationWarning>
        {formatInstant(date, clock.timeZone, clock.locale, variant)}
      </span>
    );
  }
  if (!mounted) return <span className={className} />;
  const machineZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return <span className={className}>{formatInstant(date, machineZone, undefined, variant)}</span>;
}
