"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const NONE = "none";

export interface VendorOption {
  id: string;
  name: string;
}

/**
 * Which supplier a share link is for, from the Vendors list, or none.
 *
 * Optional on purpose: a link to a contract manufacturer, a customer or a
 * colleague elsewhere has no vendor record, and the label still says who it
 * is for. Naming one lets the Shared page say which supplier holds an old
 * revision, and lets a vendor's record list what it has been sent.
 */
export function VendorPicker({
  id,
  value,
  onChange,
  vendors,
}: {
  id?: string;
  value: string | null;
  onChange: (vendorId: string | null) => void;
  /** The workspace's vendors, or null while they are on their way. */
  vendors: readonly VendorOption[] | null;
}) {
  const list = vendors ?? [];
  const nameOf = (vendorId: string) => list.find((v) => v.id === vendorId)?.name ?? "Supplier";

  return (
    <Select
      value={value ?? NONE}
      onValueChange={(next) => onChange(!next || next === NONE ? null : String(next))}
    >
      <SelectTrigger id={id} aria-label="Supplier" className="w-full min-w-0">
        <SelectValue>
          {(selected) =>
            selected === NONE ? (
              <span className="text-muted-foreground">No supplier</span>
            ) : (
              <span className="truncate">{nameOf(String(selected))}</span>
            )
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start" className="max-w-80">
        <SelectItem value={NONE}>No supplier</SelectItem>
        {list.map((vendor) => (
          <SelectItem key={vendor.id} value={vendor.id}>
            <span className="whitespace-normal">{vendor.name}</span>
          </SelectItem>
        ))}
        {vendors === null && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">Loading suppliers…</p>
        )}
        {vendors?.length === 0 && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            There are no vendors yet. Add them under Vendors.
          </p>
        )}
      </SelectContent>
    </Select>
  );
}
