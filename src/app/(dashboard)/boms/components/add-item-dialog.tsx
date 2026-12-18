"use client";
import { HelpButton } from "@/components/help/help-button";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Package, PartsIcon, Search, X } from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { PART_CATEGORIES } from "@/lib/part-categories";
import { cn } from "@/lib/utils";
import { PartPicker } from "./part-picker";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { parseOverrideCost, parseQuantity } from "./bom-items-table";
import type { BOM, BOMItem, PartSearchResult } from "../types";

type Mode = "part" | "new" | "subassembly";

interface AddItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedBomId: string;
  /** The part this BOM builds: never offered as one of its own lines. */
  bomPartId?: string | null;
  /** The next free item number, read when the dialog opens. */
  initialItemNumber: string;
  /** Every current BOM, for the sub-assembly picker. */
  boms: BOM[];
  /** Called with the new line once it is saved. */
  onAdded: (item: BOMItem) => void;
}

/**
 * The BOMs a sub-assembly link from `bomId` could not point at: the BOM
 * itself, every BOM above it (a link to an ancestor is a cycle), and pending
 * revisions (until released, their predecessor is the one in effect).
 * Derived from the list's `usedIn`, so the picker never offers a choice the
 * server would refuse. Exported for tests.
 */
export function unlinkableBoms(bomId: string, boms: BOM[]): Set<string> {
  const byId = new Map(boms.map((b) => [b.id, b]));
  const blocked = new Set<string>([bomId]);
  const stack = [bomId];
  while (stack.length > 0) {
    const current = byId.get(stack.pop()!);
    for (const parent of current?.usedIn ?? []) {
      if (!blocked.has(parent.id)) {
        blocked.add(parent.id);
        stack.push(parent.id);
      }
    }
  }
  for (const b of boms) if (b.pendingOf) blocked.add(b.id);
  return blocked;
}

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Add a line to a BOM. Three ways in, each producing a line the release
 * check accepts:
 *
 *   1. **From library**: a part that already exists. If the part has a BOM
 *      of its own, the server links the line to it as a sub-assembly.
 *   2. **New part**: creates the part in the library first, then the line.
 *      It used to make a free-text line labelled "New Part", which could not
 *      be sent for review and could not be linked afterwards.
 *   3. **Sub-assembly**: another BOM, searchable, without the choices that
 *      would close a loop.
 *
 * Cost and vendor are overrides, empty by default: left blank, the line
 * shows the part's, live. The item number is read when the dialog opens, so
 * it is the next free one for this BOM, not the one from when it first
 * mounted. One idempotency key per opening makes a double-click one line.
 */
/** "003" → "004", keeping the padding. Blank when it is not a number: the server numbers it. */
export function itemNumberAfter(itemNumber: string | null | undefined): string {
  const value = (itemNumber ?? "").trim();
  if (!/^\d+$/.test(value)) return "";
  return String(Number(value) + 1).padStart(value.length, "0");
}

