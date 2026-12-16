"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { AttachmentPictures } from "@/components/feed/attachment-pictures";
import { Loader2, Paperclip, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ImageViewer } from "@/components/ui/image-viewer";
import { fetchJson, uploadFile, errorMessage } from "@/lib/api-client";
import { ATTACHMENT_ACCEPT, PREVIEW_PIXELS, isPicture } from "@/lib/change-log";
import { fileSize } from "@/lib/feed-format";
import {
  ATTACHMENTS_PER_ISSUE,
  issueAttachmentHref,
  issueAttachmentPreviewHref,
} from "@/lib/issues";
import { issueUrl } from "../initial-requests";
import type { IssueFile } from "../types";

/**
 * What an issue carries: the photo of the crack, the customer's email.
 *
 * Pictures are shown as tiles and open in the viewer, as they do on an
 * update. Under them every file is listed by name, pictures too, because
 * this is a record and not a feed: the list is where a file is downloaded as
 * it was sent, and where the person who attached one by mistake takes it
 * back.
 *
 * Anyone can attach while the issue is open. A second person's photo of the
 * same failure is evidence.
 */
export function IssueAttachments({
  issueId,
  attachments,
  canAdd,
  currentUserId,
  onChange,
}: {
  issueId: string;
  attachments: readonly IssueFile[];
  /** The issue is open, so it still takes files. */
  canAdd: boolean;
  currentUserId: string;
  /** The list as it now reads. */
  onChange: (attachments: IssueFile[]) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  // The picture that is open in the viewer, and the ones that would not load.
  const [openPicture, setOpenPicture] = useState<string | null>(null);
  const [broken, setBroken] = useState<readonly string[]>([]);

  const pictures = attachments.filter(
    (file) => isPicture(file.fileName) && !broken.includes(file.id)
  );
  const full = attachments.length >= ATTACHMENTS_PER_ISSUE;

  async function attach(picked: File[]) {
    const room = ATTACHMENTS_PER_ISSUE - attachments.length;
    if (picked.length > room) {
      toast.error(`An issue can carry ${ATTACHMENTS_PER_ISSUE} files. The rest were left off.`);
    }
    setUploading(true);
    let current = [...attachments];
    for (const file of picked.slice(0, Math.max(0, room))) {
      try {
        const row = await uploadFile<IssueFile>(`${issueUrl(issueId)}/attachments`, file);
        current = [...current, row];
        onChange(current);
      } catch (err) {
        toast.error(`${file.name}: ${errorMessage(err)}`);
      }
    }
    setUploading(false);
  }

  async function remove(file: IssueFile) {
    if (!window.confirm(`Remove ${file.fileName} from this issue?`)) return;
    setRemoving(file.id);
    try {
      await fetchJson(issueAttachmentHref(file.id), { method: "DELETE" });
      onChange(attachments.filter((f) => f.id !== file.id));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoving(null);
    }
  }

  if (attachments.length === 0 && !canAdd) return null;

  return (
    <div className="space-y-3">
      {pictures.length > 0 && (
        <>
          <AttachmentPictures
            pictures={pictures}
            previewHref={(id) => issueAttachmentPreviewHref(id, "thumb")}
            onOpen={setOpenPicture}
            onBroken={(id) => setBroken((prev) => (prev.includes(id) ? prev : [...prev, id]))}
          />
          <ImageViewer
            images={pictures.map((file) => {
              // A GIF is served as it was uploaded at either size, so asking
              // for both would download it twice.
              const moving = /\.gif$/i.test(file.fileName);
              return {
                id: file.id,
                name: file.fileName,
                src: issueAttachmentPreviewHref(file.id, moving ? "thumb" : "full"),
                placeholderSrc: moving ? undefined : issueAttachmentPreviewHref(file.id, "thumb"),
                downloadHref: issueAttachmentHref(file.id),
              };
            })}
            activeId={openPicture}
            onActiveChange={setOpenPicture}
            enlargeFrom={PREVIEW_PIXELS.thumb}
          />
        </>
      )}

      {attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {attachments.map((file) => (
            <li
              key={file.id}
              className="flex max-w-full min-w-0 items-center rounded-control bg-fill text-xs sm:max-w-72"
            >
              <a
                href={issueAttachmentHref(file.id)}
                title={file.fileName}
                className="flex min-w-0 items-center gap-2 rounded-control px-2.5 py-1.5 transition-colors outline-none hover:bg-fill-hover focus-visible:ring-4 focus-visible:ring-focus-ring"
              >
                <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate font-medium">{file.fileName}</span>
                {file.sizeBytes ? (
                  <span className="shrink-0 text-muted-foreground">{fileSize(file.sizeBytes)}</span>
                ) : null}
              </a>
              {canAdd && file.uploadedById === currentUserId && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="mr-1"
                  aria-label={`Remove ${file.fileName}`}
                  disabled={removing === file.id}
                  onClick={() => void remove(file)}
                >
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canAdd && (
        <>
          <input
            ref={fileInput}
            type="file"
            multiple
            className="hidden"
            accept={ATTACHMENT_ACCEPT}
            onChange={(e) => {
              void attach(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={uploading || full}
            title={full ? `An issue can carry ${ATTACHMENTS_PER_ISSUE} files` : undefined}
            onClick={() => fileInput.current?.click()}
          >
            {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />}
            Attach a photo or file
          </Button>
        </>
      )}
    </div>
  );
}
