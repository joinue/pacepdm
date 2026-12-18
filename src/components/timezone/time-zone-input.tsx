"use client";

import { useMemo } from "react";
import { Input } from "@/components/ui/input";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { isTimeZone } from "@/lib/timezone";
import { browserTimeZone } from "@/components/providers/time-zone-cookie";

/**
 * A timezone, typed or picked from suggestions, with the time there now
 * beside each so "Arizona" is found by its clock (docs/plans/timezones.md).
 *
 * The suggestions are `Intl.supportedValuesOf("timeZone")` plus this
 * browser's own zone, which that list can leave out (Asia/Kolkata,
 * Europe/Kyiv). Suggestions only: a value is checked with `isTimeZone`, never
 * against the list. Read after mount, since the server's list and the
 * browser's need not match.
 */
export function TimeZoneInput({
  id,
  value,
  onChange,
  placeholder,
  className = "w-64",
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const mounted = useHasMounted();
  const zones = useMemo(() => {
    if (!mounted || typeof Intl.supportedValuesOf !== "function") return [];
    const list = Intl.supportedValuesOf("timeZone");
    const own = browserTimeZone();
    return own && !list.includes(own) ? [own, ...list] : list;
  }, [mounted]);
  const timeIn = (zone: string) =>
    new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
    }).format(new Date());
  const typed = value.trim();
  const invalid = typed !== "" && !isTimeZone(typed);

  return (
    <div className="space-y-1">
      <Input
        id={id}
        list={`${id}-zones`}
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        aria-invalid={invalid || undefined}
      />
      <datalist id={`${id}-zones`}>
        {zones.map((zone) => (
          <option key={zone} value={zone} label={timeIn(zone)} />
        ))}
      </datalist>
      {mounted && typed !== "" && (
        <p className={invalid ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {invalid
            ? `"${typed}" is not a timezone. Use a name like America/Phoenix.`
            : `It is ${timeIn(typed)} there now.`}
        </p>
      )}
    </div>
  );
}
