"use client";

import Link from "next/link";
import { ExternalLink, Eye } from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FilePreviewInline } from "@/components/vault/file-preview-inline";
import { revisionAndVersion } from "@/lib/revision-label";
import type { ApprovalSubject } from "@/lib/approval-subject";

export type FileSubject = Extract<ApprovalSubject, { kind: "file" }>;

/**
 * A request's title, as a link to the file or ECO it is about.
 *
 * Plain text when there is nothing to open: the record was deleted, or it is
 * a file in a folder this person cannot see.
 */
export function RequestTitle({
  title,
  subject,
  newTab = false,
}: {
  title: string;
  subject: ApprovalSubject | null | undefined;
  /** Inside a dialog with something typed in it: open beside, not instead. */
  newTab?: boolean;
}) {
  if (!subject) return <span>{title}</span>;
  return (
    <Link
      href={subject.href}
      // The "My Requests" card is itself a button; the link must not also open it.
      onClick={(e) => e.stopPropagation()}
      className="hover:underline"
      {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {title}
    </Link>
  );
}

/**
 * Which revision and version of a file is waiting, with a way to look at it.
 * Renders nothing for an ECO, whose own page is the thing to read.
 */
export function FileUnderReview({
  subject,
  onPreview,
}: {
  subject: ApprovalSubject | null | undefined;
  onPreview: (file: FileSubject) => void;
}) {
  if (!subject || subject.kind !== "file") return null;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm">
      <span>
        <span className="text-muted-foreground">Under review: </span>
        <span className="font-medium">{revisionAndVersion(subject.revision, subject.version)}</span>
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          onPreview(subject);
        }}
      >
        <Eye className="w-3.5 h-3.5 mr-1" />
        Preview
      </Button>
    </p>
  );
}

/** The version under review, drawn in a dialog, with the way into the vault. */
export function FileUnderReviewDialog({
  file,
  onClose,
}: {
  file: FileSubject | null;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={!!file}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        {file && (
          <>
            <DialogHeader>
              <DialogTitle>{file.name}</DialogTitle>
              <DialogDescription>
                Under review: {revisionAndVersion(file.revision, file.version)}
              </DialogDescription>
            </DialogHeader>
            {/* Pinned to the version on the card, not "whatever is current". */}
            <FilePreviewInline
              key={file.id}
              fileId={file.id}
              fileName={file.name}
              version={file.version}
            />
            <DialogFooter>
              <Link href={file.href} className={buttonVariants({ variant: "outline", size: "sm" })}>
                <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                Open in Vault
              </Link>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
