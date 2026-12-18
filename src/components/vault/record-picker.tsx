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
import { Check, ChevronsUpDown, Plus, X } from "@/components/icons";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";

export interface RecordOption {
  id: string;
  name: string;
  /** A second line under the name, such as "Archived". */
  hint?: string;
}

/**
 * One record picked from a searchable list: a vendor or a project for a
 * file's custom property. Looks and searches like the timezone picker.
 *
 * The list loads the first time it opens, not with the page: a file panel
 * with a Vendor field should not fetch every vendor to show one name. The
 * chosen record's name comes from the caller until then.
 *
 * With `onCreate`, a search that matches nothing offers to add it, so a new
 * supplier can be chosen without leaving the file.
 */
export function RecordPicker({
  id,
  value,
  valueName,
  onChange,
  url,
  toOptions,
  placeholder,
  searchPlaceholder,
  emptyText,
  onCreate,
  disabled,
  invalid,
}: {
  id?: string;
  /** The chosen record's id, or "" for none. */
  value: string;
  /** The chosen record's name as the caller knows it, before the list loads. */
  valueName?: string | null;
  onChange: (id: string, name: string | null) => void;
  /** Where the list comes from. */
  url: string;
  toOptions: (data: unknown) => RecordOption[];
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  onCreate?: (name: string) => Promise<RecordOption>;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  // Records added from this picker, before the list is read again.
  const [added, setAdded] = useState<RecordOption[]>([]);

  const { data, loading, error } = useFetch<unknown>(url, { enabled: opened });
  const options = [...(data ? toOptions(data) : []), ...added].filter(
    (option, index, all) => all.findIndex((o) => o.id === option.id) === index
  );
  const chosen = options.find((option) => option.id === value);
  const chosenName = chosen?.name ?? valueName ?? null;

  const term = search.trim();
  const exact = options.some((o) => o.name.toLowerCase() === term.toLowerCase());
  const canCreate = !!onCreate && term !== "" && !exact && !loading;

  const pick = (next: RecordOption | null) => {
    onChange(next?.id ?? "", next?.name ?? null);
    setOpen(false);
    setSearch("");
  };

  async function create() {
    if (!onCreate || !term) return;
    setCreating(true);
    setCreateError(null);
    try {
      const record = await onCreate(term);
      setAdded((prev) => [...prev, record]);
      pick(record);
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setOpened(true);
        else {
          setSearch("");
          setCreateError(null);
        }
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
            aria-invalid={invalid || undefined}
            disabled={disabled}
            className="w-full max-w-full justify-between"
          />
        }
      >
        <span className="min-w-0 flex-1 truncate text-left font-normal">
          {value === "" ? (
            <span className="text-muted-foreground">{placeholder}</span>
          ) : chosenName ? (
            chosenName
          ) : loading ? (
            <span className="text-muted-foreground">Loading…</span>
          ) : (
            <span className="text-muted-foreground">No longer exists</span>
          )}
        </span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--anchor-width) min-w-64 p-0">
        <Command loop>
          <CommandInput value={search} onValueChange={setSearch} placeholder={searchPlaceholder} />
          <CommandList>
            {loading && !data ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">Loading…</p>
            ) : error ? (
              <p className="px-3 py-2 text-sm text-destructive">{errorMessage(error)}</p>
            ) : (
              !canCreate && <CommandEmpty>{emptyText}</CommandEmpty>
            )}
            {value !== "" && term === "" && (
              <CommandGroup>
                <CommandItem value="__clear" onSelect={() => pick(null)}>
                  <X className="text-muted-foreground" />
                  <span className="text-muted-foreground">Clear</span>
                </CommandItem>
              </CommandGroup>
            )}
            {options.length > 0 && (
              <CommandGroup>
                {options.map((option) => (
                  <CommandItem
                    key={option.id}
                    value={option.id}
                    keywords={[option.name]}
                    onSelect={() => pick(option)}
                  >
                    <Check className={option.id === value ? "text-primary" : "invisible"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{option.name}</span>
                      {option.hint && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {option.hint}
                        </span>
                      )}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {canCreate && (
              <CommandGroup forceMount>
                <CommandItem
                  forceMount
                  value={`__create:${term}`}
                  disabled={creating}
                  onSelect={() => void create()}
                >
                  <Plus className="text-primary" />
                  <span className="min-w-0 flex-1 truncate">
                    {creating ? "Adding…" : <>Add &ldquo;{term}&rdquo;</>}
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
            {createError && <p className="px-3 py-2 text-xs text-destructive">{createError}</p>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
