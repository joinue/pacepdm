"use client";

import { useEffect, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { MiddleTruncate } from "@/components/ui/middle-truncate";

/**
 * The full window around a 3D model, closed with the button or Esc: the 3D
 * counterpart of the PDF window. An overlay rather than the browser's
 * full-screen mode, which an iPhone allows for video only.
 *
 * Only the frame: it loads no renderer. The model goes in as `children`, or,
 * for a viewer already showing the model in the page, is moved into `bodyRef`
 * so the model is not downloaded and read a second time (file-viewer's CadView).
 */
export function CadWindowFrame({
  fileName,
  isPreliminary = false,
  preliminaryLabel,
  onClose,
  bodyRef,
  notice,
  children,
}: {
  fileName: string;
  isPreliminary?: boolean;
  /** The label stamped on a preliminary document (file-viewer's PRELIMINARY_LABEL). */
  preliminaryLabel?: string;
  onClose: () => void;
  bodyRef?: Ref<HTMLDivElement>;
  /** A line under the title about what is shown, e.g. which exported copy. */
  notice?: ReactNode;
  children?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={fileName}
      className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <div className="flex shrink-0 items-center gap-1 bg-card px-2 py-1.5 shadow-soft">
        <MiddleTruncate text={fileName} className="min-w-0 flex-1 text-sm font-medium" />
        <Button
          variant="ghost"
          size="icon-sm"
          className="pointer-coarse:size-10"
          aria-label="Close"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {isPreliminary && (
        <div className="shrink-0 bg-destructive/10 px-3 py-1 text-center text-2xs font-medium text-destructive">
          {preliminaryLabel}
        </div>
      )}
      {notice && <div className="shrink-0 bg-card px-3 py-1.5 text-xs">{notice}</div>}
      <div ref={bodyRef} className="relative min-h-0 flex-1">
        {children}
      </div>
    </div>,
    document.body
  );
}
