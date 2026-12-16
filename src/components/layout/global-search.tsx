"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Search } from "lucide-react";
import { useTenantUser } from "@/components/providers/tenant-provider";
import { anchoredBox, type AnchoredBox } from "@/lib/search/anchored-box";

/**
 * The header's search affordance and the ⌘K palette behind it.
 *
 * The palette (cmdk, its ranking, recents) loads apart from the header, which
 * every dashboard page renders. It mounts closed once the browser is idle, or
 * on the first open if that comes sooner, and a hover or focus on the pill
 * fetches its code ahead of the click. It stays mounted, so the first open is
 * a state change rather than a load, and every close can animate.
 */
const loadPalette = () => import("./search-palette");
const SearchPalette = dynamic(() => loadPalette().then((m) => m.SearchPalette), { ssr: false });

/** A pill with no box (hidden below `sm`) cannot be grown from. */
function measure(el: HTMLElement | null): AnchoredBox | null {
  if (!el || el.getClientRects().length === 0) return null;
  return anchoredBox(el.getBoundingClientRect(), document.documentElement.clientWidth);
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function GlobalSearch() {
  const user = useTenantUser();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [box, setBox] = useState<AnchoredBox | null>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const openPalette = useCallback(() => {
    // Measured on the way in only, so a closing palette keeps its geometry
    // through the shrink back into the pill.
    setBox(measure(pillRef.current));
    setMounted(true);
    setOpen(true);
  }, []);

  // Mount the palette, closed, once the page has had its turn.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => setMounted(true));
    return () => cancel(id);
  }, []);

  // ⌘K / Ctrl+K toggles from anywhere; "/" opens when not typing.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        e.stopPropagation();
        if (openRef.current) setOpen(false);
        else openPalette();
        return;
      }
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !openRef.current &&
        !isTypingTarget(e.target)
      ) {
        e.preventDefault();
        openPalette();
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [openPalette]);

  // Keep the panel on the pill while the window resizes under it.
  useEffect(() => {
    if (!open) return;
    const onResize = () => setBox(measure(pillRef.current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  const warm = () => void loadPalette();

  return (
    <>
      <button
        ref={pillRef}
        type="button"
        onClick={openPalette}
        onPointerEnter={warm}
        onFocus={warm}
        aria-label="Search"
        aria-keyshortcuts="Meta+K Control+K /"
        className="hidden sm:flex items-center gap-2 h-7 pl-2.5 pr-2 rounded-full bg-fill text-muted-foreground text-xs hover:bg-fill-hover hover:text-foreground transition-colors duration-160 cursor-pointer"
      >
        <Search className="w-3 h-3" aria-hidden />
        <span>Search...</span>
        <kbd className="pointer-events-none ml-1 inline-flex h-4.5 items-center gap-0.5 rounded bg-card/80 px-1 font-mono text-3xs font-medium text-muted-foreground/70">
          <span className="text-2xs">⌘</span>K
        </kbd>
      </button>

      <button
        type="button"
        onClick={openPalette}
        onPointerEnter={warm}
        aria-label="Search"
        className="sm:hidden flex items-center justify-center h-7 w-7 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
      >
        <Search className="w-3.5 h-3.5" aria-hidden />
      </button>

      {mounted ? (
        <SearchPalette open={open} onOpenChange={setOpen} box={box} identity={user.id} />
      ) : null}
    </>
  );
}
