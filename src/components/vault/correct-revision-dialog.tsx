"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, fetchJson } from "@/lib/api-client";
import { startingRevisionProblem } from "@/lib/revision";

/**
 * An admin corrects the revision of a file that has never been released: a
 * drawing uploaded at A that is really at Rev D. Once a file has been
 * released its revision is part of the record, and the route refuses.
 *
 * Mount it only while it is open, so the field starts from the file's letter.
 */
export function CorrectRevisionDialog({
  fileId,
  fileName,
  current,
  onClose,
  onCorrected,
}: {
  fileId: string;
  fileName: string;
  current: string;
  onClose: () => void;
  onCorrected: () => void;
}) {
  const [revision, setRevision] = useState(current);
  const [saving, setSaving] = useState(false);
  const problem = startingRevisionProblem(revision);
  const unchanged = revision.trim() === current;

  async function save() {
    setSaving(true);
    try {
      await fetchJson(`/api/files/${fileId}/revision`, {
        method: "PUT",
        body: { revision: revision.trim() },
      });
      toast.success(`${fileName} is now Rev ${revision.trim()}`);
      onCorrected();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Correct the revision of {fileName}</DialogTitle>
          <DialogDescription>
            For a file that came in at the wrong revision. Every version of it is relabelled. This
            is only possible before the file is first released.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="correct-revision">Revision</Label>
          <Input
            id="correct-revision"
            value={revision}
            onChange={(e) => setRevision(e.target.value)}
            className="w-24 font-mono"
            autoFocus
          />
          {problem && (
            <p role="alert" className="text-xs text-destructive">
              {problem}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving || !!problem || unchanged}>
            {saving ? "Saving…" : "Correct revision"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
