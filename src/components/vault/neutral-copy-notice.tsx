"use client";

import { AlertTriangle } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { extensionOf } from "@/lib/file-preview";

/** One viewable copy of a SOLIDWORKS file, as `/api/files/[fileId]/copies` returns it. */
export interface FileCopy {
  id: string;
  name: string;
  previewType: string;
  revision: string | null;
  /** The copy's folder, when it is not the file's own. */
  folderPath: string | null;
  place: "folder" | "part" | "workspace";
  /** Checked in well before the SOLIDWORKS file's current version. */
  stale: boolean;
}

/**
 * Above the preview of a SOLIDWORKS file: which file the preview is showing,
 * and the other things it could show. Never a silent swap: when the preview is
 * of an exported copy it names it, says where it is from and its revision, and
 * says when it was checked in before the latest change to the SOLIDWORKS file
 * (docs/plans/file-viewing.md, Stage 3).
 */
export function NeutralCopyNotice({
  sourceName,
  copies,
  shownId,
  onShow,
}: {
  sourceName: string;
  copies: readonly FileCopy[];
  /** The copy being shown, or null for the SOLIDWORKS file's own picture. */
  shownId: string | null;
  onShow: (copyId: string | null) => void;
}) {
  if (copies.length === 0) return null;
  const shown = copies.find((c) => c.id === shownId) ?? null;
  const others = copies.filter((c) => c.id !== shownId);
  const what = extensionOf(sourceName) === "slddrw" ? "the drawing" : "the model";

  return (
    <div
      role="status"
      className="mb-3 space-y-1.5 rounded-lg bg-card px-3 py-2 text-xs shadow-soft"
    >
      {shown && (
        <p className="flex min-w-0 flex-wrap items-center gap-x-1">
          <span className="shrink-0">Showing</span>
          <MiddleTruncate text={shown.name} className="min-w-0 max-w-full font-semibold" />
          <span className="shrink-0">
            {shown.revision ? `, rev ${shown.revision}` : ""}, {placeLabel(shown)}.
          </span>
        </p>
      )}
      {shown?.stale && (
        <p className="flex items-start gap-1.5 font-medium text-warning">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          This copy was checked in before the latest change to {what}. It may not match it.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">
          {shown ? "Also:" : copies.length === 1 ? "Exported copy:" : "Exported copies:"}
        </span>
        {shown && (
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => onShow(null)}>
            SOLIDWORKS preview
          </Button>
        )}
        {others.map((c) => (
          <Button
            key={c.id}
            variant="outline"
            size="sm"
            className="h-7 max-w-full text-xs"
            title={`${c.name}${c.folderPath ? ` in ${c.folderPath}` : ""}`}
            onClick={() => onShow(c.id)}
          >
            <MiddleTruncate text={c.name} title={false} className="min-w-0" />
            {c.revision && <span className="shrink-0 text-muted-foreground">rev {c.revision}</span>}
            {c.stale && <span className="shrink-0 text-warning">out of date</span>}
          </Button>
        ))}
      </div>
    </div>
  );
}

function placeLabel(copy: FileCopy): string {
  if (copy.place === "folder") return "from this folder";
  if (copy.place === "part") {
    return copy.folderPath
      ? `a document of the same part, in ${copy.folderPath}`
      : "a document of the same part";
  }
  return copy.folderPath ? `from ${copy.folderPath}` : "from elsewhere in the vault";
}
