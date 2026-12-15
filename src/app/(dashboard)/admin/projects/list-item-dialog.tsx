"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { ToneBadge } from "@/components/projects/tone-badge";
import { errorMessage } from "@/lib/api-client";
import {
  EXIT_CRITERIA_MAX,
  LIST_NAME_MAX,
  PROJECT_TONES,
  PROJECT_TONE_LABELS,
  toneOf,
} from "@/lib/projects";
import type { BoardListItem } from "@/lib/project-store";

export interface ListItemValues {
  name: string;
  tone: string;
  exitCriteria?: string | null;
  isDone?: boolean;
}

/**
 * Add or edit one product line or stage.
 *
 * Mounted only while open, so its fields start from the row being edited
 * without an effect to reset them. A failed save keeps the dialog open with
 * what was typed and shows the server's reason, which for a name is usually
 * "There is already a stage called Design."
 */
export function ListItemDialog({
  kind,
  noun,
  item,
  onClose,
  onSave,
}: {
  kind: "line" | "stage";
  noun: string;
  item: BoardListItem | null;
  onClose: () => void;
  onSave: (values: ListItemValues) => Promise<void>;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [tone, setTone] = useState<string>(
    toneOf(item?.tone ?? (kind === "line" ? "default" : "muted"))
  );
  const [exitCriteria, setExitCriteria] = useState(item?.exitCriteria ?? "");
  const [isDone, setIsDone] = useState(item?.isDone === true);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await onSave(
        kind === "stage"
          ? { name: name.trim(), tone, exitCriteria: exitCriteria.trim() || null, isDone }
          : { name: name.trim(), tone }
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{item ? `Edit ${item.name}` : `Add a ${noun}`}</DialogTitle>
          <DialogDescription>
            {kind === "line"
              ? "A column on the project board."
              : "A step a project passes through on its way to done."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="list-item-name">Name</Label>
            <Input
              id="list-item-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={LIST_NAME_MAX}
              required
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label id="list-item-tone">Colour</Label>
            <Select value={tone} onValueChange={(value) => value && setTone(value)}>
              <SelectTrigger className="w-full" aria-labelledby="list-item-tone">
                <SelectValue>
                  {(value) => (
                    <ToneBadge tone={String(value)}>
                      {name.trim() || PROJECT_TONE_LABELS[toneOf(String(value))]}
                    </ToneBadge>
                  )}
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} align="start">
                {PROJECT_TONES.map((option) => (
                  <SelectItem key={option} value={option}>
                    <ToneBadge tone={option}>{PROJECT_TONE_LABELS[option]}</ToneBadge>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {kind === "stage" && (
            <>
              <div className="space-y-2">
                <Label htmlFor="list-item-exit">Exit criteria</Label>
                <Textarea
                  id="list-item-exit"
                  value={exitCriteria}
                  onChange={(e) => setExitCriteria(e.target.value)}
                  maxLength={EXIT_CRITERIA_MAX}
                  rows={3}
                  placeholder="What a project must meet to leave this stage, and who signs it off."
                />
                <p className="text-xs text-muted-foreground">
                  Shown on every card in this stage. Nothing is enforced.
                </p>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={isDone}
                  onCheckedChange={(checked) => setIsDone(checked === true)}
                  className="mt-0.5"
                />
                <span>
                  Projects in this stage are finished
                  <span className="block text-xs text-muted-foreground">
                    They need no weekly update and are never chased.
                  </span>
                </span>
              </label>
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving ? "Saving…" : item ? "Save" : `Add ${noun}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
