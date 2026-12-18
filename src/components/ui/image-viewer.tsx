"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from "@/components/icons";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * A picture opened to the size of the window, with the others beside it one
 * arrow away.
 *
 * It is always dark, whatever the theme: a photo is judged against black.
 * The popup carries the `dark` class, so the buttons inside are the app's own
 * and take their dark colours.
 *
 * Zooming is what it is for. People attach a photo of a part or a screenshot
 * of a drawing and someone else needs to read a dimension off it: the wheel
 * and a double click zoom about the pointer, a drag moves the picture, and on
 * a touch screen it is a pinch, a double tap and one finger. The touch
 * handling came from the viewer in Joinue, where it had already met iOS.
 *
 * Controlled: the page holds which picture is open, so a tile can open it and
 * the arrows can move it. `null` is closed.
 */

export interface ViewerImage {
  id: string;
  /** The picture at the size worth zooming into. */
  src: string;
  /** A smaller copy the page has already drawn, shown until `src` arrives. */
  placeholderSrc?: string;
  /** What it is called. Read out, and shown above the picture. */
  name: string;
  /** Where the file itself can be downloaded from. */
  downloadHref?: string;
}

const MAX_SCALE = 5;
const STEP = 1.5;

interface Transform {
  scale: number;
  x: number;
  y: number;
}
const FIT: Transform = { scale: 1, x: 0, y: 0 };

/** What a control stands on, so it reads over any photo. */
const PILL = "rounded-full bg-card/80 p-1 shadow-md backdrop-blur-md";

