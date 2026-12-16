"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Download, ExternalLink, FileText } from "@/components/icons";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api-client";
import { downloadVaultFile } from "@/lib/file-download";
import { releaseStanding } from "@/lib/released-version";
import { revisionAndVersion } from "@/lib/revision-label";
import { FilePreviewInline } from "@/components/vault/file-preview-inline";
import type { PartDocument } from "../parts-types";

interface FilePreviewDialogProps {
  file: PartDocument | null;
  onClose: () => void;
}

/**
 * A part's document, opened from the part sheet.
 *
 * It opens the **released** version when there is one. This is the path
 * someone building the part takes, and it used to hand over the newest
 * check-in under the title "File preview": for a drawing under revision that
 * is the unapproved work. The in-work version is one click away, and the
 * dialog always says which of the two is on screen.
 */
export function FilePreviewDialog({ file, onClose }: FilePreviewDialogProps) {
  return (
    <Dialog
      open={!!file}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        {/* Keyed by file, so the choice of version does not carry over. */}
        {file && <DocumentView key={file.id} file={file} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function DocumentView({ file, onClose }: { file: PartDocument; onClose: () => void }) {
  const router = useRouter();
  const standing = releaseStanding(file);
  // A released version older than the newest check-in: two things to look at.
  const releasedIsOlder =
    standing.kind === "in-work" && standing.releasedVersion !== file.currentVersion;
  const [showingWork, setShowingWork] = useState(false);
  const onReleased = releasedIsOlder && !showingWork;
  /** Undefined means the current version, which the routes default to. */
  const version = onReleased ? standing.releasedVersion : undefined;

  const releasedLabel = revisionAndVersion(
    file.releasedRevision,
    standing.kind === "in-work" || standing.kind === "released" ? standing.releasedVersion : 0
  );
  const currentLabel = revisionAndVersion(file.revision, file.currentVersion);

  let showing: { text: string; tone: "released" | "work" | "warn" };
  if (standing.kind === "obsolete") {
    showing = { text: `Obsolete. Do not build from this. ${currentLabel}.`, tone: "warn" };
  } else if (onReleased) {
    showing = { text: `Released · ${releasedLabel}`, tone: "released" };
  } else if (standing.kind === "released") {
    showing = { text: `Released · ${releasedLabel}`, tone: "released" };
  } else if (standing.kind === "in-work" && !releasedIsOlder) {
    // Reopened with nothing checked in: these bytes are still the released ones.
    showing = {
      text: `Released · ${releasedLabel}. Reopened for Rev ${file.revision}; nothing checked in yet.`,
      tone: "released",
    };
  } else {
    showing = {
      text: `Work in progress · ${currentLabel} · ${file.lifecycleState}. Not released.`,
      tone: "work",
    };
  }

  const downloadLabel = onReleased
    ? `Download released (${file.releasedRevision ? `Rev ${file.releasedRevision}` : `v${version}`})`
    : releasedIsOlder
      ? `Download work in progress (v${file.currentVersion})`
      : "Download";

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <FileText className="w-4 h-4" />
          {file.name}
        </DialogTitle>
        <DialogDescription
          data-testid="document-version"
          className={
            showing.tone === "released"
              ? "font-medium text-success"
              : showing.tone === "warn"
                ? "font-medium text-destructive"
                : "font-medium text-warning"
          }
        >
          {showing.text}
        </DialogDescription>
      </DialogHeader>

      {releasedIsOlder && (
        <div
          role="group"
          aria-label="Version shown"
          className="flex w-fit gap-0.5 rounded-control bg-fill p-0.5 text-xs"
        >
          <button
            type="button"
            aria-pressed={!showingWork}
            onClick={() => setShowingWork(false)}
            className={`rounded-lg px-2 py-1 transition-colors ${!showingWork ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground"}`}
          >
            Released (
            {file.releasedRevision
              ? `Rev ${file.releasedRevision}`
              : `v${standing.releasedVersion}`}
            )
          </button>
          <button
            type="button"
            aria-pressed={showingWork}
            onClick={() => setShowingWork(true)}
            className={`rounded-lg px-2 py-1 transition-colors ${showingWork ? "bg-card text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground"}`}
          >
            Work in progress (v{file.currentVersion})
          </button>
        </div>
      )}

      <FilePreviewInline
        key={version ?? "current"}
        fileId={file.id}
        fileName={file.name}
        version={version}
      />

      <DialogFooter className="gap-2 sm:gap-0">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            // This used to open the API route itself, which answers with
            // JSON, so the new tab showed {"url": …} instead of the file.
            downloadVaultFile(file.id, version).catch((err) => toast.error(errorMessage(err)));
          }}
        >
          <Download className="w-3.5 h-3.5 mr-1.5" />
          {downloadLabel}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            router.push(`/vault?fileId=${file.id}`);
            onClose();
          }}
        >
          <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
          Open in Vault
        </Button>
      </DialogFooter>
    </>
  );
}
