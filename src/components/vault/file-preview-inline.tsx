"use client";

import { FileText } from "@/components/icons";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson } from "@/lib/api-client";
import type { PreviewKind } from "@/lib/file-preview";
import { FileViewer } from "./file-viewer";

interface Preview {
  canPreview: boolean;
  previewType?: PreviewKind;
  fileType?: string;
  url?: string;
  reason?: string;
  fileSize?: number | null;
  posterUrl?: string | null;
}

/** The box each kind is drawn in, inside a dialog. */
const BOX: Record<PreviewKind, string> = {
  image: "h-80",
  pdf: "h-[60vh] min-h-88",
  text: "max-h-80",
  cad: "",
};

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
 * (file-detail-panel.tsx); this is the read-only one. Both draw the file with
 * `FileViewer`.
 */
export function FilePreviewInline({
  fileId,
  version,
  fileName,
}: {
  fileId: string;
  version?: number;
  fileName: string;
}) {
  const path = `/api/files/${fileId}/preview${version ? `?version=${version}` : ""}`;
  const { data: preview, loading } = useFetch<Preview>(path);

  if (loading)
    return <p className="text-sm text-muted-foreground text-center py-8">Loading preview...</p>;
  if (!preview || !preview.canPreview || !preview.previewType || !preview.url) {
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

  return (
    <FileViewer
      previewType={preview.previewType}
      url={preview.url}
      fileType={preview.fileType || ""}
      fileName={fileName}
      fileSize={preview.fileSize}
      posterUrl={preview.posterUrl}
      className={BOX[preview.previewType]}
      onLinkExpired={async () => (await fetchJson<Preview>(path)).url ?? null}
    />
  );
}
