"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowUpCircle,
  Check,
  FileText,
  Link2,
  Package,
  PartsIcon,
  Pencil,
  Trash2,
  X,
} from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { COST_BASIS_DESCRIPTIONS, COST_BASIS_LABELS } from "@/lib/bom-cost-basis";
import { EntityThumbnail, type ThumbnailKind } from "@/components/ui/entity-thumbnail";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { DisclosureChevron } from "@/components/ui/collapsible";
import { buildTree } from "../utils";
import { PartPicker } from "./part-picker";
import type { BOMItem } from "../types";

interface BomItemsTableProps {
  items: BOMItem[];
  bomId: string;
  /** The part this BOM builds, which can never be one of its own lines. */
  bomPartId?: string | null;
  /** When false, edit/delete controls are hidden (e.g., after the BOM is RELEASED). */
  isEditable: boolean;
  /** Called after a successful write so the parent can re-read the lines. */
  onItemsChanged: () => void;
  /**
   * Patch the lines on screen before the server answers. Optional: without it
   * the table waits for the re-read. Rollbacks are row-scoped, never a
   * whole-list snapshot, because a refresh may have landed in between.
   */
  onPatchItems?: (update: (items: BOMItem[]) => BOMItem[]) => void;
}

const money = (v: number) => `$${v.toFixed(2)}`;

/**
 * What a line shows. Identity comes from the live part when the line has one
 * (a renamed or re-lettered part shows on every BOM at once), and from the
 * line's own copy otherwise. Cost and vendor come resolved from the server
 * (lib/bom-line-cost.ts), the same figures the rollup and the BOM total use.
 */
export function displayOf(item: BOMItem) {
  return {
    partNumber: item.part?.partNumber ?? item.partNumber ?? item.file?.partNumber ?? null,
    name: item.part?.name ?? item.name,
    material: item.part?.material ?? item.material,
    unit: item.part?.unit ?? item.unit,
    unitCost: item.effectiveUnitCost,
    costBasis: item.costBasis,
    vendor: item.effectiveVendor,
    vendorIsOverride: item.vendorIsOverride,
    // Sub-assembly first, matching ItemSourceCell's precedence: a line that
    // carries both a linkedBomId and a partId *is* the sub-assembly, and its
    // own picture is the more useful of the two.
    thumbnailUrl: item.linkedBom?.thumbnailUrl ?? item.part?.thumbnailUrl ?? null,
    thumbnailKind: (item.linkedBom ? "bom" : "part") as ThumbnailKind,
  };
}

/** Parse a quantity field. Zero is a real quantity; blank and junk are not. */
export function parseQuantity(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Parse an override field. Blank clears the override; junk is refused. */
export function parseOverrideCost(raw: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: true, value: null };
  const n = Number(trimmed.replace(/^\$/, ""));
  return Number.isFinite(n) && n >= 0 ? { ok: true, value: n } : { ok: false };
}

/**
 * The items of one BOM as an indented, collapsible table.
 *
 * Editing a line edits what belongs to the line. On a line linked to a part,
 * that is its item number, quantity, and the two overrides (cost, vendor);
 * name, part number, unit and material belong to the part and are changed
 * there, which is why they show read-only here rather than accepting an edit
 * the table would then hide behind the live part. A free-text line edits
 * everything, and offers "Link to part", which is how it becomes releasable.
 */
