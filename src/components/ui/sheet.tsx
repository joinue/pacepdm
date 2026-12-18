"use client";

import * as React from "react";
import { Drawer as SheetPrimitive } from "@base-ui/react/drawer";

import { cn } from "@/lib/utils";
import { useCloseOnBack } from "@/hooks/use-close-on-back";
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
 * A sheet is a Base UI Drawer: it follows a finger dragging it back toward
 * the edge it came from, and closes when let go far or fast enough. Below
 * that, it springs back. The scrim fades as it goes. Esc, the scrim and the
 * close button close it as before.
 *
 * The drag moves the popup with an inline `transform` while the finger is
 * down, and leaves the distance in --drawer-swipe-movement-x/y when it is let
 * go. So the popup's resting place and its exit are `transform`s that start
 * from that distance, and the exit carries on from where the finger left it
 * instead of jumping back to the edge first.
 *
 * Only a touch drags it. A mouse drag in the content selects text, as it
 * always has. A scrolled list inside scrolls; at its edge, the sheet takes
 * over. Something with its own drag (a 3D view, a zoomed drawing) is marked
 * `data-base-ui-swipe-ignore` so the sheet leaves it alone.
 *
 * There is deliberately no swipe in from the screen edge to open one: on a
 * phone that edge already belongs to the system's back gesture.
 */

type SheetSide = "top" | "right" | "bottom" | "left";

const SWIPE_TO_CLOSE: Record<SheetSide, SheetPrimitive.Root.Props["swipeDirection"]> = {
  top: "up",
  right: "right",
  bottom: "down",
  left: "left",
};

const SheetSideContext = React.createContext<SheetSide>("right");

function Sheet({
  side = "right",
  open,
  onOpenChange,
  closeOnBack = true,
  ...props
}: Omit<SheetPrimitive.Root.Props, "swipeDirection" | "snapPoints" | "actionsRef"> & {
  /** The edge the sheet comes in from, and is swiped back toward to close. */
  side?: SheetSide;
  /**
   * Back (the button, Android's gesture, Safari's edge swipe) closes the sheet
   * instead of leaving the page (useCloseOnBack). Turn it off where the page
   * keeps its own history for what the sheet shows (the vault), or where a
   * link in the sheet both navigates and closes it (the nav menu), so the two
   * history changes cannot race.
   */
  closeOnBack?: boolean;
}) {
  const popupRef = React.useRef<HTMLDivElement>(null);
  const actionsRef = React.useRef<SheetPrimitive.Root.Actions>(null);
  const back = useCloseOnBack(closeOnBack && open === true, () => actionsRef.current?.close());
  return (
    <SheetSideContext.Provider value={side}>
      <PopupElementContext.Provider value={popupRef}>
        <SheetPrimitive.Root
          data-slot="sheet"
          swipeDirection={SWIPE_TO_CLOSE[side]}
          actionsRef={actionsRef}
          open={open === undefined ? undefined : open && !back.closing}
          onOpenChange={(next, details) => {
            guardSwipeClose(popupRef.current, next, details);
            if (details.isCanceled) return;
            if (!next && back.interceptClose(() => onOpenChange?.(next, details))) return;
            onOpenChange?.(next, details);
          }}
          {...props}
        />
      </PopupElementContext.Provider>
    </SheetSideContext.Provider>
  );
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        // Fades with the drag (--drawer-swipe-progress runs 0 to 1), and does
        // not ease behind the finger while it moves.
        "fixed inset-0 z-50 bg-black/20 opacity-[calc(1-var(--drawer-swipe-progress,0))] transition-opacity duration-420 ease-out data-swiping:duration-0 data-ending-style:opacity-0 data-ending-style:duration-260 data-starting-style:opacity-0",
        className
      )}
      {...props}
    />
  );
}

