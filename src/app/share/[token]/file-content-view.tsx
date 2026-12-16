"use client";

/**
 * A shared file: its preview and download.
 *
 * Part of the public share viewer. `share-viewer-client.tsx` resolves the
 * token and picks which of these to render.
 */

import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { AlertTriangle, Clock, Download, Loader2 } from "lucide-react";
import { CadViewer } from "@/components/vault/cad-viewer-lazy";
import type { FileContent } from "./share-types";

// ─── File view ─────────────────────────────────────────────────────────────

export function FileContentView({ content }: { content: FileContent }) {
  // A released-only link to a file that has not been released. The link is
  // valid and will start working on release, so this is not an error page —
  // and it never says what state the file is actually in.
  if (content.notReleased) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="max-w-md space-y-3 text-center">
          <Clock className="mx-auto w-10 h-10 text-muted-foreground" aria-hidden="true" />
          <h1 className="text-lg font-semibold">{content.fileName}</h1>
          <p className="text-sm text-muted-foreground">
            This file hasn&apos;t been released yet. This link will show it once it is. If you need
            it sooner, ask the person who sent you the link.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight truncate">{content.fileName}</h1>
          <p className="text-xs text-muted-foreground uppercase tracking-wide mt-0.5 flex flex-wrap items-center gap-2">
            {content.fileType && <span>{content.fileType}</span>}
            {content.revision && <span className="normal-case">Rev {content.revision}</span>}
            {content.isPreliminary && (
              <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-2xs font-medium text-destructive whitespace-nowrap normal-case">
                PRELIMINARY — NOT FOR PRODUCTION
              </span>
            )}
          </p>
        </div>
        {content.allowDownload && content.downloadUrl && (
          <a
            href={content.downloadUrl}
            download={content.fileName}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <Download className="w-4 h-4 mr-1.5" /> Download
          </a>
        )}
      </div>

      {/* Above the preview, so a guest who goes straight for the drawing
          has passed it. Same wording as the part viewer. */}
      {content.isPreliminary && (
        <div className="rounded-xl bg-destructive/10 p-4">
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="w-4 h-4 mt-0.5 shrink-0 text-destructive"
              aria-hidden="true"
            />
            <div className="text-sm space-y-1">
              <p className="font-semibold text-destructive">This is a preliminary document</p>
              <p className="text-muted-foreground">
                It has not been released. It is provided for quotation and planning only, is subject
                to change, and must not be used for production, tooling, or final inspection.
                Request a released copy before committing to manufacture.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-card bg-card shadow-soft min-h-[60vh] flex items-center justify-center overflow-hidden">
        {!content.canPreview || !content.url ? (
          <div className="text-center text-sm text-muted-foreground p-8">
            Preview isn&apos;t available for this file type.
            {content.allowDownload
              ? " Use the Download button above to view it locally."
              : " The sender hasn't enabled downloads on this link."}
          </div>
        ) : content.previewType === "image" ? (
          // Next/Image requires configured domains for remote; for signed
          // Supabase URLs we fall back to a plain <img> to avoid config friction.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={content.url}
            alt={content.fileName}
            className="max-h-[75vh] max-w-full object-contain"
          />
        ) : content.previewType === "pdf" ? (
          <object data={content.url} type="application/pdf" className="w-full h-[75vh]">
            <div className="text-sm text-muted-foreground p-4">PDF preview failed to load.</div>
          </object>
        ) : content.previewType === "cad" ? (
          <CadViewer
            url={content.url}
            fileType={content.fileType || ""}
            className="w-full h-[75vh]"
          />
        ) : content.previewType === "text" ? (
          <TextPreview url={content.url} />
        ) : (
          <div className="text-sm text-muted-foreground p-8">No preview available.</div>
        )}
      </div>
    </div>
  );
}

function TextPreview({ url }: { url: string }) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((r) => r.text())
      .then((t) => {
        if (!cancelled) setText(t.slice(0, 200_000));
      })
      .catch((e) => {
        if (!cancelled) setErr(e?.message ?? "Failed to load text");
      });
    return () => {
      cancelled = true;
    };
  }, [url]);
  if (err) return <div className="text-sm text-destructive p-4">{err}</div>;
  if (text === null) {
    return (
      <div className="text-sm text-muted-foreground p-4 flex items-center gap-2">
        <Loader2 className="w-3 h-3 animate-spin" /> Loading…
      </div>
    );
  }
  return (
    <pre className="text-xs font-mono p-4 whitespace-pre-wrap w-full overflow-auto max-h-[75vh]">
      {text}
    </pre>
  );
}