export function BomItemsTable({
  items,
  bomId,
  bomPartId,
  isEditable,
  onItemsChanged,
  onPatchItems,
}: BomItemsTableProps) {
  const router = useRouter();
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [linkingItemId, setLinkingItemId] = useState<string | null>(null);
  // The trash icon sits beside the pencil on every line.
  const [confirm, confirmDialog] = useConfirm();

  const treeItems = buildTree(items);
  const hasChildren = new Set(items.filter((i) => i.parentItemId).map((i) => i.parentItemId!));
  const excludeParts = bomPartId ? new Set([bomPartId]) : undefined;
  // A column of identical placeholders says nothing and costs the width Qty
  // needs, so the image column shows only once some line has a picture.
  const showImages = items.some((i) => displayOf(i).thumbnailUrl);
  // Same for material and vendor: a column of dashes is width taken from the
  // ones with something to say. Both come back while a line is being edited,
  // since the vendor override is typed there.
  const showMaterial = editingItemId !== null || items.some((i) => displayOf(i).material);
  const showVendor = editingItemId !== null || items.some((i) => displayOf(i).vendor);

  // The line whose children were last revealed. Those rows drop in when they
  // mount; rows already on screen, and every row at first load, stay still.
  const [revealedBy, setRevealedBy] = useState<string | null>(null);

  function toggleCollapse(itemId: string) {
    const opening = collapsed.has(itemId);
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
    setRevealedBy(opening ? itemId : null);
  }

  function descendsFrom(item: BOMItem, ancestorId: string): boolean {
    if (!item.parentItemId) return false;
    if (item.parentItemId === ancestorId) return true;
    const parent = treeItems.find((i) => i.id === item.parentItemId);
    return parent ? descendsFrom(parent, ancestorId) : false;
  }

  // An item is visible if every ancestor folder is expanded.
  function isVisible(item: BOMItem): boolean {
    if (!item.parentItemId) return true;
    if (collapsed.has(item.parentItemId)) return false;
    const parent = treeItems.find((i) => i.id === item.parentItemId);
    return parent ? isVisible(parent) : true;
  }

  function startEdit(item: BOMItem) {
    setEditingItemId(item.id);
    setEditValues({
      itemNumber: item.itemNumber,
      partNumber: item.partNumber || "",
      name: item.name,
      quantity: String(item.quantity),
      unit: item.unit,
      material: item.material || "",
      vendor: item.vendor || "",
      unitCost: item.unitCost != null ? String(item.unitCost) : "",
    });
  }

  /** Send a PUT for one line, patching it on screen first and rolling back that row alone. */
  async function putLine(
    item: BOMItem,
    body: Record<string, unknown>,
    optimistic?: Partial<BOMItem>
  ) {
    if (optimistic) {
      onPatchItems?.((list) => list.map((i) => (i.id === item.id ? { ...i, ...optimistic } : i)));
    }
    try {
      await fetchJson(`/api/boms/${bomId}/items`, {
        method: "PUT",
        body: { itemId: item.id, ...body },
      });
      onItemsChanged();
      return true;
    } catch (err) {
      if (optimistic) {
        onPatchItems?.((list) => list.map((i) => (i.id === item.id ? item : i)));
      }
      toast.error(errorMessage(err));
      return false;
    }
  }

  async function saveEdit(item: BOMItem) {
    const quantity = parseQuantity(editValues.quantity);
    if (quantity === null) {
      toast.error("Quantity must be zero or more.");
      return;
    }
    const cost = parseOverrideCost(editValues.unitCost);
    if (!cost.ok) {
      toast.error("Unit cost must be a number, or blank to use the part's.");
      return;
    }
    const linked = !!item.partId;
    const body: Record<string, unknown> = {
      itemNumber: editValues.itemNumber.trim(),
      quantity,
      unitCost: cost.value,
      vendor: editValues.vendor.trim() || null,
    };
    // Identity is the part's on a linked line; only a free-text line owns it.
    if (!linked) {
      body.name = editValues.name.trim();
      body.partNumber = editValues.partNumber.trim() || null;
      body.unit = editValues.unit.trim() || "EA";
      body.material = editValues.material.trim() || null;
    }
    // Saving a line nobody changed is just closing the editor.
    const current: Record<string, unknown> = {
      itemNumber: item.itemNumber,
      quantity: item.quantity,
      unitCost: item.unitCost ?? null,
      vendor: item.vendor || null,
      name: item.name,
      partNumber: item.partNumber || null,
      // The editor fills a blank unit with EA, as the save does.
      unit: item.unit.trim() || "EA",
      material: item.material || null,
    };
    if (Object.entries(body).every(([key, value]) => current[key] === value)) {
      setEditingItemId(null);
      return;
    }
    setSaving(true);
    const ok = await putLine(item, body, {
      itemNumber: body.itemNumber as string,
      quantity,
      unitCost: cost.value,
      // The resolved figure is the server's to give; show the override at
      // once if there is one, and leave the rest to the re-read.
      ...(cost.value !== null ? { effectiveUnitCost: cost.value, costBasis: "line" as const } : {}),
    });
    setSaving(false);
    if (ok) setEditingItemId(null);
  }

  async function linkToPart(item: BOMItem, partId: string, partNumber: string) {
    setLinkingItemId(null);
    const ok = await putLine(item, { partId });
    if (ok) toast.success(`Linked to ${partNumber}`);
  }

  async function takeLatestRevision(item: BOMItem) {
    const latest = item.linkedBom?.latest;
    if (!latest) return;
    const ok = await putLine(item, { linkedBomId: latest.id });
    if (ok) toast.success(`Now uses ${item.linkedBom!.name} Rev ${latest.revision}`);
  }

  async function deleteItem(item: BOMItem) {
    const ok = await confirm({
      title: `Remove line ${item.itemNumber}?`,
      description: `${displayOf(item).name} comes off this BOM, with the quantity and any cost or vendor typed on the line. The part itself is not changed.`,
      confirmLabel: "Remove line",
    });
    if (!ok) return;
    // Off the screen at once; back in its place if the server refuses.
    const index = items.findIndex((i) => i.id === item.id);
    onPatchItems?.((list) => list.filter((i) => i.id !== item.id));
    try {
      await fetchJson(`/api/boms/${bomId}/items`, {
        method: "DELETE",
        body: { itemId: item.id },
      });
      toast.success(`Removed item ${item.itemNumber}`);
      onItemsChanged();
    } catch (err) {
      onPatchItems?.((list) =>
        list.some((i) => i.id === item.id)
          ? list
          : [...list.slice(0, index), item, ...list.slice(index)]
      );
      toast.error(errorMessage(err));
    }
  }

  const columns =
    7 + (showImages ? 1 : 0) + (showMaterial ? 1 : 0) + (showVendor ? 1 : 0) + (isEditable ? 1 : 0);

  return (
    <div className="rounded-card bg-card shadow-soft overflow-x-auto">
      {confirmDialog}
      <Table>
        <TableHeader>
          <TableRow>
            {/* Unlabelled: the pictures are the label. Same leading-image
                column the parts list uses. */}
            {showImages && <TableHead className="w-10" />}
            <TableHead className="w-16">Item #</TableHead>
            {/* Name and part number share a column: on most BOMs they are
                the same string, and two columns of it pushed Qty off the
                edge of a laptop screen. */}
            <TableHead>Name</TableHead>
            <TableHead className="w-16">Qty</TableHead>
            <TableHead className="w-14">Unit</TableHead>
            <TableHead>Source</TableHead>
            {showMaterial && <TableHead>Material</TableHead>}
            {showVendor && <TableHead>Vendor</TableHead>}
            <TableHead className="w-24 text-right">Unit cost</TableHead>
            <TableHead className="w-24 text-right">Ext.</TableHead>
            {isEditable && <TableHead className="w-20"></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={columns} className="text-center py-12 text-muted-foreground">
                <Package className="w-8 h-8 mx-auto mb-2 opacity-30" />
                No items yet. {isEditable ? "Add parts from the library, or a sub-assembly." : ""}
              </TableCell>
            </TableRow>
          ) : (
            treeItems.filter(isVisible).map((item) => {
              const isEditing = editingItemId === item.id;
              const hasKids = hasChildren.has(item.id);
              const isCollapsed = collapsed.has(item.id);
              const linked = !!item.partId;
              const unresolved = !item.partId && !item.linkedBomId;

              const display = displayOf(item);
              // A sub-assembly line costs what its children cost, which the
              // rollup totals; the flat figure here is the assembly part's own.
              const extCost = display.unitCost != null ? display.unitCost * item.quantity : null;

              return (
                <TableRow
                  key={item.id}
                  className={cn(
                    item.level > 0 && "bg-muted/20",
                    revealedBy && descendsFrom(item, revealedBy) && "animate-disclosure-in"
                  )}
                >
                  {showImages && (
                    <TableCell>
                      <EntityThumbnail
                        src={display.thumbnailUrl}
                        kind={display.thumbnailKind}
                        size="sm"
                      />
                    </TableCell>
                  )}

                  {/* Item # with tree indent */}
                  <TableCell className="font-mono text-xs">
                    <div
                      className="flex items-center"
                      style={{ paddingLeft: `${item.level * 16}px` }}
                    >
                      {hasKids ? (
                        <button
                          type="button"
                          onClick={() => toggleCollapse(item.id)}
                          aria-label={isCollapsed ? "Expand" : "Collapse"}
                          aria-expanded={!isCollapsed}
                          className="mr-1 p-0.5 hover:bg-muted rounded"
                        >
                          <DisclosureChevron open={!isCollapsed} className="w-3 h-3" />
                        </button>
                      ) : item.level > 0 ? (
                        <span className="w-4 mr-1 inline-block text-center text-muted-foreground">
                          ·
                        </span>
                      ) : null}
                      {isEditing ? (
                        <Input
                          value={editValues.itemNumber}
                          onChange={(e) =>
                            setEditValues({ ...editValues, itemNumber: e.target.value })
                          }
                          aria-label="Item number"
                          className="h-6 w-14 md:text-xs px-1"
                        />
                      ) : (
                        item.itemNumber
                      )}
                    </div>
                  </TableCell>

                  {/* Name, with the part number under it when it says
                      something the name does not. */}
                  <TableCell className="font-medium text-sm">
                    {isEditing && !linked ? (
                      <div className="flex flex-col gap-1">
                        <Input
                          value={editValues.name}
                          onChange={(e) => setEditValues({ ...editValues, name: e.target.value })}
                          aria-label="Name"
                          className="h-6 md:text-xs px-1"
                        />
                        <Input
                          value={editValues.partNumber}
                          onChange={(e) =>
                            setEditValues({ ...editValues, partNumber: e.target.value })
                          }
                          aria-label="Part number"
                          placeholder="Part number, matched on save"
                          className="h-6 font-mono md:text-xs px-1"
                        />
                      </div>
                    ) : (
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1.5">
                          {/* A sub-assembly opens its own BOM from here, which
                            is how you walk down a product without the list.
                            A part line opens the part: the name is where
                            people click, not the small Rev in Source. */}
                          {item.linkedBomId ? (
                            <button
                              type="button"
                              onClick={() => router.push(`/boms/${item.linkedBomId}`)}
                              className="text-left hover:underline"
                            >
                              {display.name}
                            </button>
                          ) : item.partId ? (
                            <button
                              type="button"
                              onClick={() => router.push(`/parts?partId=${item.partId}`)}
                              className="text-left hover:underline"
                            >
                              {display.name}
                            </button>
                          ) : (
                            display.name
                          )}
                          {/* One variant of a configure-to-order group. The BOM
                            lists every variant side by side; only one ships,
                            and the base rollup total excludes the group. */}
                          {item.optionGroup && (
                            <Badge
                              variant="secondary"
                              className="text-4xs px-1 py-0 font-normal"
                              title={item.optionPrompt ?? `Option: ${item.optionGroup}`}
                            >
                              {item.optionGroup}
                            </Badge>
                          )}
                          {/* Not linked to a part or a sub-assembly: it cannot be
                            sent for review until it is. Said on the line, so
                            the release refusal is never the first anyone hears. */}
                          {unresolved && (
                            <span className="rounded-full bg-warning/10 px-1.5 py-px text-4xs font-normal text-warning">
                              Not linked
                            </span>
                          )}
                        </span>
                        {display.partNumber &&
                          display.partNumber !== display.name &&
                          (item.linkedBomId && item.partId ? (
                            // The name opens the sub-assembly's BOM, so its
                            // part number is the way to the part itself.
                            <button
                              type="button"
                              onClick={() => router.push(`/parts?partId=${item.partId}`)}
                              className="block text-left font-mono text-xs font-normal text-muted-foreground hover:text-foreground hover:underline"
                            >
                              {display.partNumber}
                            </button>
                          ) : (
                            <div className="font-mono text-xs font-normal text-muted-foreground">
                              {display.partNumber}
                            </div>
                          ))}
                      </div>
                    )}
                  </TableCell>

                  {/* Qty */}
                  <TableCell className="text-sm tabular-nums">
                    {isEditing ? (
                      <Input
                        type="number"
                        value={editValues.quantity}
                        onChange={(e) => setEditValues({ ...editValues, quantity: e.target.value })}
                        aria-label="Quantity"
                        className="h-6 w-16 md:text-xs px-1"
                        min="0"
                        step="any"
                      />
                    ) : (
                      item.quantity
                    )}
                  </TableCell>

                  {/* Unit */}
                  <TableCell className="text-xs">
                    {isEditing && !linked ? (
                      <Input
                        value={editValues.unit}
                        onChange={(e) => setEditValues({ ...editValues, unit: e.target.value })}
                        aria-label="Unit"
                        className="h-6 w-12 md:text-xs px-1"
                      />
                    ) : (
                      display.unit
                    )}
                  </TableCell>

                  {/* Source: part / sub-assembly / file */}
                  <TableCell className="text-sm">
                    <ItemSourceCell
                      item={item}
                      onNavigateToVault={(fid) => router.push(`/vault?fileId=${fid}`)}
                      onNavigateToParts={(pid) => router.push(`/parts?partId=${pid}`)}
                      onNavigateToBom={(bid) => router.push(`/boms/${bid}`)}
                      onTakeLatest={isEditable ? () => takeLatestRevision(item) : undefined}
                    />
                  </TableCell>

                  {/* Material */}
                  {showMaterial && (
                    <TableCell className="text-sm">
                      {isEditing && !linked ? (
                        <Input
                          value={editValues.material}
                          onChange={(e) =>
                            setEditValues({ ...editValues, material: e.target.value })
                          }
                          aria-label="Material"
                          className="h-6 md:text-xs px-1"
                        />
                      ) : (
                        display.material || "—"
                      )}
                    </TableCell>
                  )}

                  {/* Vendor: the part's primary vendor, live, unless the line overrides it. */}
                  {showVendor && (
                    <TableCell className="text-sm">
                      {isEditing ? (
                        <Input
                          value={editValues.vendor}
                          onChange={(e) => setEditValues({ ...editValues, vendor: e.target.value })}
                          aria-label="Vendor override"
                          placeholder={
                            linked
                              ? item.vendorIsOverride
                                ? "Part's vendor"
                                : (display.vendor ?? "None")
                              : ""
                          }
                          className="h-6 md:text-xs px-1"
                        />
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          {display.vendor || "—"}
                          {display.vendorIsOverride && linked && (
                            <OverrideDot label="Vendor typed on this line" />
                          )}
                        </span>
                      )}
                    </TableCell>
                  )}

                  {/* Unit cost: the resolved figure, and where it came from. */}
                  <TableCell className="text-right font-mono text-sm tabular-nums">
                    {isEditing ? (
                      <Input
                        inputMode="decimal"
                        value={editValues.unitCost}
                        onChange={(e) => setEditValues({ ...editValues, unitCost: e.target.value })}
                        aria-label="Unit cost override"
                        placeholder={
                          linked && item.costBasis !== "line" && display.unitCost != null
                            ? display.unitCost.toFixed(2)
                            : linked
                              ? "Part's cost"
                              : "0.00"
                        }
                        className="ml-auto h-6 w-20 text-right md:text-xs px-1"
                      />
                    ) : display.unitCost != null ? (
                      <CostFigure
                        value={display.unitCost}
                        basis={display.costBasis}
                        linked={linked}
                      />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>

                  {/* Ext. Cost */}
                  <TableCell className="text-right font-mono text-sm tabular-nums">
                    {extCost != null ? (
                      money(extCost)
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>

                  {/* Actions */}
                  {isEditable && (
                    <TableCell>
                      <div className="flex items-center justify-end gap-0.5">
                        {isEditing ? (
                          <>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => saveEdit(item)}
                              disabled={saving}
                              aria-label="Save line"
                            >
                              <Check className="w-3.5 h-3.5 text-success" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => setEditingItemId(null)}
                              aria-label="Cancel editing"
                            >
                              <X className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        ) : (
                          <>
                            {unresolved && (
                              <Popover
                                open={linkingItemId === item.id}
                                onOpenChange={(open) => setLinkingItemId(open ? item.id : null)}
                              >
                                <PopoverTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      aria-label={`Link ${item.name} to a part`}
                                      title="Link to a part"
                                      className="text-primary"
                                    >
                                      <Link2 className="w-3 h-3" />
                                    </Button>
                                  }
                                />
                                <PopoverContent align="end" className="w-80">
                                  <p className="text-sm font-medium">Link to a part</p>
                                  <p className="text-xs text-muted-foreground">
                                    The line takes the part&rsquo;s number, name and cost, and
                                    becomes a sub-assembly if the part has a BOM.
                                  </p>
                                  <PartPicker
                                    autoFocus
                                    excludeIds={excludeParts}
                                    onSelect={(p) => linkToPart(item, p.id, p.partNumber)}
                                  />
                                </PopoverContent>
                              </Popover>
                            )}
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => startEdit(item)}
                              aria-label={`Edit item ${item.itemNumber}`}
                            >
                              <Pencil className="w-3 h-3" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              className="text-destructive"
                              onClick={() => deleteItem(item)}
                              aria-label={`Remove item ${item.itemNumber}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}

/** A small tinted dot marking a value typed on the line. */
function OverrideDot({ label }: { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            aria-label={label}
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
          />
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A unit cost and its basis. An override or an estimate is marked, because
 * each changes how the figure should be read; a live part cost is the normal
 * case and is shown plain.
 */
function CostFigure({
  value,
  basis,
  linked,
}: {
  value: number;
  basis: BOMItem["costBasis"];
  linked: boolean;
}) {
  const marked = basis === "estimate" || (basis === "line" && linked);
  if (!marked || !basis) return <>{money(value)}</>;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="inline-flex items-center justify-end gap-1.5">
            {basis === "line" ? (
              <span className="rounded-full bg-primary-tint px-1.5 py-px font-sans text-4xs text-primary">
                {COST_BASIS_LABELS.line}
              </span>
            ) : (
              <span className="font-sans text-4xs text-muted-foreground">est.</span>
            )}
            {money(value)}
          </span>
        }
      />
      <TooltipContent>{COST_BASIS_DESCRIPTIONS[basis]}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Renders the "source" cell of a BOM item: a sub-assembly, a linked part, a
 * vault file, or a dash. Exported so the precedence below can be tested — it
 * is the kind of rule that regresses silently.
 *
 * **Sub-assembly wins over part, and that ordering is the point.** A
 * sub-assembly line carries both: `linkedBomId` for the structure and
 * `partId` so the line names a real item. Checking `part` first sent every
 * one of the NANO-1000S's 22 sub-assembly lines to the parts list, with no
 * way to open the assembly the line actually points at.
 *
 * A sub-assembly linked to a retired revision says which revision is in
 * effect now, and on an editable BOM offers to take it. A released parent
 * keeps the revision it was released with: that is the as-built record.
 */
export function ItemSourceCell({
  item,
  onNavigateToVault,
  onNavigateToParts,
  onNavigateToBom,
  onTakeLatest,
}: {
  item: BOMItem;
  onNavigateToVault: (fileId: string) => void;
  onNavigateToParts: (partId: string) => void;
  onNavigateToBom: (bomId: string) => void;
  /** Present on an editable BOM: move this line to the sub-assembly's current revision. */
  onTakeLatest?: () => void;
}) {
  if (item.linkedBom) {
    const linked = item.linkedBom;
    const latest = linked.latest ?? null;
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-1.5">
          <Package className="w-3 h-3 text-muted-foreground shrink-0" />
          {/* The Name column already says which BOM. This cell says which
              revision of it, and opens it. */}
          <button
            type="button"
            className="text-xs font-mono text-muted-foreground hover:text-foreground hover:underline whitespace-nowrap"
            onClick={() => onNavigateToBom(linked.id)}
            aria-label={`Open ${linked.name}, Rev ${linked.revision}`}
            title={`Open ${linked.name} · Rev ${linked.revision}`}
          >
            Rev {linked.revision}
          </button>
          <StatusBadge status={linked.status} kind="bom" className="text-4xs px-1 py-0" />
        </div>
        {latest && (
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-info/10 px-1.5 py-px text-4xs text-info">
              Rev {latest.revision} released
            </span>
            {onTakeLatest && (
              <button
                type="button"
                onClick={onTakeLatest}
                className="inline-flex items-center gap-0.5 text-4xs font-medium text-primary hover:underline"
              >
                <ArrowUpCircle className="h-3 w-3" aria-hidden="true" />
                Use Rev {latest.revision}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }
  if (item.part) {
    const part = item.part;
    // A released BOM shows the revision it was released with. The part's
    // revision today is a different fact, said beside it when it has moved.
    const releasedRevision = item.asReleased?.partRevision ?? null;
    const shownRevision = releasedRevision ?? part.revision;
    const movedSince = releasedRevision !== null && releasedRevision !== part.revision;
    return (
      <div className="flex items-center gap-1.5">
        <PartsIcon className="w-3 h-3 text-muted-foreground shrink-0" />
        {/* The part number is in the Name column; repeating it here was the
            third copy of the same string on one line. */}
        <button
          type="button"
          className="text-xs font-mono text-muted-foreground hover:text-foreground hover:underline whitespace-nowrap"
          onClick={() => onNavigateToParts(part.id)}
          aria-label={`Open ${part.partNumber}, Rev ${shownRevision}`}
          title={`${part.name} · Rev ${shownRevision}${releasedRevision !== null ? " when this BOM was released" : ""}`}
        >
          Rev {shownRevision}
        </button>
        {movedSince && (
          <span
            className="rounded bg-warning/15 px-1 text-4xs font-medium whitespace-nowrap"
            title={`This BOM was released with Rev ${releasedRevision}. The part is at Rev ${part.revision} now.`}
            data-testid="part-moved-since"
          >
            now Rev {part.revision}
          </span>
        )}
        {/* The part's lifecycle, which is what a reader of a BOM needs to
            know: is this part released? Its category used to sit here,
            passed to a BOM status badge that had no colour for it. */}
        <StatusBadge status={part.lifecycleState} kind="lifecycle" className="text-4xs px-1 py-0" />
      </div>
    );
  }
  if (item.file) {
    const file = item.file;
    return (
      <div className="flex items-center gap-1.5">
        <FileText className="w-3 h-3 text-muted-foreground shrink-0" />
        <button
          type="button"
          className="text-xs hover:underline truncate max-w-28"
          onClick={() => onNavigateToVault(file.id)}
          title={file.name}
        >
          {file.name}
        </button>
        <StatusBadge status={file.lifecycleState} kind="lifecycle" className="text-4xs px-1 py-0" />
      </div>
    );
  }
  return <span className="text-muted-foreground text-xs">—</span>;
}
