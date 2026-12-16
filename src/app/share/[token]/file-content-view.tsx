"use client";

/**
 * A shared file: its preview and download.
 *
 * Part of the public share viewer. `share-viewer-client.tsx` resolves the
 * token and picks which of these to render.
 */

import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Download, Loader2 } from "lucide-react";
import { CadViewer } from "@/components/vault/cad-viewer-lazy";
import type { FileContent } from "./share-types";

// ─── File view ─────────────────────────────────────────────────────────────

export function FileContentView({ content }: { content: FileContent }) {
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight truncate">{content.fileName}</h1>
          {content.fileType && (
            <p className="text-xs text-muted-foreground uppercase tracking-wide mt-0.5">
              {content.fileType}
            </p>
          )}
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
