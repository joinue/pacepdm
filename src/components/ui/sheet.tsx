"use client";

import * as React from "react";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { X } from "@/components/icons";
import { PopupBehaviour, onPopupKeyDown, popupInitialFocus } from "@/components/ui/popup-form";

function Sheet({ ...props }: SheetPrimitive.Root.Props) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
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
        "fixed inset-0 z-50 bg-black/20 transition-opacity duration-420 ease-out data-ending-style:opacity-0 data-ending-style:duration-260 data-starting-style:opacity-0",
        className
      )}
      {...props}
    />
  );
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  initialFocus,
  onKeyDown,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left";
  showCloseButton?: boolean;
}) {
  const popupRef = React.useRef<HTMLDivElement>(null);
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        data-side={side}
        ref={popupRef}
        initialFocus={initialFocus ?? (() => popupInitialFocus(popupRef.current))}
        onKeyDown={(e) => {
          onKeyDown?.(e);
          onPopupKeyDown(e);
        }}
        className={cn(
          // The bottom edge of every side but the top stops above an on-screen
          // keyboard: the variable is set only while one is up (popup-form.ts).
          // Otherwise it stops above the home indicator, and every side keeps
          // clear of the status bar and the notch (viewportFit: "cover").
          "fixed z-50 flex flex-col gap-4 overflow-hidden rounded-sheet bg-sheet text-sm text-foreground shadow-sheet backdrop-blur-2xl backdrop-saturate-150 transition-[translate] duration-420 ease-ios data-ending-style:duration-260 data-[side=bottom]:inset-x-2 data-[side=bottom]:bottom-[calc(var(--keyboard-inset,env(safe-area-inset-bottom))+0.5rem)] data-[side=bottom]:h-auto data-[side=bottom]:data-ending-style:translate-y-[calc(100%+1rem)] data-[side=bottom]:data-starting-style:translate-y-[calc(100%+1rem)] data-[side=left]:inset-y-2 data-[side=left]:top-[calc(env(safe-area-inset-top)+0.5rem)] data-[side=left]:bottom-[calc(var(--keyboard-inset,env(safe-area-inset-bottom))+0.5rem)] data-[side=left]:left-[calc(env(safe-area-inset-left)+0.5rem)] data-[side=left]:w-3/4 data-[side=left]:data-ending-style:-translate-x-[calc(100%+1rem)] data-[side=left]:data-starting-style:-translate-x-[calc(100%+1rem)] data-[side=right]:inset-y-2 data-[side=right]:top-[calc(env(safe-area-inset-top)+0.5rem)] data-[side=right]:right-[calc(env(safe-area-inset-right)+0.5rem)] data-[side=right]:bottom-[calc(var(--keyboard-inset,env(safe-area-inset-bottom))+0.5rem)] data-[side=right]:w-[calc(100%-1rem-env(safe-area-inset-left)-env(safe-area-inset-right))] data-[side=right]:data-ending-style:translate-x-[calc(100%+1rem)] data-[side=right]:data-starting-style:translate-x-[calc(100%+1rem)] data-[side=top]:inset-x-2 data-[side=top]:top-[calc(env(safe-area-inset-top)+0.5rem)] data-[side=top]:h-auto data-[side=top]:data-ending-style:-translate-y-[calc(100%+1rem)] data-[side=top]:data-starting-style:-translate-y-[calc(100%+1rem)] data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm",
          className
        )}
        {...props}
      >
        <PopupBehaviour popupRef={popupRef} />
        {children}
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
