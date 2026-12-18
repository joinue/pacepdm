"use client";
import { HelpButton } from "@/components/help/help-button";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { PartsIcon, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { PartPicker } from "./part-picker";
import type { PartSearchResult } from "../types";

interface CreatedBom {
  id: string;
  name: string;
}

interface CreateBomDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Called after a successful create. Receives the new BOM so the parent
   * can do things like navigate to it. The argument is optional because
   * older callers passed a zero-arg callback; the type stays compatible.
   */
  onCreated: (bom?: CreatedBom) => void;
}

const newKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Dialog for creating a new BOM: its name, and the part it builds.
 *
 * The part is optional, so a structure can be sketched before its item
 * exists, but it is asked for here because a BOM without one can never be
 * designated a product, and a parent that uses it names no item
 * (docs/decisions/bom-structure.md). Picking a part names the BOM after it
 * when no name has been typed, the convention the importer follows too.
 */
export function CreateBomDialog({ open, onOpenChange, onCreated }: CreateBomDialogProps) {
  const [name, setName] = useState("");
  const [part, setPart] = useState<PartSearchResult | null>(null);
  const [creating, setCreating] = useState(false);
  const idempotencyKey = useRef(newKey());

  function close() {
    onOpenChange(false);
    setName("");
    setPart(null);
    idempotencyKey.current = newKey();
  }

  function pickPart(p: PartSearchResult) {
    setPart(p);
    if (!name.trim()) setName(p.partNumber);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const created = await fetchJson<CreatedBom>("/api/boms", {
        method: "POST",
        headers: { "idempotency-key": idempotencyKey.current },
        body: part ? { name: name.trim(), partId: part.id } : { name: name.trim() },
      });
      toast.success("BOM created");
      close();
      onCreated(created);
    } catch (err) {
      toast.error(errorMessage(err) || "Failed to create BOM");
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>New bill of materials</DialogTitle>
            <HelpButton
              article="parts-and-boms/build-a-bom"
              section="create-the-bom"
              label="How to create a BOM"
            />
          </div>
          <DialogDescription>
            The list of parts and sub-assemblies that make something. Add its lines once it exists.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Part it builds</Label>
              {part ? (
                <div className="flex items-center gap-3 rounded-lg bg-primary-tint px-3 py-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-background">
                    <PartsIcon className="h-4 w-4 text-muted-foreground" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <MiddleTruncate text={part.partNumber} className="font-mono text-sm" />
                    <span
                      title={part.name}
                      className="block truncate text-xs text-muted-foreground"
                    >
                      {part.name}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setPart(null)}
                    aria-label="Choose another part"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <>
                  <PartPicker onSelect={pickPart} placeholder="Search the parts library" />
                  <p className="text-xs text-muted-foreground">
                    Optional. Without one this BOM can&rsquo;t be marked as a product.
                  </p>
                </>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="bom-name">Name</Label>
              <Input
                id="bom-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Motor Assembly BOM"
                required
                autoFocus
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={creating || !name.trim()}>
              {creating ? "Creating..." : "Create BOM"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
