"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { MetadataFieldDef } from "@/lib/metadata-fields";

/** Where the choice is kept: this browser, for every workspace (field ids never repeat). */
export const PROPERTY_COLUMNS_KEY = "pace.vault.propertyColumns";

/**
 * At most this many: each takes a column from Name, which wraps rather than
 * being cut, so past four the names turn into tall narrow stacks.
 */
export const MAX_PROPERTY_COLUMNS = 4;

function readStored(): string[] {
  try {
    const raw = window.localStorage.getItem(PROPERTY_COLUMNS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Keep the choice for next time. False when the browser refuses storage. */
function remember(ids: string[]): boolean {
  try {
    window.localStorage.setItem(PROPERTY_COLUMNS_KEY, JSON.stringify(ids));
    return true;
  } catch {
    return false;
  }
}

/**
 * Which custom properties the vault's file list shows as columns, in the
 * workspace's field order. A person's own choice, kept in this browser: what
 * one engineer scans by (Material) is not what purchasing does (Vendor).
 *
 * Read after mount, so the server's render and the first client render agree.
 * A field deleted since it was chosen simply drops out.
 */
export function usePropertyColumns(fields: readonly MetadataFieldDef[]) {
  const [chosen, setChosen] = useState<string[]>([]);

  useEffect(() => {
    // localStorage only exists in the browser; this is the first chance to read it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChosen(readStored());
  }, []);

  const columns = useMemo(
    () => fields.filter((f) => chosen.includes(f.id)).slice(0, MAX_PROPERTY_COLUMNS),
    [fields, chosen]
  );

  const toggle = useCallback(
    (fieldId: string) => {
      setChosen((stored) => {
        // Ids of fields since deleted, or another workspace's, give up their place.
        const known = new Set(fields.map((f) => f.id));
        const prev = stored.filter((id) => known.has(id));
        const next = prev.includes(fieldId)
          ? prev.filter((id) => id !== fieldId)
          : prev.length >= MAX_PROPERTY_COLUMNS
            ? prev
            : [...prev, fieldId];
        // Not kept (a private window) still changes the columns for this visit.
        remember(next);
        return next;
      });
    },
    [fields]
  );

  return { columns, toggle, isFull: columns.length >= MAX_PROPERTY_COLUMNS };
}

/** A property's value as a column or list line shows it: words for yes/no, the unit on a number. */
export function formatPropertyValue(field: MetadataFieldDef, value: string | undefined): string {
  if (!value) return "";
  if (field.fieldType === "BOOLEAN")
    return value === "true" ? "Yes" : value === "false" ? "No" : value;
  if (field.fieldType === "NUMBER" && field.unit) return `${value} ${field.unit}`;
  return value;
}
