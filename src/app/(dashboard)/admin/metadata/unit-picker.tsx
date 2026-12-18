"use client";

import { useState } from "react";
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
import { Check, ChevronsUpDown, X } from "@/components/icons";
import { MAX_UNIT_LENGTH, UNIT_GROUPS } from "@/lib/metadata-fields";

/**
 * A Number field's unit, from a list by what it measures ("Mass: g, kg, oz,
 * lb"), or typed when the list lacks it. Searching "mass" finds the group.
 */
export function UnitPicker({
  id,
  value,
  onChange,
}: {
  id?: string;
  value: string;
  onChange: (unit: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const term = search.trim();
  const listed = UNIT_GROUPS.some((g) =>
    g.units.some((u) => u.toLowerCase() === term.toLowerCase())
  );
  const custom = term !== "" && !listed && term.length <= MAX_UNIT_LENGTH ? term : null;

  const pick = (unit: string) => {
    onChange(unit);
    setOpen(false);
    setSearch("");
  };

  return (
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
            className="w-full justify-between"
          />
        }
      >
        <span className="min-w-0 flex-1 truncate text-left font-normal">
          {value || <span className="text-muted-foreground">No unit</span>}
        </span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--anchor-width) min-w-64 p-0">
        <Command loop>
          <CommandInput
            value={search}
            onValueChange={setSearch}
            placeholder="Search or type a unit…"
            maxLength={MAX_UNIT_LENGTH}
          />
          <CommandList>
            {!custom && <CommandEmpty>No unit matches.</CommandEmpty>}
            {custom && (
              <CommandGroup forceMount>
                <CommandItem forceMount value={`__custom:${custom}`} onSelect={() => pick(custom)}>
                  <Check className="invisible" />
                  Use &ldquo;{custom}&rdquo;
                </CommandItem>
              </CommandGroup>
            )}
            {value && term === "" && (
              <CommandGroup>
                <CommandItem value="__none" onSelect={() => pick("")}>
                  <X className="text-muted-foreground" />
                  <span className="text-muted-foreground">No unit</span>
                </CommandItem>
              </CommandGroup>
            )}
            {UNIT_GROUPS.map((group) => (
              <CommandGroup key={group.label} heading={group.label}>
                {group.units.map((unit) => (
                  <CommandItem
                    key={unit}
                    value={unit}
                    keywords={[group.label]}
                    onSelect={() => pick(unit)}
                  >
                    <Check className={unit === value ? "text-primary" : "invisible"} />
                    {unit}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
