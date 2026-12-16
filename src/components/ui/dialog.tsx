"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { XIcon } from "lucide-react";
import { ConfirmDiscard, firstTextField, onPopupKeyDown } from "@/components/ui/popup-form";

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/25 backdrop-blur-sm backdrop-saturate-125 transition-opacity duration-260 ease-out data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-220",
        className
      )}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  initialFocus,
  onKeyDown,
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean;
}) {
  const popupRef = React.useRef<HTMLDivElement>(null);
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Popup
        data-slot="dialog-content"
        ref={popupRef}
        initialFocus={initialFocus ?? (() => firstTextField(popupRef.current) ?? true)}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          onPopupKeyDown(e);
        }}
        className={cn(
          // max-h + overflow-y-auto cap every dialog at the viewport so tall
          // forms (and in-flow search result lists) scroll inside the modal
          // instead of bleeding past its bottom edge. 4rem is 2rem top + 2rem
          // bottom gap so the dialog doesn't touch the viewport edges.
          // Centred with inset + auto margins rather than a transform, so the
          // transform is free for the sheet-style entrance and exit.
          "fixed inset-0 z-50 m-auto grid h-fit w-full max-w-[calc(100%-2rem)] max-h-[calc(100vh-4rem)] gap-4 overflow-y-auto rounded-sheet bg-card p-6 text-sm text-card-foreground shadow-sheet outline-none sm:max-w-sm transition-[opacity,scale,translate] duration-420 ease-spring data-starting-style:translate-y-6 data-starting-style:scale-96 data-starting-style:opacity-0 data-ending-style:translate-y-4 data-ending-style:scale-97 data-ending-style:opacity-0 data-ending-style:duration-220 data-ending-style:ease-ios",
          className
        )}
        {...props}
      >
        <ConfirmDiscard popupRef={popupRef} />
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                className="absolute top-4 right-4 bg-fill text-muted-foreground hover:bg-fill-hover hover:text-foreground"
                size="icon-sm"
              />
            }
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1.5 pr-8", className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        // Pinned to the bottom of a tall dialog, so Save never scrolls out of
        // reach. A frosted edge, not a rule, sets it apart from what scrolls.
        "sticky -bottom-6 z-10 -mx-6 -mb-6 flex flex-col-reverse gap-2 rounded-b-sheet bg-card/85 px-6 pt-3 pb-6 backdrop-blur-xl sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>Close</DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("font-heading text-lg leading-tight font-semibold tracking-tight", className)}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
