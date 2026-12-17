"use client";
import { HelpButton } from "@/components/help/help-button";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";
import { isObsoleteState } from "@/lib/lifecycle-states";

/** What `GET /api/files/[fileId]/reopen-facts` answers. */
interface ReopenFactsResponse {
  requiresEco: boolean;
  /** The consequence of reopening, as a sentence built from the facts. */
  reopen: string;
  /** The consequence of making it obsolete. */
  obsolete: string;
}

export interface ReasonTarget {
  fileId: string;
  fileName: string;
  /** The state the file is going to: WIP for a reopen, or Obsolete. */
  toState: string;
}

/**
 * The confirmation a released file gets before it is reopened or made
 * obsolete: what the act will do, and a reason, which is required.
 *
 * Both used to run the moment the menu item was clicked. The consequence is
 * stated from facts the server looks up (which revision starts, which stays
 * released and for whom), not a generic "are you sure".
 *
 * Mount it only while a target is set, keyed by the target, so a reason never
 * carries over from one file to the next.
 */
export function TransitionReasonDialog({
  target,
  submitting,
  onCancel,
  onConfirm,
}: {
  target: ReasonTarget;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const {
    data: facts,
    loading,
    error,
  } = useFetch<ReopenFactsResponse>(`/api/files/${target.fileId}/reopen-facts`);
  const obsoleting = isObsoleteState(target.toState);
  // A workspace can require that a reopen comes from an ECO. The server
  // refuses either way; saying so here saves typing a reason first.
  const blockedByEcoRule = !obsoleting && facts?.requiresEco === true;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>{obsoleting ? "Make obsolete" : "Start a revision"}</DialogTitle>
            <HelpButton
              article="releases/reopen-a-released-file"
              label="How reopening a released file works"
            />
          </div>
          <DialogDescription>&ldquo;{target.fileName}&rdquo;</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-2">
          {loading && !facts ? (
            <Skeleton className="h-12 w-full" />
          ) : error ? (
            <p className="text-sm text-destructive">{errorMessage(error)}</p>
          ) : blockedByEcoRule ? (
            <p className="rounded-lg bg-warning/10 p-3 text-sm" data-testid="reopen-consequence">
              This workspace reopens released files only from an ECO. Open the ECO that changes this
              file, add the file to it, and use Start revision there.
            </p>
          ) : (
            <p className="rounded-lg bg-fill p-3 text-sm" data-testid="reopen-consequence">
              {obsoleting ? facts?.obsolete : facts?.reopen}
            </p>
          )}
          {!blockedByEcoRule && (
            <div className="space-y-2">
              <Label htmlFor="transition-reason">Reason</Label>
              <Textarea
                id="transition-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                placeholder={
                  obsoleting
                    ? "Why it is being withdrawn"
                    : "What is changing, or the ECO it is for"
                }
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                Recorded in the file&apos;s history and sent to everyone who can see it.
              </p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
            {blockedByEcoRule ? "Close" : "Cancel"}
          </Button>
          {!blockedByEcoRule && (
            <Button
              type="button"
              variant={obsoleting ? "destructive" : "default"}
              disabled={submitting || reason.trim().length === 0}
              onClick={() => onConfirm(reason.trim())}
            >
              {submitting ? "Saving..." : obsoleting ? "Make obsolete" : "Start revision"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