export function AddItemDialog({
  open,
  onOpenChange,
  selectedBomId,
  bomPartId,
  initialItemNumber,
  boms,
  onAdded,
}: AddItemDialogProps) {
  const [mode, setMode] = useState<Mode>("part");
  const [itemNumber, setItemNumber] = useState(initialItemNumber);
  const [quantity, setQuantity] = useState("1");
  const [costOverride, setCostOverride] = useState("");
  const [vendorOverride, setVendorOverride] = useState("");
  const [part, setPart] = useState<PartSearchResult | null>(null);
  const [subBomId, setSubBomId] = useState<string | null>(null);
  const [subSearch, setSubSearch] = useState("");
  const [newPart, setNewPart] = useState({
    partNumber: "",
    name: "",
    description: "",
    category: "PURCHASED",
    unit: "EA",
    material: "",
    estimatedCost: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKey = useRef(newKey());
  // Lines added in this sitting; re-keys the picker so it clears and takes focus.
  const [linesAdded, setLinesAdded] = useState(0);
  /** A part made by "New part" whose line then failed: retry the line, not the part. */
  const createdPart = useRef<{ id: string; partNumber: string } | null>(null);

  // Fresh each time it opens: the next item number for this BOM as it is
  // now, a new idempotency key, and nothing left over from the last line.
  useEffect(() => {
    if (!open) return;
    setMode("part");
    setItemNumber(initialItemNumber);
    setQuantity("1");
    setCostOverride("");
    setVendorOverride("");
    setPart(null);
    setSubBomId(null);
    setSubSearch("");
    setNewPart({
      partNumber: "",
      name: "",
      description: "",
      category: "PURCHASED",
      unit: "EA",
      material: "",
      estimatedCost: "",
    });
    idempotencyKey.current = newKey();
    createdPart.current = null;
    // Only on opening: `initialItemNumber` changing while open (the list
    // refreshing behind the dialog) must not overwrite what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const blocked = useMemo(() => unlinkableBoms(selectedBomId, boms), [selectedBomId, boms]);
  const subOptions = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    return boms
      .filter((b) => !blocked.has(b.id))
      .filter((b) => !bomPartId || b.part?.id !== bomPartId)
      .filter(
        (b) =>
          !q ||
          b.name.toLowerCase().includes(q) ||
          (b.part?.partNumber ?? "").toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }, [boms, blocked, bomPartId, subSearch]);
  const subBom = boms.find((b) => b.id === subBomId) ?? null;
  const excludeParts = useMemo(() => (bomPartId ? new Set([bomPartId]) : undefined), [bomPartId]);

  const parsedQty = parseQuantity(quantity);
  const parsedCost = parseOverrideCost(costOverride);
  const ready =
    parsedQty !== null &&
    parsedCost.ok &&
    !submitting &&
    (mode === "part"
      ? !!part
      : mode === "subassembly"
        ? !!subBomId
        : newPart.name.trim().length > 0);

  async function createPart(): Promise<{ id: string; partNumber: string }> {
    if (createdPart.current) return createdPart.current;
    const estimate = parseOverrideCost(newPart.estimatedCost);
    const created = await fetchJson<{ id: string; partNumber: string }>("/api/parts", {
      method: "POST",
      body: {
        partNumber: newPart.partNumber.trim() || undefined,
        name: newPart.name.trim(),
        description: newPart.description.trim() || null,
        category: newPart.category,
        unit: newPart.unit.trim() || "EA",
        material: newPart.material.trim() || null,
        // An estimate, which is always writable: a part's real unit cost may
        // belong to the ERP (lib/cost-source.ts).
        estimatedCost: estimate.ok ? estimate.value : null,
      },
    });
    createdPart.current = created;
    return created;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || parsedQty === null || !parsedCost.ok) return;
    // "Add and add another" keeps the dialog open for the next line.
    const another =
      ((e.nativeEvent as SubmitEvent).submitter as HTMLElement | null)?.dataset.another === "true";
    setSubmitting(true);
    try {
      let partId: string | null = null;
      let linkedBomId: string | null = null;
      let name: string | undefined;
      if (mode === "part") partId = part!.id;
      if (mode === "subassembly") {
        linkedBomId = subBomId;
        name = subBom?.name;
      }
      if (mode === "new") partId = (await createPart()).id;

      const line = await fetchJson<BOMItem>(`/api/boms/${selectedBomId}/items`, {
        method: "POST",
        headers: { "idempotency-key": idempotencyKey.current },
        body: {
          partId,
          linkedBomId,
          name,
          itemNumber: itemNumber.trim() || undefined,
          quantity: parsedQty,
          unitCost: parsedCost.value,
          vendor: vendorOverride.trim() || null,
        },
      });

      const label =
        mode === "subassembly"
          ? `${subBom?.name ?? "Sub-assembly"} added`
          : line.linkedBomId
            ? `${part?.partNumber ?? "Part"} added as a sub-assembly`
            : mode === "new"
              ? `${createdPart.current?.partNumber ?? "Part"} created and added`
              : `${part?.partNumber ?? "Part"} added`;
      toast.success(label, { description: `Item ${line.itemNumber}` });
      onAdded(line);
      if (another) {
        // Ready for the next line: the item number after this one, the same
        // kind of line, a fresh key so the next add is not taken for a retry.
        setItemNumber(itemNumberAfter(line.itemNumber));
        setQuantity("1");
        setCostOverride("");
        setVendorOverride("");
        setPart(null);
        setSubBomId(null);
        setSubSearch("");
        setNewPart((prev) => ({ ...prev, partNumber: "", name: "", description: "" }));
        idempotencyKey.current = newKey();
        createdPart.current = null;
        setLinesAdded((n) => n + 1);
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      const message = errorMessage(err);
      // The part exists even if the line failed; say so, so nobody makes it twice.
      toast.error(
        mode === "new" && createdPart.current
          ? `${createdPart.current.partNumber} was created, but the line was not added: ${message}`
          : message
      );
    } finally {
      setSubmitting(false);
    }
  }

  const partCost = part ? (part.unitCost ?? part.estimatedCost ?? null) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>Add item</DialogTitle>
            <HelpButton
              article="parts-and-boms/build-a-bom"
              section="add-lines"
              label="How adding lines works"
            />
          </div>
          <DialogDescription>
            Pick a part from the library, create a new one, or nest another BOM.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto py-2 pr-1">
            <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
              <TabsList className="w-full">
                <TabsTrigger value="part" className="flex-1">
                  From library
                </TabsTrigger>
                <TabsTrigger value="new" className="flex-1">
                  New part
                </TabsTrigger>
                <TabsTrigger value="subassembly" className="flex-1">
                  Sub-assembly
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {mode === "part" &&
              (part ? (
                <SelectedCard
                  icon={<PartsIcon className="h-4 w-4 text-muted-foreground" />}
                  thumbnailUrl={part.thumbnailUrl}
                  title={part.partNumber}
                  subtitle={part.name}
                  aside={
                    partCost !== null
                      ? `$${partCost.toFixed(2)}${part.unitCost === null ? " est." : ""}`
                      : "No cost"
                  }
                  onClear={() => setPart(null)}
                />
              ) : (
                <PartPicker
                  key={linesAdded}
                  autoFocus
                  excludeIds={excludeParts}
                  onSelect={setPart}
                />
              ))}

            {mode === "new" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Part number" htmlFor="np-number">
                  <Input
                    id="np-number"
                    value={newPart.partNumber}
                    onChange={(e) => setNewPart({ ...newPart, partNumber: e.target.value })}
                    placeholder="Next number"
                    className="h-8 font-mono text-sm"
                  />
                </Field>
                <Field label="Category" htmlFor="np-category">
                  <Select
                    value={newPart.category}
                    onValueChange={(v) => setNewPart({ ...newPart, category: v ?? "PURCHASED" })}
                  >
                    <SelectTrigger id="np-category" className="h-8 text-sm">
                      <SelectValue>
                        {(v) => PART_CATEGORIES.find((c) => c.value === v)?.label ?? ""}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {PART_CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Name" htmlFor="np-name" className="col-span-2">
                  <Input
                    id="np-name"
                    value={newPart.name}
                    onChange={(e) => setNewPart({ ...newPart, name: e.target.value })}
                    placeholder="e.g. M6 × 20 socket head cap screw"
                    className="h-8 text-sm"
                    autoFocus
                  />
                </Field>
                <Field label="Description" htmlFor="np-description" className="col-span-2">
                  <Input
                    id="np-description"
                    value={newPart.description}
                    onChange={(e) => setNewPart({ ...newPart, description: e.target.value })}
                    className="h-8 text-sm"
                  />
                </Field>
                <Field label="Material" htmlFor="np-material">
                  <Input
                    id="np-material"
                    value={newPart.material}
                    onChange={(e) => setNewPart({ ...newPart, material: e.target.value })}
                    className="h-8 text-sm"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Unit" htmlFor="np-unit">
                    <Input
                      id="np-unit"
                      value={newPart.unit}
                      onChange={(e) => setNewPart({ ...newPart, unit: e.target.value })}
                      className="h-8 text-sm"
                    />
                  </Field>
                  <Field label="Est. cost" htmlFor="np-estimate">
                    <Input
                      id="np-estimate"
                      inputMode="decimal"
                      value={newPart.estimatedCost}
                      onChange={(e) => setNewPart({ ...newPart, estimatedCost: e.target.value })}
                      placeholder="0.00"
                      className="h-8 text-sm"
                    />
                  </Field>
                </div>
                <p className="col-span-2 text-xs text-muted-foreground">
                  The part is created in the library as work in progress, then added here.
                </p>
              </div>
            )}

            {mode === "subassembly" &&
              (subBom ? (
                <SelectedCard
                  icon={<Package className="h-4 w-4 text-muted-foreground" />}
                  thumbnailUrl={subBom.thumbnailUrl ?? null}
                  title={subBom.name}
                  subtitle={subBom.part?.partNumber ?? "No part linked"}
                  aside={
                    <span className="inline-flex items-center gap-1.5">
                      Rev {subBom.revision}
                      <StatusBadge
                        status={subBom.status}
                        kind="bom"
                        className="text-4xs px-1 py-0"
                      />
                    </span>
                  }
                  onClear={() => setSubBomId(null)}
                />
              ) : (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="search"
                      value={subSearch}
                      onChange={(e) => setSubSearch(e.target.value)}
                      placeholder="Search BOMs by name or part number"
                      aria-label="Search BOMs"
                      className="h-8 pl-8 text-sm"
                      autoFocus
                    />
                  </div>
                  <div className="max-h-56 overflow-y-auto rounded-lg bg-fill p-1">
                    {subOptions.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        {subSearch.trim()
                          ? "No BOM matches."
                          : "No other BOM can go in this one without making a loop."}
                      </p>
                    ) : (
                      subOptions.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setSubBomId(b.id)}
                          className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors duration-160 ease-ios hover:bg-background"
                        >
                          <Package className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate">{b.name}</span>
                            {b.part && (
                              <span className="block truncate font-mono text-3xs text-muted-foreground">
                                {b.part.partNumber}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-3xs text-muted-foreground">
                            Rev {b.revision}
                          </span>
                          <StatusBadge
                            status={b.status}
                            kind="bom"
                            className="shrink-0 text-4xs px-1 py-0"
                          />
                        </button>
                      ))
                    )}
                  </div>
                  {blocked.size > 1 && (
                    <p className="px-1 text-3xs text-muted-foreground">
                      BOMs that contain this one aren&rsquo;t listed: nesting them would make a
                      loop.
                    </p>
                  )}
                </div>
              ))}

            {/* What belongs to the line, whichever way it came in. */}
            <div className="grid grid-cols-4 gap-3 rounded-lg bg-fill p-3">
              <Field label="Item #" htmlFor="line-number">
                <Input
                  id="line-number"
                  value={itemNumber}
                  onChange={(e) => setItemNumber(e.target.value)}
                  className="h-8 bg-background font-mono text-sm"
                />
              </Field>
              <Field label="Qty" htmlFor="line-qty">
                <Input
                  id="line-qty"
                  inputMode="decimal"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  aria-invalid={parsedQty === null}
                  className="h-8 bg-background text-sm"
                />
              </Field>
              <Field label="Cost override" htmlFor="line-cost">
                <Input
                  id="line-cost"
                  inputMode="decimal"
                  value={costOverride}
                  onChange={(e) => setCostOverride(e.target.value)}
                  aria-invalid={!parsedCost.ok}
                  placeholder={
                    mode === "part" && partCost !== null ? partCost.toFixed(2) : "Part's cost"
                  }
                  className="h-8 bg-background text-sm"
                />
              </Field>
              <Field label="Vendor override" htmlFor="line-vendor">
                <Input
                  id="line-vendor"
                  value={vendorOverride}
                  onChange={(e) => setVendorOverride(e.target.value)}
                  placeholder="Part's vendor"
                  className="h-8 bg-background text-sm"
                />
              </Field>
              {parsedQty === null && (
                <p className="col-span-4 text-xs text-destructive">
                  Quantity must be zero or more.
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="pt-3">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            {/* For building a BOM by hand: the dialog stays open, on the next
                item number, so a ten-line BOM is not ten trips through it. */}
            <Button type="submit" variant="outline" disabled={!ready} data-another="true">
              Add and add another
            </Button>
            <Button type="submit" disabled={!ready}>
              {submitting ? "Adding…" : mode === "new" ? "Create and add" : "Add item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  htmlFor,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1", className)}>
      <Label htmlFor={htmlFor} className="text-xs text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

/** The picked part or BOM, as a card with a way to pick again. */
function SelectedCard({
  icon,
  thumbnailUrl,
  title,
  subtitle,
  aside,
  onClear,
}: {
  icon: React.ReactNode;
  thumbnailUrl: string | null;
  title: string;
  subtitle: string;
  aside: React.ReactNode;
  onClear: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-primary-tint px-3 py-2.5">
      {thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbnailUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-background">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <MiddleTruncate text={title} className="font-mono text-sm" />
        <span title={subtitle} className="block truncate text-xs text-muted-foreground">
          {subtitle}
        </span>
      </span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{aside}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={onClear}
        aria-label="Choose another"
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
