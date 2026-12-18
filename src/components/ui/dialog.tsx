"use client";

import * as React from "react";
import { Drawer as DialogPrimitive } from "@base-ui/react/drawer";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { X } from "@/components/icons";
import {
  PopupBehaviour,
  PopupElementContext,
  guardSwipeClose,
  onPopupKeyDown,
  popupInitialFocus,
  useForeignGestureStop,
} from "@/components/ui/popup-form";

/*
 * A dialog is a Base UI Drawer that swipes down to close. On a phone it is a
 * sheet risen from the bottom edge, and a finger pulls it back down: it
 * follows, the scrim fades, and let go far or fast enough it closes, short of
 * that it springs back. From sm up it is the centred card, which a touch drag
 * down also closes. A mouse drag in it selects text, as before.
 *
 * A tall dialog scrolls inside itself; the pull only takes over once it is
 * scrolled to the top, as on iOS. Typed input is not thrown away by a swipe
 * without asking (guardSwipeClose).
 *
 * The drag moves the popup with an inline `transform` and leaves the distance
 * in --drawer-swipe-movement-y when let go, so the popup rests at, and leaves
 * from, a `transform` that starts there. See sheet.tsx, which works the same
 * way.
 */

function Dialog({
  onOpenChange,
  ...props
}: Omit<DialogPrimitive.Root.Props, "swipeDirection" | "snapPoints">) {
  const popupRef = React.useRef<HTMLDivElement>(null);
  return (
    <PopupElementContext.Provider value={popupRef}>
      <DialogPrimitive.Root
        data-slot="dialog"
        swipeDirection="down"
        onOpenChange={(open, details) => {
          guardSwipeClose(popupRef.current, open, details);
          if (!details.isCanceled) onOpenChange?.(open, details);
        }}
        {...props}
      />
    </PopupElementContext.Provider>
  );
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
        // Fades with the pull (--drawer-swipe-progress runs 0 to 1), and does
        // not ease behind the finger while it moves.
        "fixed inset-0 isolate z-50 bg-black/25 opacity-[calc(1-var(--drawer-swipe-progress,0))] backdrop-blur-sm backdrop-saturate-125 transition-opacity duration-260 ease-out data-swiping:duration-0 data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-220",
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
  const ownRef = React.useRef<HTMLDivElement>(null);
  const popupRef = React.useContext(PopupElementContext) ?? ownRef;
  const foreignGestureStop = useForeignGestureStop(popupRef);
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Viewport data-slot="dialog-viewport" className="fixed inset-0 z-50">
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          ref={popupRef}
          initialFocus={initialFocus ?? (() => popupInitialFocus(popupRef.current))}
          onKeyDown={(e) => {
            onKeyDown?.(e);
            onPopupKeyDown(e);
          }}
          {...foreignGestureStop}
          className={cn(
            // On a phone a dialog is a sheet: it rises from the bottom edge, as
            // wide as the screen, with its buttons where a thumb reaches. It is
            // placed by its insets, not a width, so a max-width passed in from a
            // call site cannot push it off the screen.
            //
            // max-h + overflow-y-auto cap every dialog at what can be seen, so a
            // tall form scrolls inside the dialog instead of running past its
            // edge. dvh, not vh: a phone's vh includes the strip under its
            // toolbars. The two variables are set only while an on-screen
            // keyboard is up (popup-form.ts); 4rem is the gap left around it.
            // With no keyboard up it sits above the home indicator, and the cap
            // leaves room for the status bar too (viewportFit: "cover").
            // scroll-pb keeps a field that takes focus clear of the pinned footer.
            // grid-cols-1 holds the content to the dialog's width: without it a
            // long link or a table widens the column and the dialog scrolls
            // sideways.
            "fixed inset-x-2 bottom-[calc(var(--keyboard-inset,env(safe-area-inset-bottom))+0.5rem)] z-50 grid grid-cols-1 max-h-[calc(var(--visible-height,100dvh)-4rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] scroll-pb-24 gap-4 overflow-y-auto overscroll-contain rounded-sheet bg-card p-5 text-sm text-card-foreground shadow-sheet outline-none transition-[opacity,scale,translate,transform] duration-420 ease-ios data-swiping:select-none [transform:translateY(var(--drawer-swipe-movement-y,0px))] data-starting-style:[transform:translateY(calc(100%_+_1rem))] data-ending-style:[transform:translateY(calc(100%_+_1rem))] data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*260ms)]",
            // From sm up, the centred card. Centred with inset + auto margins
            // rather than a transform, so the transform is free for the pull
            // and the translate and scale for the entrance and exit. It does
            // not slide off the bottom: it pops in and fades out from wherever
            // a pull left it.
            "sm:inset-0 sm:bottom-[var(--keyboard-inset,0rem)] sm:m-auto sm:h-fit sm:w-full sm:max-w-sm sm:p-6 sm:ease-spring sm:data-starting-style:[transform:translateY(var(--drawer-swipe-movement-y,0px))] sm:data-starting-style:translate-y-6 sm:data-starting-style:scale-96 sm:data-starting-style:opacity-0 sm:data-ending-style:[transform:translateY(var(--drawer-swipe-movement-y,0px))] sm:data-ending-style:translate-y-4 sm:data-ending-style:scale-97 sm:data-ending-style:opacity-0 sm:data-ending-style:duration-220 sm:data-ending-style:ease-ios",
            className
          )}
          {...props}
        >
          <PopupBehaviour popupRef={popupRef} />
          {/* Marks the content for the drawer: a mouse drag in it selects text
              rather than moving the dialog. `contents`, so the popup's own grid
              still lays out the children and the footer still sticks. */}
          <DialogPrimitive.Content className="contents">{children}</DialogPrimitive.Content>
          {showCloseButton && (
            <DialogPrimitive.Close
              data-slot="dialog-close"
              render={
                <Button
                  variant="ghost"
                  className="absolute top-4 right-4 bg-fill text-muted-foreground hover:bg-fill-hover hover:text-foreground pointer-coarse:size-9"
                  size="icon-sm"
                />
              }
            >
              <X />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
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
        // On a phone the buttons share the row at a height a thumb can hit,
        // and wrap, main button on top, when their labels do not fit.
        "sticky -bottom-5 z-10 -mx-5 -mb-5 flex flex-wrap-reverse gap-2 rounded-b-sheet bg-card/85 px-5 pt-3 pb-5 backdrop-blur-xl *:min-h-10 *:flex-1 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:flex-nowrap sm:justify-end sm:px-6 sm:pb-6 sm:*:min-h-auto sm:*:flex-initial",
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
      // `wrap-anywhere`: titles name records ("Delete BRKT-PLATE_WELDMENT…?"),
      // and a name with no spaces would otherwise push the dialog sideways.
      className={cn(
        "font-heading text-lg leading-tight font-semibold tracking-tight wrap-anywhere",
        className
      )}
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground wrap-anywhere *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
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
