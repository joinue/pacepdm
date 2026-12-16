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
  CUSTOM_COLOUR_START,
  EXIT_CRITERIA_MAX,
  LIST_NAME_MAX,
  PROJECT_TONES,
  PROJECT_TONE_LABELS,
  customColourOf,
  toneOf,
} from "@/lib/projects";
import type { BoardListItem } from "@/lib/project-store";

export interface ListItemValues {
  name: string;
  tone: string;
  exitCriteria?: string | null;
  isDone?: boolean;
  /** Types only. */
  stageApproval?: boolean;
}

/** What the dialog says under its title, per list. */
const ABOUT = {
  line: "A column on the project board.",
  type: "A kind of work the board tracks. Its stages are added to it afterwards.",
  stage: "A step a project of this type passes through on its way to done.",
} as const;

/** The colour list's last entry: the workspace's own colour, not a named one. */
const CUSTOM = "custom";

/**
 * Add or edit one product line, project type or stage.
 *
 * The colour is one of the named ones, which follow the theme, or a custom
 * one the workspace picks. The hex field takes the six digits with or
 * without the "#", because people paste both; the server takes only the
 * full form.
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
  kind: "line" | "type" | "stage";
  noun: string;
  item: BoardListItem | null;
  onClose: () => void;
  onSave: (values: ListItemValues) => Promise<void>;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const savedCustom = customColourOf(item?.tone);
  const [choice, setChoice] = useState<string>(
    savedCustom ? CUSTOM : toneOf(item?.tone ?? (kind === "line" ? "default" : "muted"))
  );
  // A new type asks for no approver: that is a product's stage gates, and a
  // workspace turns it on for the types that have them.
  const [stageApproval, setStageApproval] = useState(item?.stageApproval === true);
  const [typedColour, setTypedColour] = useState(savedCustom ?? CUSTOM_COLOUR_START);
  const [exitCriteria, setExitCriteria] = useState(item?.exitCriteria ?? "");
  const [isDone, setIsDone] = useState(item?.isDone === true);
  const [saving, setSaving] = useState(false);

  const typed = typedColour.trim();
  const customColour = customColourOf(typed.startsWith("#") ? typed : `#${typed}`);
  // Null while "Custom" is chosen and what is typed is not a colour yet.
  const tone = choice === CUSTOM ? customColour : choice;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!tone) return;
    setSaving(true);
    try {
      await onSave(
        kind === "stage"
          ? { name: name.trim(), tone, exitCriteria: exitCriteria.trim() || null, isDone }
          : kind === "type"
            ? { name: name.trim(), tone, stageApproval }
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
          <DialogDescription>{ABOUT[kind]}</DialogDescription>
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
            <Select value={choice} onValueChange={(value) => value && setChoice(value)}>
              <SelectTrigger className="w-full" aria-labelledby="list-item-tone">
                <SelectValue>
                  {(value) =>
                    value === CUSTOM ? (
                      <ToneBadge tone={customColour ?? "muted"}>
                        {name.trim() || "Custom"}
                      </ToneBadge>
                    ) : (
                      <ToneBadge tone={String(value)}>
                        {name.trim() || PROJECT_TONE_LABELS[toneOf(String(value))]}
                      </ToneBadge>
                    )
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} align="start">
                {PROJECT_TONES.map((option) => (
                  <SelectItem key={option} value={option}>
                    <ToneBadge tone={option}>{PROJECT_TONE_LABELS[option]}</ToneBadge>
                  </SelectItem>
                ))}
                <SelectItem value={CUSTOM}>Custom colour…</SelectItem>
              </SelectContent>
            </Select>
            {choice === CUSTOM && (
              <>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Colour picker"
                    value={customColour ?? CUSTOM_COLOUR_START}
                    onChange={(e) => setTypedColour(e.target.value)}
                    className="size-8 shrink-0 cursor-pointer rounded-md bg-fill p-0.5"
                  />
                  <Input
                    aria-label="Custom colour"
                    aria-describedby="list-item-custom-hint"
                    aria-invalid={!customColour}
                    value={typedColour}
                    onChange={(e) => setTypedColour(e.target.value)}
                    maxLength={9}
                    spellCheck={false}
                    autoComplete="off"
                    className="w-28 font-mono"
                  />
                </div>
                <p
                  id="list-item-custom-hint"
                  className={
                    customColour ? "text-xs text-muted-foreground" : "text-xs text-destructive"
                  }
                >
                  {customColour
                    ? "The name stays readable on any colour, in light and dark."
                    : `Give the colour as # and six hex digits, like ${CUSTOM_COLOUR_START}.`}
                </p>
              </>
            )}
          </div>
          {kind === "type" && (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={stageApproval}
                onCheckedChange={(checked) => setStageApproval(checked === true)}
                className="mt-0.5"
              />
              <span>
                A stage move must name who approved it
                <span className="block text-xs text-muted-foreground">
                  The person named is told, and it is recorded on the project. Leave this off for
                  work with no sign-off between stages.
                </span>
              </span>
            </label>
          )}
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
            <Button type="submit" disabled={saving || !name.trim() || !tone}>
              {saving ? "Saving…" : item ? "Save" : `Add ${noun}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
