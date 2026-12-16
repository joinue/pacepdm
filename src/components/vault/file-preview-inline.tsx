"use client";

import { useEffect, useState } from "react";
import { FileText } from "@/components/icons";
import { useFetch } from "@/hooks/use-fetch";
import { CadViewer } from "./cad-viewer-lazy";

interface Preview {
  canPreview: boolean;
  previewType?: string;
  fileType?: string;
  url?: string;
  reason?: string;
}

/**
 * One version of a file, drawn in place: an image, a PDF, a 3D model or the
 * start of a text file.
 *
 * For a dialog that shows a file away from the vault (a part's document, the
 * file an approval is about). `version` is a version number; without it the
 * file's current version is shown. Key the element by version when it can
 * change, so one version's preview is never left under another's label.
 *
 * The vault's own panel has a fuller preview with thumbnail tools
 * (file-detail-panel.tsx); this is the read-only one.
 */
export function FilePreviewInline({ fileId, version }: { fileId: string; version?: number }) {
  const { data: preview, loading } = useFetch<Preview>(
    `/api/files/${fileId}/preview${version ? `?version=${version}` : ""}`
  );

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

  if (preview.previewType === "cad" && preview.url && preview.fileType) {
    return <CadViewer url={preview.url} fileType={preview.fileType} />;
  }

  if (preview.previewType === "text" && preview.url) {
    return <TextPreviewInline url={preview.url} />;
  }

  return null;
}

function TextPreviewInline({ url }: { url: string }) {
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    // lint-conventions-allow: raw-fetch — a signed storage URL that answers
    // with the file's text; fetchJson would try to parse it as JSON.
    fetch(url, { signal: controller.signal })
      .then((r) => r.text())
      .then((t) => setContent(t.slice(0, 5000)))
      .catch((err) => {
        if (err?.name !== "AbortError") setContent("This file could not be loaded.");
      });
    return () => controller.abort();
  }, [url]);

  if (!content) return <p className="text-sm text-muted-foreground text-center py-4">Loading...</p>;

  return (
    <pre className="text-xs bg-muted/30 rounded-lg p-3 overflow-x-auto max-h-80 whitespace-pre-wrap font-mono">
      {content}
    </pre>
  );
}
