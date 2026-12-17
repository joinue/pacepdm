"use client";

import type * as React from "react";
import { cn } from "@/lib/utils";

/**
 * "On this page": an article's sections, each a jump to its heading.
 *
 * A jump replaces the address instead of pushing it, so Back leaves the
 * article instead of stepping through every section the reader jumped to.
 * The address still carries the section, so copying it shares the exact spot.
 */
export function HelpToc({
  headings,
  className,
}: {
  headings: { id: string; text: string }[];
  className?: string;
}) {
  function jump(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    const target = document.getElementById(id);
    // A modified click (new tab) and a missing target fall to the browser.
    if (!target || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    window.history.replaceState(window.history.state, "", `#${id}`);
    target.scrollIntoView({ block: "start" });
  }

  return (
    <nav aria-label="On this page" className={cn("border-l border-foreground/10 pl-4", className)}>
      <p className="text-xs font-medium text-muted-foreground">On this page</p>
      <ul className="mt-1.5">
        {headings.map((heading) => (
          <li key={heading.id}>
            <a
              href={`#${heading.id}`}
              onClick={(event) => jump(event, heading.id)}
              className="block py-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              {heading.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
