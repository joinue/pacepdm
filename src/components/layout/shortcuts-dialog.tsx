"use client";

import { useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useIsMac } from "@/hooks/use-is-mac";
import { isTypingTarget } from "@/lib/is-typing-target";

/** "mod" is ⌘ on a Mac and Ctrl elsewhere. */
type Key = "mod" | string;

type Shortcut = { keys: Key[][]; does: string };

/**
 * Every keyboard shortcut the app has, opened from the avatar menu. This
 * list is written by hand: a shortcut added or changed elsewhere (the
 * listeners in global-search, app-shell, popup-form, image-viewer, the
 * change-log composer) has to be added or changed here too.
 *
 * `keys` is a list of alternatives, each a chord: [["mod", "K"], ["/"]]
 * reads "⌘ K or /".
 */
const GROUPS: { title: string; shortcuts: Shortcut[] }[] = [
  {
    title: "Anywhere",
    shortcuts: [
      { keys: [["mod", "K"], ["/"]], does: "Search, or jump to a page" },
      { keys: [["mod", "\\"]], does: "Show or hide the sidebar" },
      { keys: [["?"]], does: "Show this list" },
    ],
  },
  {
    title: "In search",
    shortcuts: [
      { keys: [["↑"], ["↓"]], does: "Move through results" },
      { keys: [["Enter"]], does: "Open the result" },
      { keys: [["mod", "Enter"]], does: "Open the result in a new tab" },
      { keys: [["Esc"]], does: "Close search" },
    ],
  },
  {
    title: "Forms and comments",
    shortcuts: [
      { keys: [["Enter"]], does: "Save a pop-up form" },
      { keys: [["mod", "Enter"]], does: "Save or post from a text box" },
    ],
  },
  {
    title: "Image viewer",
    shortcuts: [
      { keys: [["←"], ["→"]], does: "Previous or next image" },
      { keys: [["Esc"]], does: "Close the viewer" },
    ],
  },
];

/**
 * "?" opens the list from anywhere, except while typing, where it is a
 * question mark. Shift is how "?" is typed, so only ⌘, Ctrl and Alt rule it
 * out.
 */
export function useShortcutsKey(open: () => void) {
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      e.preventDefault();
      openRef.current();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const isMac = useIsMac();
  const label = (key: Key) => (key === "mod" ? (isMac ? "⌘" : "Ctrl") : key);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Ways to get around without the mouse.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {GROUPS.map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{group.title}</h3>
              <dl className="divide-y divide-border">
                {group.shortcuts.map((s) => (
                  <div key={s.does} className="flex items-center justify-between gap-4 py-2">
                    <dt className="text-sm">{s.does}</dt>
                    <dd className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
                      {s.keys.map((chord, i) => (
                        <span key={chord.join("+")} className="flex items-center gap-1.5">
                          {i > 0 && <span>or</span>}
                          <span className="flex items-center gap-0.5">
                            {chord.map((key) => (
                              <kbd
                                key={key}
                                className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-fill px-1.5 font-sans font-medium text-foreground"
                              >
                                {label(key)}
                              </kbd>
                            ))}
                          </span>
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
