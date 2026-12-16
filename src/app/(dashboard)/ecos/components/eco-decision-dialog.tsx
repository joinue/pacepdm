"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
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

/**
 * Approving or rejecting an ECO directly, with what the person deciding wants
 * on the record.
 *
 * Approve and Reject used to be one click each and left nothing behind: the
 * Approval tab said "No approval request" before and after. The comment is
 * optional to approve and required to reject, because a rejection with no
 * reason sends the author to find whoever pressed it.
 *
 * Mount it only while a decision is pending, keyed by the decision, so the
 * comment never carries over from one to the next.
 */
export function EcoDecisionDialog({
  ecoNumber,
  decision,
  /** The person deciding raised this ECO. Said, not refused. */
  isAuthor,
  submitting,
  onCancel,
  onConfirm,
}: {
  ecoNumber: string;
  decision: "APPROVED" | "REJECTED";
  isAuthor: boolean;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: (comment: string) => void;
}) {
  const [comment, setComment] = useState("");
  const approving = decision === "APPROVED";
  const missingReason = !approving && comment.trim().length === 0;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) onCancel();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {approving ? "Approve" : "Reject"} {ecoNumber}
          </DialogTitle>
          <DialogDescription>
            {approving
              ? "Your name, the time and your comment are recorded on the ECO as its approval."
              : "Your name, the time and your reason are recorded on the ECO. Its author can reopen it as a draft."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          {approving && isAuthor && (
            <p className="rounded-lg bg-warning/10 p-2.5 text-xs">
              You raised this ECO. Approving it yourself is allowed here, and the record will show
              that the author approved it.
            </p>
          )}
          <Label htmlFor="eco-decision-comment">
            {approving ? "Comment (optional)" : "Reason"}
          </Label>
          <Textarea
            id="eco-decision-comment"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            placeholder={
              approving
                ? "What you checked, or any condition"
                : "What needs to change before it can go"
            }
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={approving ? "default" : "destructive"}
            disabled={submitting || missingReason}
            onClick={() => onConfirm(comment.trim())}
          >
            {submitting ? "Saving..." : approving ? "Approve" : "Reject"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
