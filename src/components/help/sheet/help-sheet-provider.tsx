"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { helpSheetTarget, type HelpSheetTarget } from "./target";

// Help, inside the app.
//
// A help article opens in a panel over the screen the reader is on, and
// closing it leaves them where they were. There is no special link to
// remember: this provider, mounted once in the dashboard layout, hears every
// click on a link to a help ARTICLE (`/help/<category>/<slug>`, with an
// optional `#section`) and opens the panel instead of following it. So every
// such link in the app behaves one way, the ones already written and the ones
// not written yet. Outside the app (the help center, the marketing site) the
// same link is an ordinary link to the page. A link that must reach the page
// itself says `data-help-page`. docs/plans/help-center.md, Stage 2.

/** The panel's chunk: fetched on the first open, or on a hover over a help link. */
const loadHelpSheet = () => import("./help-sheet");
const HelpSheet = dynamic(() => loadHelpSheet().then((m) => m.HelpSheet), { ssr: false });

const HelpSheetContext = React.createContext<(target: HelpSheetTarget) => void>(() => {});

/** Open an article in the panel from code (the search palette does). */
export function useOpenHelpArticle() {
  return React.useContext(HelpSheetContext);
}

function isPlainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** The anchor a click landed in, when it is one this provider answers. */
function helpAnchorOf(target: EventTarget | null): HTMLAnchorElement | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target === "_blank" || anchor.hasAttribute("data-help-page")) return null;
  // The panel's own article links swap its article themselves.
  if (anchor.closest("[data-help-sheet]")) return null;
  return anchor;
}

export function HelpSheetProvider({ children }: { children: React.ReactNode }) {
  // The articles read in this sitting, the open one last: a link inside an
  // article moves forward, and the panel's back control steps out again.
  const [trail, setTrail] = React.useState<HelpSheetTarget[]>([]);
  const [open, setOpen] = React.useState(false);

  const openArticle = React.useCallback((target: HelpSheetTarget) => {
    setTrail([target]);
    setOpen(true);
  }, []);

  React.useEffect(() => {
    // Capture, on the document: ahead of React's handlers, so the link's
    // navigation is called off (`preventDefault`, which next/link honours)
    // before they run. Propagation is left alone, so a menu that closes
    // itself on a click still does.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || !isPlainClick(event)) return;
      const anchor = helpAnchorOf(event.target);
      const target = anchor && helpSheetTarget(anchor.getAttribute("href"));
      if (!target) return;
      event.preventDefault();
      openArticle(target);
    };
    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const anchor = helpAnchorOf(event.target);
      // A failed chunk load here is asked for again on the click.
      if (anchor && helpSheetTarget(anchor.getAttribute("href"))) {
        loadHelpSheet().catch(() => undefined);
      }
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerover", onPointerOver, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerover", onPointerOver, true);
    };
  }, [openArticle]);

  const current = trail[trail.length - 1];

  return (
    <HelpSheetContext.Provider value={openArticle}>
      {children}
      {current ? (
        <HelpSheet
          open={open}
          onOpenChange={setOpen}
          target={current}
          canGoBack={trail.length > 1}
          onBack={() => setTrail((t) => t.slice(0, -1))}
          onFollow={(next) => setTrail((t) => [...t, next])}
        />
      ) : null}
    </HelpSheetContext.Provider>
  );
}
