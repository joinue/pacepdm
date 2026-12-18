"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Check, ChevronsUpDown } from "@/components/icons";
import { useHasMounted } from "@/hooks/use-has-mounted";
import { isTimeZone } from "@/lib/timezone";
import { browserTimeZone } from "@/components/providers/time-zone-cookie";
import { zoneFilter, zoneOption, zoneOptions, type ZoneOption } from "./zone-options";

/**
 * A timezone picked from a searchable list, with each zone's offset and the
 * time there now, so "Arizona" is found by its clock (docs/plans/timezones.md).
 * Search matches the city, the region, the offset ("GMT-7") and the zone's
 * names ("Pacific", "MST").
 *
 * The list is `Intl.supportedValuesOf("timeZone")` plus this browser's own
 * zone, which that list can leave out (Asia/Kolkata, Europe/Kyiv). A typed
 * zone the list lacks (UTC) can still be chosen: a value is checked with
 * `isTimeZone`, never against the list. Read after mount, since the server's
 * list and the browser's need not match.
 */
export function TimeZoneInput({
  id,
  value,
  onChange,
  placeholder = "Choose a timezone",
  className = "w-80",
  automatic,
  invalid: invalidProp = false,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /**
   * Offer "Automatic" (an empty value) first in the list, with this line
   * under it, for a field where no zone means "follow the browser".
   */
  automatic?: string;
  /** Mark the field invalid for a reason the caller knows (none chosen yet). */
  invalid?: boolean;
}) {
  const mounted = useHasMounted();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const own = mounted ? browserTimeZone() : null;

  // Rebuilt on each open so the clocks beside each zone are current.
  const options = useMemo(() => {
    if (!mounted || !open || typeof Intl.supportedValuesOf !== "function") return [];
    const list = Intl.supportedValuesOf("timeZone");
    return zoneOptions(
      list.filter((zone) => zone !== own),
      new Date()
    );
  }, [mounted, open, own]);
  const ownOption = useMemo(
    () => (mounted && open && own ? zoneOption(own, new Date()) : null),
    [mounted, open, own]
  );

  const timeIn = (zone: string) =>
    new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
    }).format(new Date());

  const typed = value.trim();
  const valid = typed !== "" && isTimeZone(typed);
  const invalid = typed !== "" && !valid;
  const chosen = mounted && valid ? zoneOption(typed, new Date()) : null;

  const term = search.trim();
  const custom =
    term !== "" &&
    isTimeZone(term) &&
    term !== own &&
    !options.some((option) => option.id.toLowerCase() === term.toLowerCase())
      ? term
      : null;

  const pick = (zone: string) => {
    onChange(zone);
    setOpen(false);
    setSearch("");
  };

  const row = (option: ZoneOption) => (
    <CommandItem key={option.id} value={option.id} keywords={option.keywords} onSelect={pick}>
      <Check className={option.id === typed ? "text-primary" : "invisible"} />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{option.city}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {option.region || option.longName || option.id}
        </span>
      </span>
      <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        <span className="block text-foreground">{timeIn(option.id)}</span>
        <span className="block">{option.offset}</span>
      </span>
    </CommandItem>
  );

  return (
    <div className="min-w-0 space-y-1">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSearch("");
        }}
      >
        <PopoverTrigger
          render={
            <Button
              id={id}
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={open}
              aria-invalid={invalid || invalidProp || undefined}
              className={`${className} max-w-full justify-between`}
            />
          }
        >
          <span className="min-w-0 flex-1 truncate text-left font-normal">
            {chosen ? (
              <>
                {chosen.city}
                <span className="text-muted-foreground">
                  {" "}
                  · {chosen.offset} · {timeIn(chosen.id)}
                </span>
              </>
            ) : typed !== "" ? (
              typed
            ) : (
              <span className="text-muted-foreground">{placeholder}</span>
            )}
          </span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-96 p-0">
          <Command loop filter={zoneFilter}>
            <CommandInput
              value={search}
              onValueChange={setSearch}
              placeholder="Search city, region or offset…"
            />
            <CommandList>
              <CommandEmpty>No timezone matches.</CommandEmpty>
              {automatic !== undefined && (
                <CommandGroup>
                  <CommandItem
                    value="automatic"
                    keywords={["browser", "default", "device"]}
                    onSelect={() => pick("")}
                  >
                    <Check className={typed === "" ? "text-primary" : "invisible"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">Automatic</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {automatic}
                      </span>
                    </span>
                    {own && (
                      <span className="shrink-0 text-xs text-foreground tabular-nums">
                        {timeIn(own)}
                      </span>
                    )}
                  </CommandItem>
                </CommandGroup>
              )}
              {custom && (
                <CommandGroup>
                  <CommandItem
                    value={`custom:${custom}`}
                    keywords={[custom]}
                    onSelect={() => pick(custom)}
                  >
                    <Check className="invisible" />
                    <span className="flex-1">Use {custom}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {timeIn(custom)}
                    </span>
                  </CommandItem>
                </CommandGroup>
              )}
              {ownOption && <CommandGroup heading="This device">{row(ownOption)}</CommandGroup>}
              <CommandGroup heading="All timezones">{options.map(row)}</CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {invalid && (
        <p className="text-xs text-destructive">
          &quot;{typed}&quot; is not a timezone. Choose one from the list.
        </p>
      )}
    </div>
  );
}
