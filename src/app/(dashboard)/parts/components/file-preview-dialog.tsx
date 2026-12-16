"use client";

import { useState, useEffect } from "react";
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
import { FileText, Download, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api-client";
import { downloadVaultFile } from "@/lib/file-download";
import { releaseStanding } from "@/lib/released-version";
import { revisionAndVersion } from "@/lib/revision-label";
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

      <FilePreviewInline key={version ?? "current"} fileId={file.id} version={version} />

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

function FilePreviewInline({ fileId, version }: { fileId: string; version?: number }) {
  const [preview, setPreview] = useState<{
    canPreview: boolean;
    previewType?: string;
    fileType?: string;
    url?: string;
    reason?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    fetch(`/api/files/${fileId}/preview${version ? `?version=${version}` : ""}`, {
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error(`Preview failed: ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (cancelled) return;
        setPreview(d);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled || err?.name === "AbortError") return;
        setPreview(null);
        setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [fileId, version]);

  if (loading)
    return <p className="text-sm text-muted-foreground text-center py-8">Loading preview...</p>;
  if (!preview || !preview.canPreview) {
    return (
      <div className="text-center py-8">
        <FileText className="w-10 h-10 mx-auto mb-2 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">
          {preview?.reason === "thumbnail-is-current-version"
            ? "No preview for this version: the saved thumbnail shows the current one. Download it to open it."
            : `Preview not available for .${preview?.fileType || "unknown"} files`}
        </p>
      </div>
    );
  }

  if (preview.previewType === "image") {
    return (
      <div className="flex items-center justify-center bg-fill rounded-lg p-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={preview.url}
          alt="File preview"
          className="max-w-full max-h-80 object-contain rounded"
        />
      </div>
    );
  }

  if (preview.previewType === "pdf") {
    return (
      <div
        className="w-full rounded-lg bg-fill overflow-hidden"
        style={{ height: "60vh", minHeight: "350px" }}
      >
        <object data={preview.url} type="application/pdf" className="w-full h-full">
          <div className="flex flex-col items-center justify-center h-full gap-3 p-4">
            <FileText className="w-10 h-10 text-muted-foreground/30" />
            <p className="text-sm text-muted-foreground">PDF preview unavailable in this browser</p>
            <a
              href={preview.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-primary underline"
            >
              Open PDF directly
            </a>
          </div>
        </object>
      </div>
    );
  }

  if (preview.previewType === "text") {
    return <TextPreviewInline url={preview.url!} />;
  }

  return null;
}

function TextPreviewInline({ url }: { url: string }) {
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    fetch(url)
      .then((r) => r.text())
      .then((t) => setContent(t.slice(0, 5000)))
      .catch(() => setContent("Failed to load"));
  }, [url]);

  if (!content) return <p className="text-sm text-muted-foreground text-center py-4">Loading...</p>;

  return (
    <pre className="text-xs bg-muted/30 rounded-lg p-3 overflow-x-auto max-h-80 whitespace-pre-wrap font-mono">
      {content}
    </pre>
  );
}
