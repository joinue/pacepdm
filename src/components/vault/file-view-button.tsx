"use client";

import { useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Box, Eye, Loader2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { errorMessage, fetchJson } from "@/lib/api-client";
import { extensionOf, isSolidWorks, previewKindFor, type PreviewKind } from "@/lib/file-preview";
import { DocumentWindow } from "./document-window";
import type { FileCopy } from "./neutral-copy-notice";

interface Preview {
  canPreview: boolean;
  previewType?: PreviewKind;
  fileType?: string;
  url?: string;
  reason?: string;
}

/** Whether a file of this name has anything the viewer could show. */
export function mayPreview(fileName: string): boolean {
  const ext = extensionOf(fileName);
  return previewKindFor(ext) !== null || isSolidWorks(ext);
}

/** What to say when the server has no preview for a file. */
export function noPreviewMessage(preview: Pick<Preview, "reason" | "fileType">): string {
  if (preview.reason === "thumbnail-is-current-version") {
    return "No preview for this version: the picture saved in the file shows the current one.";
  }
  if (isSolidWorks(preview.fileType ?? "")) {
    return "No preview: no picture is saved in this file, and no exported copy was found.";
  }
  return `No preview for .${preview.fileType || "unknown"} files.`;
}

/**
 * "View" on a file listed away from the vault (an ECO's affected items, a
 * release's files): asks the preview route for a link when it is pressed, so
 * a page left open does not hold an expired one, then opens the file over
 * the page. `version` opens that version; without it, the current one.
 *
 * A SOLIDWORKS drawing opens its exported PDF when the vault panel would show
 * it (`/api/files/[fileId]/copies`, `showFirst`), and says so above the PDF,
 * with a warning when the copy is older than the drawing's latest change.
 * A part or assembly opens its saved picture, with "Open 3D model" in the
 * header when it has a STEP, IGES or STL copy: the 3D viewer is heavy, so it
 * loads when asked for. Copies only for the current version: they are
 * matched to that one.
 *
 * Renders nothing for a type the viewer cannot show.
 */
export function FileViewButton({
  fileId,
  fileName,
  version,
  className,
}: {
  fileId: string;
  fileName: string;
  version?: number;
  className?: string;
}) {
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState<{
    previewType: PreviewKind;
    url: string;
    fileType: string;
    name: string;
    /** The exported copy being shown in place of the file, if one is. */
    copy: FileCopy | null;
    /** Over a model's picture: its 3D copies, each one button away. */
    models: FileCopy[];
  } | null>(null);

  if (!mayPreview(fileName)) return null;

  /** Open an exported copy, named, in place of the file. False if it has no preview. */
  async function openCopy(copy: FileCopy): Promise<boolean> {
    const preview = await fetchJson<Preview>(`/api/files/${copy.id}/preview`);
    if (!preview.canPreview || !preview.previewType || !preview.url) return false;
    setOpen({
      previewType: preview.previewType,
      url: preview.url,
      fileType: preview.fileType ?? extensionOf(copy.name),
      name: copy.name,
      copy,
      models: [],
    });
    return true;
  }

  async function run(work: () => Promise<void>) {
    setOpening(true);
    try {
      await work();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setOpening(false);
    }
  }

  const handleClick = () =>
    run(async () => {
      const [preview, found] = await Promise.all([
        fetchJson<Preview>(`/api/files/${fileId}/preview${version ? `?version=${version}` : ""}`),
        isSolidWorks(extensionOf(fileName))
          ? fetchJson<{ copies: FileCopy[]; showFirst: boolean }>(`/api/files/${fileId}/copies`)
          : null,
      ]);
      // The preview route says when `version` is not the current one; the
      // copies stand beside the current version only.
      const current = preview.reason !== "thumbnail-is-current-version";
      const copies = current ? (found?.copies ?? []) : [];

      // A drawing with one PDF beside it: the PDF, as the vault panel shows.
      if (found?.showFirst && copies[0] && (await openCopy(copies[0]))) return;

      if (preview.canPreview && preview.previewType && preview.url) {
        setOpen({
          previewType: preview.previewType,
          url: preview.url,
          fileType: preview.fileType ?? extensionOf(fileName),
          name: fileName,
          copy: null,
          models: copies.filter((c) => c.previewType === "cad"),
        });
        return;
      }
      // No picture: one copy is the only thing to show, so show it. With
      // several, which is meant is not ours to guess.
      if (copies.length === 1 && (await openCopy(copies[0]))) return;
      toast.info(
        copies.length > 1
          ? `No picture is saved in this file. It has ${copies.length} exported copies: open one from the vault.`
          : noPreviewMessage(preview)
      );
    });

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className={className}
        onClick={handleClick}
        disabled={opening}
        aria-label={`View ${fileName}`}
      >
        {opening ? <Loader2 className="animate-spin" /> : <Eye />}
        View
      </Button>
      {open && (
        <DocumentWindow
          previewType={open.previewType}
          url={open.url}
          fileType={open.fileType}
          fileName={open.name}
          notice={open.copy && <CopyNotice copy={open.copy} sourceName={fileName} />}
          actions={open.models.map((model) => (
            <Button
              key={model.id}
              aria-label={
                open.models.length === 1 ? "Open 3D model" : `Open 3D model ${model.name}`
              }
              variant="outline"
              size="sm"
              disabled={opening}
              title={`${model.name}${model.revision ? `, rev ${model.revision}` : ""}${
                model.folderPath ? ` in ${model.folderPath}` : ""
              }`}
              onClick={() =>
                run(async () => {
                  if (!(await openCopy(model))) toast.info(`${model.name} cannot be shown.`);
                })
              }
            >
              {opening ? <Loader2 className="animate-spin" /> : <Box />}
              {/* With more than one, each is named: which is meant is not ours to
                  guess. With one, a phone gets "3D", so the file's name keeps
                  the room. */}
              {open.models.length === 1 ? (
                <>
                  <span className="sm:hidden">3D</span>
                  <span className="hidden sm:inline">Open 3D model</span>
                </>
              ) : (
                `3D: ${model.name}`
              )}
            </Button>
          ))}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** Above an exported copy shown for a SOLIDWORKS file: never a silent swap. */
function CopyNotice({ copy, sourceName }: { copy: FileCopy; sourceName: string }) {
  const what = extensionOf(sourceName) === "slddrw" ? "the drawing" : "the model";
  return (
    <div className="space-y-0.5">
      <p className="wrap-anywhere">
        The exported copy of {sourceName}
        {copy.revision ? `, rev ${copy.revision}` : ""}
        {copy.folderPath ? `, from ${copy.folderPath}` : ""}.
      </p>
      {copy.stale && (
        <p className="flex items-start gap-1.5 font-medium text-warning">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          This copy was checked in before the latest change to {what}. It may not match it.
        </p>
      )}
    </div>
  );
}