export function ImageViewer({
  images,
  activeId,
  onActiveChange,
  enlargeFrom = 960,
  actions,
}: {
  images: readonly ViewerImage[];
  /** The picture that is open, or null when the viewer is closed. */
  activeId: string | null;
  onActiveChange: (id: string | null) => void;
  /**
   * A picture whose longest side is under this many pixels is shown at its
   * own size; anything larger fills the window. The default is the size the
   * app's smaller copies are made at, so a copy and the picture it stands in
   * for are laid out the same and nothing moves when one replaces the other.
   */
  enlargeFrom?: number;
  /** Buttons in the header beside Download, for what the page can do next. */
  actions?: React.ReactNode;
}) {
  // The picture stays through the closing fade, after `activeId` has gone.
  const [last, setLast] = React.useState(activeId);
  if (activeId !== null && activeId !== last) setLast(activeId);

  const index = Math.max(
    0,
    images.findIndex((image) => image.id === (activeId ?? last))
  );
  const image = images[index] as ViewerImage | undefined;
  const earlier = images[index - 1];
  const later = images[index + 1];
  const close = () => onActiveChange(null);
  const open = activeId !== null && image !== undefined;

  // The arrow keys are listened for at the window, not on the popup: the
  // arrow that was just pressed is gone at either end, and focus with it.
  // In the capture phase, because the dialog keeps key presses to itself.
  const turn = React.useRef({ earlier, later, onActiveChange });
  React.useEffect(() => {
    turn.current = { earlier, later, onActiveChange };
  });
  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const { earlier, later, onActiveChange } = turn.current;
      if (e.key === "ArrowLeft" && earlier) onActiveChange(earlier.id);
      if (e.key === "ArrowRight" && later) onActiveChange(later.id);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          data-slot="image-viewer-backdrop"
          // Blurred as well as dark: the page behind is words, and words
          // showing through a photo are read.
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xl transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0"
        />
        <DialogPrimitive.Popup
          data-slot="image-viewer"
          className="dark fixed inset-0 z-50 flex flex-col text-foreground outline-none transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0"
        >
          {image && (
            <>
              <header className="flex shrink-0 items-center gap-3 px-3 py-2 sm:px-4">
                <div className="min-w-0 flex-1">
                  <DialogPrimitive.Title className="truncate text-sm font-medium">
                    {image.name}
                  </DialogPrimitive.Title>
                  {images.length > 1 && (
                    <p className="text-xs text-muted-foreground" aria-live="polite">
                      {index + 1} of {images.length}
                    </p>
                  )}
                </div>
                {actions}
                {image.downloadHref && (
                  <a
                    href={image.downloadHref}
                    aria-label={`Download ${image.name}`}
                    title="Download the file"
                    className={buttonVariants({ variant: "ghost", size: "icon-lg" })}
                  >
                    <Download className="size-4" />
                  </a>
                )}
                <DialogPrimitive.Close
                  render={
                    <Button variant="ghost" size="icon-lg" aria-label="Close" title="Close" />
                  }
                >
                  <X />
                </DialogPrimitive.Close>
              </header>

              <div className="relative min-h-0 flex-1">
                <ZoomStage
                  key={image.id}
                  image={image}
                  enlargeFrom={enlargeFrom}
                  onDismiss={close}
                  onSwipe={(step) => {
                    const next = step > 0 ? later : earlier;
                    if (next) onActiveChange(next.id);
                  }}
                />
                {earlier && (
                  <div className={cn(PILL, "absolute top-1/2 left-3 -translate-y-1/2")}>
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      aria-label="Previous picture"
                      onClick={() => onActiveChange(earlier.id)}
                    >
                      <ChevronLeft />
                    </Button>
                  </div>
                )}
                {later && (
                  <div className={cn(PILL, "absolute top-1/2 right-3 -translate-y-1/2")}>
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      aria-label="Next picture"
                      onClick={() => onActiveChange(later.id)}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** How large a picture is drawn inside a box before any zoom. */
export function drawnSize(
  box: { width: number; height: number },
  natural: { width: number; height: number } | null,
  enlargeFrom: number
): { width: number; height: number } {
  if (!natural || natural.width === 0 || natural.height === 0) return box;
  const fit = Math.min(box.width / natural.width, box.height / natural.height);
  const small = Math.max(natural.width, natural.height) < enlargeFrom;
  const ratio = small ? Math.min(1, fit) : fit;
  return { width: natural.width * ratio, height: natural.height * ratio };
}

/**
 * Keep a zoomed picture from being dragged off the box: it can move only as
 * far as it overflows, so at fit it sits still in the middle.
 */
export function clampTransform(
  next: Transform,
  box: { width: number; height: number },
  drawn: { width: number; height: number }
): Transform {
  const scale = Math.max(1, Math.min(MAX_SCALE, next.scale));
  const maxX = Math.max(0, (drawn.width * scale - box.width) / 2);
  const maxY = Math.max(0, (drawn.height * scale - box.height) / 2);
  return {
    scale,
    // `+ 0`: a limit of zero would otherwise hand back -0.
    x: Math.max(-maxX, Math.min(maxX, next.x)) + 0,
    y: Math.max(-maxY, Math.min(maxY, next.y)) + 0,
  };
}

/**
 * Zoom to `scale`, keeping the point under the pointer where it is. `point`
 * is measured from the middle of the box, which is where the picture is
 * scaled from.
 */
export function zoomAbout(from: Transform, scale: number, point: { x: number; y: number }) {
  const to = Math.max(1, Math.min(MAX_SCALE, scale));
  const ratio = to / from.scale;
  return {
    scale: to,
    x: point.x - (point.x - from.x) * ratio,
    y: point.y - (point.y - from.y) * ratio,
  };
}

function ZoomStage({
  image,
  enlargeFrom,
  onDismiss,
  onSwipe,
}: {
  image: ViewerImage;
  enlargeFrom: number;
  onDismiss: () => void;
  /** A one-finger sideways flick at fit: +1 for the next picture, -1 for the one before. */
  onSwipe: (step: 1 | -1) => void;
}) {
  const boxRef = React.useRef<HTMLDivElement>(null);
  const [t, setTState] = React.useState<Transform>(FIT);
  const tRef = React.useRef<Transform>(FIT);
  const [natural, setNatural] = React.useState<{ width: number; height: number } | null>(null);
  const naturalRef = React.useRef(natural);
  const [fullReady, setFullReady] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);

  // The newest of each, for the listeners below, which are attached once.
  const latest = React.useRef({ onDismiss, onSwipe, enlargeFrom });
  React.useEffect(() => {
    latest.current = { onDismiss, onSwipe, enlargeFrom };
    naturalRef.current = natural;
  });

  const geometry = React.useCallback(() => {
    const rect = boxRef.current?.getBoundingClientRect();
    const box = { width: rect?.width ?? 0, height: rect?.height ?? 0 };
    return {
      box,
      drawn: drawnSize(box, naturalRef.current, latest.current.enlargeFrom),
      left: rect?.left ?? 0,
      top: rect?.top ?? 0,
    };
  }, []);

  const apply = React.useCallback(
    (next: Transform) => {
      const { box, drawn } = geometry();
      const clamped = clampTransform(next, box, drawn);
      tRef.current = clamped;
      setTState(clamped);
    },
    [geometry]
  );

  /** Zoom by a factor about the middle: what the buttons do. */
  const zoomBy = (factor: number) =>
    apply(zoomAbout(tRef.current, tRef.current.scale * factor, { x: 0, y: 0 }));

  React.useEffect(() => {
    const el = boxRef.current;
    if (!el) return;

    /** A point on the screen, measured from the middle of the box. */
    const fromCentre = (clientX: number, clientY: number) => {
      const { box, left, top } = geometry();
      return { x: clientX - left - box.width / 2, y: clientY - top - box.height / 2 };
    };
    /** Whether a point on the screen is on the picture as drawn at fit. */
    const onPicture = (clientX: number, clientY: number) => {
      const { drawn } = geometry();
      const p = fromCentre(clientX, clientY);
      return Math.abs(p.x) <= drawn.width / 2 && Math.abs(p.y) <= drawn.height / 2;
    };

    // ── Mouse: wheel to zoom, drag to move, double click to toggle ─────────
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // A wheel reports lines in Firefox and pixels elsewhere; a pinch on a
      // trackpad arrives as a wheel with Ctrl held and much smaller steps.
      const delta = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      const scale = tRef.current.scale * Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015));
      apply(zoomAbout(tRef.current, scale, fromCentre(e.clientX, e.clientY)));
    };
    const drag = { on: false, moved: false, startX: 0, startY: 0, startTx: 0, startTy: 0 };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      drag.moved = false;
      if (tRef.current.scale <= 1) return;
      drag.on = true;
      drag.startX = e.clientX;
      drag.startY = e.clientY;
      drag.startTx = tRef.current.x;
      drag.startTy = tRef.current.y;
      el.setPointerCapture?.(e.pointerId);
      setDragging(true);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!drag.on) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      apply({ scale: tRef.current.scale, x: drag.startTx + dx, y: drag.startTy + dy });
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!drag.on) return;
      drag.on = false;
      el.releasePointerCapture?.(e.pointerId);
      setDragging(false);
    };
    const onClick = (e: MouseEvent) => {
      // The end of a drag is not a click, and a zoomed picture is not left
      // by a stray one: only the empty space around a picture at fit closes.
      if (drag.moved || tRef.current.scale > 1) return;
      if (e.target instanceof Element && e.target.closest("button, a")) return;
      if (!onPicture(e.clientX, e.clientY)) latest.current.onDismiss();
    };
    const onDoubleClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("button, a")) return;
      apply(
        tRef.current.scale > 1
          ? FIT
          : zoomAbout(tRef.current, 2.5, fromCentre(e.clientX, e.clientY))
      );
    };

    // ── Touch: pinch, double tap, one finger to move (from Joinue) ─────────
    // iOS Safari's own gesture events (with `scale`) are far more reliable
    // than two-touch tracking; fall back to touches elsewhere.
    const hasGesture = "ongesturestart" in window;
    const g = {
      mode: "none" as "none" | "pinch" | "pan" | "swipe",
      startDist: 0,
      startScale: 1,
      startX: 0,
      startY: 0,
      startTx: 0,
      startTy: 0,
      lastX: 0,
      lastY: 0,
      lastTap: 0,
    };
    const dist = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

    type GestureLike = Event & { scale: number };
    const onGestureStart = (e: Event) => {
      g.startScale = tRef.current.scale;
      e.preventDefault();
    };
    const onGestureChange = (e: Event) => {
      apply({ ...tRef.current, scale: g.startScale * (e as GestureLike).scale });
      e.preventDefault();
    };
    const onGestureEnd = (e: Event) => e.preventDefault();

    const onTouchStart = (e: TouchEvent) => {
      if (e.target instanceof Element && e.target.closest("button, a")) return;
      if (e.touches.length === 2) {
        if (hasGesture) return;
        g.mode = "pinch";
        g.startDist = dist(e.touches[0], e.touches[1]);
        g.startScale = tRef.current.scale;
        e.preventDefault();
        return;
      }
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (e.timeStamp - g.lastTap < 300) {
        // Double tap: between fit and 2.5x, about the finger.
        apply(
          tRef.current.scale > 1
            ? FIT
            : zoomAbout(tRef.current, 2.5, fromCentre(touch.clientX, touch.clientY))
        );
        g.lastTap = 0;
        g.mode = "none";
        e.preventDefault();
        return;
      }
      g.lastTap = e.timeStamp;
      g.startX = g.lastX = touch.clientX;
      g.startY = g.lastY = touch.clientY;
      g.startTx = tRef.current.x;
      g.startTy = tRef.current.y;
      // Zoomed, a finger moves the picture; at fit, it may be turning the page.
      g.mode = tRef.current.scale > 1 ? "pan" : "swipe";
      if (g.mode === "pan") e.preventDefault();
    };
    const onTouchMove = (e: TouchEvent) => {
      if (g.mode === "pinch" && !hasGesture && e.touches.length === 2) {
        const scale = g.startScale * (dist(e.touches[0], e.touches[1]) / g.startDist);
        apply({ ...tRef.current, scale });
        e.preventDefault();
      } else if (g.mode === "pan" && e.touches.length === 1) {
        apply({
          scale: tRef.current.scale,
          x: g.startTx + (e.touches[0].clientX - g.startX),
          y: g.startTy + (e.touches[0].clientY - g.startY),
        });
        e.preventDefault();
      } else if (g.mode === "swipe" && e.touches.length === 1) {
        g.lastX = e.touches[0].clientX;
        g.lastY = e.touches[0].clientY;
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 0) {
        if (g.mode === "swipe") {
          const dx = g.lastX - g.startX;
          const dy = g.lastY - g.startY;
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            latest.current.onSwipe(dx < 0 ? 1 : -1);
            g.lastTap = 0;
          }
        }
        g.mode = "none";
      } else if (g.mode === "pinch" && e.touches.length === 1) {
        // One finger left down after a pinch carries on as a move.
        g.mode = tRef.current.scale > 1 ? "pan" : "none";
        g.startX = e.touches[0].clientX;
        g.startY = e.touches[0].clientY;
        g.startTx = tRef.current.x;
        g.startTy = tRef.current.y;
      }
    };

    // The typed overload lacks WebKit's gesture events.
    const add = el.addEventListener.bind(el) as (
      type: string,
      listener: (e: Event) => void,
      options?: AddEventListenerOptions
    ) => void;
    const remove = el.removeEventListener.bind(el) as (
      type: string,
      listener: (e: Event) => void
    ) => void;
    const listeners: [string, (e: never) => void][] = [
      ["wheel", onWheel],
      ["pointerdown", onPointerDown],
      ["pointermove", onPointerMove],
      ["pointerup", onPointerUp],
      ["pointercancel", onPointerUp],
      ["click", onClick],
      ["dblclick", onDoubleClick],
      ["touchstart", onTouchStart],
      ["touchmove", onTouchMove],
      ["touchend", onTouchEnd],
      ["touchcancel", onTouchEnd],
      ...(hasGesture
        ? ([
            ["gesturestart", onGestureStart],
            ["gesturechange", onGestureChange],
            ["gestureend", onGestureEnd],
          ] as [string, (e: never) => void][])
        : []),
    ];
    // Not passive: the wheel must not scroll the page behind, and a pinch
    // must not zoom the whole page.
    for (const [type, listener] of listeners) {
      add(type, listener as (e: Event) => void, { passive: false });
    }
    return () => {
      for (const [type, listener] of listeners) remove(type, listener as (e: Event) => void);
    };
  }, [apply, geometry]);

  const measure = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: width, naturalHeight: height } = e.currentTarget;
    if (width > 0 && height > 0) setNatural((known) => known ?? { width, height });
  };

  const zoomed = t.scale > 1;
  const small = natural !== null && Math.max(natural.width, natural.height) < enlargeFrom;
  const sizing = small ? "max-h-full max-w-full" : "size-full object-contain";
  const showPlaceholder = !!image.placeholderSrc && !fullReady;

  return (
    <div className="absolute inset-0 flex flex-col">
      <div
        ref={boxRef}
        data-slot="image-viewer-stage"
        className={cn(
          "relative min-h-0 flex-1 touch-none overflow-hidden select-none",
          zoomed && (dragging ? "cursor-grabbing" : "cursor-grab")
        )}
      >
        <div
          className={cn(
            "absolute inset-0 flex items-center justify-center will-change-transform",
            !zoomed && "transition-transform duration-200 ease-ios"
          )}
          style={{ transform: `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.scale})` }}
        >
          {showPlaceholder && (
            // eslint-disable-next-line @next/next/no-img-element -- an authenticated route, already in the browser's cache
            <img
              src={image.placeholderSrc}
              alt=""
              aria-hidden
              draggable={false}
              onLoad={measure}
              // Held back until its size is known, so a small screenshot is
              // never drawn stretched for a frame.
              className={cn("absolute inset-0 m-auto", sizing, natural === null && "opacity-0")}
            />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- an authenticated route the optimizer cannot fetch */}
          <img
            src={image.src}
            alt={image.name}
            draggable={false}
            onLoad={(e) => {
              measure(e);
              setFullReady(true);
            }}
            onError={() => setFailed(true)}
            className={cn("relative", sizing, !fullReady && "opacity-0")}
          />
        </div>

        {!fullReady && !failed && natural === null && (
          <Loader2
            aria-hidden
            className="absolute inset-0 m-auto size-6 animate-spin text-muted-foreground"
          />
        )}
        {failed && !showPlaceholder && (
          <p role="status" className="absolute inset-0 m-auto h-fit text-center text-sm">
            This picture could not be shown.
          </p>
        )}
      </div>

      {/* A wheel is the way in with a mouse, but not everyone has one that
          scrolls, and a keyboard has none: the buttons are never the only way
          and never missing. They sit under the picture, not on it, so nothing
          at its foot is covered. On a touch screen the pinch is enough. */}
      <div className="hidden shrink-0 justify-center py-2 pointer-fine:flex">
        <div className={cn(PILL, "flex items-center gap-1")}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom out"
            disabled={!zoomed}
            onClick={() => zoomBy(1 / STEP)}
          >
            <ZoomOut />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="min-w-14 tabular-nums"
            aria-label={`Zoom ${Math.round(t.scale * 100)}%. Back to fit`}
            disabled={!zoomed}
            onClick={() => apply(FIT)}
          >
            {Math.round(t.scale * 100)}%
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Zoom in"
            disabled={t.scale >= MAX_SCALE}
            onClick={() => zoomBy(STEP)}
          >
            <ZoomIn />
          </Button>
        </div>
      </div>
    </div>
  );
}
