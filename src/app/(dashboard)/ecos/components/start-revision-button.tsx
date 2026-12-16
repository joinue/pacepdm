"use client";

import { useState } from "react";
import { GitBranch, Loader2 } from "@/components/icons";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { errorMessage, fetchJson } from "@/lib/api-client";

/**
 * Start the next revision of a released file, for this ECO.
 *
 * A released file on a draft ECO is one the ECO will not change: the change
 * has to be made first. This reopens the file with the ECO as its reason
 * (`POST /api/files/[fileId]/start-revision`), which is also the only way to
 * reopen one in a workspace that has turned "reopen only from an ECO" on.
 * If the reopen needs approval, the server says so and the file waits.
 */
export function StartRevisionButton({
  fileId,
  fileName,
  ecoId,
  onStarted,
}: {
  fileId: string;
  fileName: string;
  ecoId: string;
  /** The file is no longer Released (or is waiting on approval): reload it. */
  onStarted: () => void;
}) {
  const [starting, setStarting] = useState(false);

  async function start() {
    setStarting(true);
    try {
      const result = await fetchJson<{ pendingApproval?: boolean; message?: string }>(
        `/api/files/${fileId}/start-revision`,
        { method: "POST", body: { ecoId } }
      );
      toast.success(
        result.pendingApproval
          ? result.message || `Reopening ${fileName} was sent for approval`
          : `Revision started for ${fileName}. Check in the change, then submit the ECO.`
      );
      onStarted();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-7 text-xs"
      disabled={starting}
      onClick={start}
    >
      {starting ? (
        <Loader2 className="mr-1 size-3 animate-spin" />
      ) : (
        <GitBranch className="mr-1 size-3" />
      )}
      Start revision
    </Button>
  );
}