function SheetContent({
  className,
  children,
  showCloseButton = true,
  initialFocus,
  onKeyDown,
  ...props
}: SheetPrimitive.Popup.Props & {
  showCloseButton?: boolean;
}) {
  const side = React.useContext(SheetSideContext);
  const ownRef = React.useRef<HTMLDivElement>(null);
  const popupRef = React.useContext(PopupElementContext) ?? ownRef;
  const foreignGestureStop = useForeignGestureStop(popupRef);
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Viewport data-slot="sheet-viewport" className="fixed inset-0 z-50">
        <SheetPrimitive.Popup
          data-slot="sheet-content"
          data-side={side}
          ref={popupRef}
          initialFocus={initialFocus ?? (() => popupInitialFocus(popupRef.current))}
          onKeyDown={(e) => {
            onKeyDown?.(e);
            onPopupKeyDown(e);
          }}
          {...foreignGestureStop}
          className={cn(
            // The bottom edge of every side but the top stops above an on-screen
            // keyboard: the variable is set only while one is up (popup-form.ts).
            // Otherwise it stops above the home indicator, and every side keeps
            // clear of the status bar and the notch (viewportFit: "cover").
            "fixed z-50 flex flex-col gap-4 overflow-hidden rounded-sheet bg-sheet text-sm text-foreground shadow-sheet backdrop-blur-2xl backdrop-saturate-150 transition-[transform] duration-420 ease-ios data-swiping:select-none data-ending-style:duration-[calc(var(--drawer-swipe-strength,1)*260ms)]",
            "data-[side=bottom]:inset-x-2 data-[side=bottom]:bottom-[calc(var(--keyboard-inset,env(safe-area-inset-bottom))+0.5rem)] data-[side=bottom]:h-auto data-[side=bottom]:[transform:translateY(var(--drawer-swipe-movement-y,0px))] data-[side=bottom]:data-starting-style:[transform:translateY(calc(100%_+_1rem))] data-[side=bottom]:data-ending-style:[transform:translateY(calc(100%_+_1rem))]",
            "data-[side=left]:inset-y-2 data-[side=left]:top-[calc(env(safe-area-inset-top)+0.5rem)] data-[side=left]:bottom-[calc(var(--keyboard-inset,env(safe-area-inset-bottom))+0.5rem)] data-[side=left]:left-[calc(env(safe-area-inset-left)+0.5rem)] data-[side=left]:w-3/4 data-[side=left]:sm:max-w-sm data-[side=left]:[transform:translateX(var(--drawer-swipe-movement-x,0px))] data-[side=left]:data-starting-style:[transform:translateX(calc(-100%_-_1rem))] data-[side=left]:data-ending-style:[transform:translateX(calc(-100%_-_1rem))]",
            "data-[side=right]:inset-y-2 data-[side=right]:top-[calc(env(safe-area-inset-top)+0.5rem)] data-[side=right]:right-[calc(env(safe-area-inset-right)+0.5rem)] data-[side=right]:bottom-[calc(var(--keyboard-inset,env(safe-area-inset-bottom))+0.5rem)] data-[side=right]:w-[calc(100%-1rem-env(safe-area-inset-left)-env(safe-area-inset-right))] data-[side=right]:sm:max-w-sm data-[side=right]:[transform:translateX(var(--drawer-swipe-movement-x,0px))] data-[side=right]:data-starting-style:[transform:translateX(calc(100%_+_1rem))] data-[side=right]:data-ending-style:[transform:translateX(calc(100%_+_1rem))]",
            "data-[side=top]:inset-x-2 data-[side=top]:top-[calc(env(safe-area-inset-top)+0.5rem)] data-[side=top]:h-auto data-[side=top]:[transform:translateY(var(--drawer-swipe-movement-y,0px))] data-[side=top]:data-starting-style:[transform:translateY(calc(-100%_-_1rem))] data-[side=top]:data-ending-style:[transform:translateY(calc(-100%_-_1rem))]",
            className
          )}
          {...props}
        >
          <PopupBehaviour popupRef={popupRef} />
          {/* Marks the content for the drawer: a mouse drag in it selects text
              rather than moving the sheet. `contents`, so the popup's own flex
              layout still applies to the children. */}
          <SheetPrimitive.Content className="contents">{children}</SheetPrimitive.Content>
          {showCloseButton && (
            <SheetPrimitive.Close
              data-slot="sheet-close"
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
            </SheetPrimitive.Close>
          )}
        </SheetPrimitive.Popup>
      </SheetPrimitive.Viewport>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-0.5 p-5 pr-12", className)}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-5", className)}
      {...props}
    />
  );
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "font-heading text-lg leading-tight font-semibold tracking-tight text-foreground",
        className
      )}
      {...props}
    />
  );
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
