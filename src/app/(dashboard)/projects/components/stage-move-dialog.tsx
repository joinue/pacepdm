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
 * The one question a stage move asks: who approved it.
 *
 * The answer is recorded on the card and the person named is told, so they
 * can say so if they did not. Nothing is enforced: any stage can move to any
 * other. The stage being left shows its exit criteria here, because this is
 * the moment they are meant to be read.
 *
 * Mounted only while a move is pending, so it starts with no approver chosen.
 */
export function StageMoveDialog({
  project,
  from,
  to,
  people,
  onClose,
  onConfirm,
}: {
  project: BoardProject;
  from: BoardListEntry | undefined;
  to: BoardListEntry;
  /** People who can see the board: the only ones who can be named. */
  people: readonly BoardPerson[];
  onClose: () => void;
  onConfirm: (approvedById: string) => void;
}) {
  const [approvedById, setApprovedById] = useState("");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move to {to.name}</DialogTitle>
          <DialogDescription>
            {project.name}
            {from ? `, from ${from.name}` : ""}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (approvedById) onConfirm(approvedById);
          }}
        >
          {from?.exitCriteria && (
            <div className="space-y-1 rounded-lg border bg-muted/40 p-3">
              <p className="text-xs font-medium">To leave {from.name}</p>
              <p className="text-xs whitespace-pre-line text-muted-foreground">
                {from.exitCriteria}
              </p>
            </div>
          )}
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
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!approvedById}>
              Move to {to.name}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
