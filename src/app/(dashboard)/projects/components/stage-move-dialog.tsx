"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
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
import { nameIn, type BoardListEntry, type BoardPerson, type BoardProject } from "../board-model";

/**
 * What a stage move has to ask before it is sent.
 *
 * For a move within the project's type that is one question, and only where
 * the type wants it: who approved the move. The answer is recorded on the
 * card and the person named is told, so they can say so if they did not.
 * Nothing is enforced: any stage can move to any other. A type that does not
 * ask for an approver never opens this for an ordinary move.
 *
 * For a change of type (`toType`) there is a second question: which of the
 * new type's stages the project lands in. Changing type is a stage move like
 * any other and is recorded as one.
 *
 * The stage being left shows its exit criteria here, because this is the
 * moment they are meant to be read.
 *
 * Mounted only while a move is pending, so it starts with no approver chosen.
 */
export function StageMoveDialog({
  project,
  from,
  options,
  toType,
  approver,
  people,
  onClose,
  onConfirm,
}: {
  project: BoardProject;
  from: BoardListEntry | undefined;
  /** The stages the project can land in: one for an ordinary move. */
  options: readonly BoardListEntry[];
  /** Set when the move is a change of type. */
  toType?: BoardListEntry;
  /** Does the type being entered want an approver named? */
  approver: boolean;
  /** People who can see the board: the only ones who can be named. */
  people: readonly BoardPerson[];
  onClose: () => void;
  onConfirm: (stageId: string, approvedById: string | null) => void;
}) {
  const [stageId, setStageId] = useState(options[0]?.id ?? "");
  const [approvedById, setApprovedById] = useState("");
  const to = options.find((stage) => stage.id === stageId);
  const ready = to !== undefined && (!approver || approvedById !== "");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {toType ? `Change type to ${toType.name}` : `Move to ${to?.name ?? "a stage"}`}
          </DialogTitle>
          <DialogDescription>
            {project.name}
            {from ? `, from ${from.name}` : ""}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) onConfirm(to.id, approver ? approvedById : null);
          }}
        >
          {from?.exitCriteria && (
            <div className="space-y-1 rounded-lg bg-fill p-3">
              <p className="text-xs font-medium">To leave {from.name}</p>
              <p className="text-xs whitespace-pre-line text-muted-foreground">
                {from.exitCriteria}
              </p>
            </div>
          )}
          {toType && (
            <div className="space-y-2">
              <Label id="stage-move-stage">Stage</Label>
              <Select value={stageId} onValueChange={(value) => setStageId(value ?? "")}>
                <SelectTrigger className="w-full" aria-labelledby="stage-move-stage">
                  <SelectValue placeholder="Choose a stage">
                    {(value) => options.find((stage) => stage.id === value)?.name ?? null}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} align="start">
                  {options.map((stage) => (
                    <SelectItem key={stage.id} value={stage.id}>
                      {stage.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Where the project starts in {toType.name}. Its updates, dates and history stay with
                it.
              </p>
            </div>
          )}
          {approver && (
            <div className="space-y-2">
              <Label id="stage-move-approver">Approved by</Label>
              <Select value={approvedById} onValueChange={(value) => setApprovedById(value ?? "")}>
                <SelectTrigger className="w-full" aria-labelledby="stage-move-approver">
                  <SelectValue placeholder="Choose who approved this move">
                    {(value) => (value ? nameIn(people, String(value)) : null)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} align="start">
                  {people.map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.fullName ?? "Unnamed"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Recorded on the card, and they are told. If it was you, choose yourself.
              </p>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready}>
              Move to {to?.name ?? "stage"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
