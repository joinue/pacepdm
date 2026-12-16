"use client";

/**
 * The design fields an ECO changes on a part.
 *
 * A released part's name, description, category, material, weight and unit
 * are locked with "raise an ECO", and an ECO had nowhere to put the change.
 * This is where it goes: the new values, set on the part's item while the ECO
 * is a draft, approved with it, and applied when it is released
 * (lib/eco-part-changes.ts, migration 083).
 *
 * The form opens on the part as it is with any changes already made laid
 * over it. Only what differs from the part is stored.
 */

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { PART_CATEGORIES } from "@/lib/part-categories";
import type { ECOItem } from "../types";

type Part = NonNullable<ECOItem["part"]>;

export function PartChangesDialog({
  ecoId,
  item,
  part,
  onClose,
  onSaved,
}: {
  ecoId: string;
  item: ECOItem;
  part: Part;
  onClose: () => void;
  onSaved: () => void;
}) {
  const now = { ...part, ...(item.changes ?? {}) };
  const [name, setName] = useState(String(now.name ?? ""));
  const [description, setDescription] = useState(String(now.description ?? ""));
  const [category, setCategory] = useState(String(now.category ?? ""));
  const [material, setMaterial] = useState(String(now.material ?? ""));
  const [weight, setWeight] = useState(now.weight == null ? "" : String(now.weight));
  const [weightUnit, setWeightUnit] = useState(String(now.weightUnit ?? ""));
  const [unit, setUnit] = useState(String(now.unit ?? ""));
  const [saving, setSaving] = useState(false);

  const weightNumber = weight.trim() === "" ? null : Number(weight);
  const weightBad = weightNumber !== null && (!Number.isFinite(weightNumber) || weightNumber < 0);
  const invalid = !name.trim() || !unit.trim() || weightBad;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (invalid || saving) return;
    setSaving(true);
    try {
      // The whole form goes; the server keeps only what differs from the part.
      await fetchJson(`/api/ecos/${ecoId}/items`, {
        method: "PUT",
        body: {
          itemId: item.id,
          changes: {
            name: name.trim(),
            description: description.trim() || null,
            category,
            material: material.trim() || null,
            weight: weightNumber,
            weightUnit: weightUnit.trim() || null,
            unit: unit.trim(),
          },
        },
      });
      toast.success(`Changes to ${part.partNumber} saved on the ECO`);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>What changes on {part.partNumber}</DialogTitle>
          <DialogDescription>
            Set the new values here. They are approved with the ECO and applied to the part when it
            is released, with its next revision. Nothing changes on the part until then.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save}>
          <div className="grid gap-3 py-2 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="pc-name">Name</Label>
              <Input
                id="pc-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="pc-description">Description</Label>
              <Textarea
                id="pc-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-category">Category</Label>
              <Select value={category} onValueChange={(v) => setCategory(v ?? category)}>
                <SelectTrigger id="pc-category">
                  <SelectValue>
                    {(v) => PART_CATEGORIES.find((c) => c.value === v)?.label ?? String(v ?? "")}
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
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-material">Material</Label>
              <Input
                id="pc-material"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-weight">Weight</Label>
              <Input
                id="pc-weight"
                inputMode="decimal"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                aria-invalid={weightBad}
              />
              {weightBad && (
                <p className="text-xs text-destructive">Enter a number, or leave it blank.</p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-weight-unit">Weight unit</Label>
              <Input
                id="pc-weight-unit"
                value={weightUnit}
                onChange={(e) => setWeightUnit(e.target.value)}
                maxLength={20}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pc-unit">Unit</Label>
              <Input
                id="pc-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                maxLength={20}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            The part number is not here: it is how the part is found, and it does not change.
          </p>
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={invalid || saving}>
              {saving ? "Saving…" : "Save on the ECO"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
