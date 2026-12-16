"use client";

import { Button } from "@/components/ui/button";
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
import type { UnreleasedLine } from "@/lib/bom-release-check";

interface ReleaseCheck {
  unreleased: UnreleasedLine[];
  summary: string;
}

/**
 * Asked before a BOM is released, or made obsolete.
 *
 * Both used to happen the moment the menu item was clicked. A release is
 * what tells the shop the structure is final, so it first lists the lines
 * that are not released (a WIP part, a draft sub-assembly) and lets the
 * person go back or release anyway. Obsolete has no way back, and says so.
 *
 * Mount it only while the question is open.
 */
export function BomStatusConfirmDialog({
  bomId,
  bomName,
  target,
  submitting,
  onCancel,
  onConfirm,
}: {
  bomId: string;
  bomName: string;
  target: "RELEASED" | "OBSOLETE";
  submitting: boolean;
  onCancel: () => void;
  /** `confirmUnreleased` is true when lines were listed and released anyway. */
  onConfirm: (confirmUnreleased: boolean) => void;
}) {
  const releasing = target === "RELEASED";
  const { data, loading, error } = useFetch<ReleaseCheck>(
    releasing ? `/api/boms/${bomId}/release-check` : null
  );
  const unreleased = data?.unreleased ?? [];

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
            {releasing ? "Release" : "Make obsolete:"} {bomName}
            {releasing ? "?" : ""}
          </DialogTitle>
          <DialogDescription>
            {releasing
              ? "A released BOM is the structure to build from. Its lines are locked and a snapshot is kept."
              : "An obsolete BOM cannot be moved back to any other status. It stays on record and stops being the one to build from."}
          </DialogDescription>
        </DialogHeader>

        {releasing && (
          <div className="space-y-2 py-2 text-sm" data-testid="bom-release-check">
            {loading && <p className="text-muted-foreground">Checking its lines…</p>}
            {error && <p className="text-destructive">{errorMessage(error)}</p>}
            {data && unreleased.length === 0 && <p>Every line on it is released.</p>}
            {data && unreleased.length > 0 && (
              <div className="rounded-lg bg-warning/10 p-2.5">
                <p className="font-medium">
                  {unreleased.length} line{unreleased.length === 1 ? " is" : "s are"} not released:
                </p>
                <ul className="mt-1 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5">
                  {unreleased.map((line, i) => (
                    <li key={`${line.itemNumber}:${i}`}>
                      {line.itemNumber ? `${line.itemNumber} ` : ""}
                      {line.label} ({line.why})
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs">
                  Go back and release those first, or release the BOM as it is. The list is kept on
                  the BOM&apos;s history either way.
                </p>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={submitting}>
            Go back
          </Button>
          <Button
            variant={releasing ? "success" : "destructive"}
            disabled={submitting || (releasing && (loading || !data))}
            onClick={() => onConfirm(unreleased.length > 0)}
          >
            {!releasing ? "Make obsolete" : unreleased.length > 0 ? "Release anyway" : "Release"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
