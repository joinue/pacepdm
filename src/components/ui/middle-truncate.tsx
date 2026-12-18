import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * How many characters at the end stay in view. A file keeps its extension and
 * the eight characters before it ("…bracket_revC.SLDPRT"), where the revision
 * usually is; anything else keeps its last eight ("PRT-1…5-ALT-03").
 */
export function defaultTail(text: string): number {
  const dot = text.lastIndexOf(".");
  const ext = dot > 0 ? text.length - dot : 0;
  return ext > 1 && ext <= 10 ? ext + 8 : 8;
}

/**
 * Where to cut `text`: the head (which shrinks to "…") and the tail (which
 * stays). `null` when the text is too short for a cut to help.
 */
export function splitForMiddleTruncate(
  text: string,
  tail = defaultTail(text)
): { head: string; tail: string } | null {
  if (text.length <= tail + 4) return null;
  return { head: text.slice(0, -tail), tail: text.slice(-tail) };
}

/**
 * Text that, when too long for its box, is cut in the middle instead of at the
 * end, so the part that tells two records apart stays in view. End-truncation
 * makes "GBX-HOUSING-MACHINED-LH.SLDPRT" and "…-RH.SLDPRT", or "PRT-100245-ALT-02"
 * and "-03", look identical. Use it for file names, part numbers and anything
 * else whose end is what distinguishes it.
 *
 * Copying it copies the whole text, and the full text is the tooltip unless
 * `title={false}` (when the row already carries one). The parent needs a bounded
 * width (a flex child with `min-w-0`, say) or nothing is ever cut.
 *
 *   <MiddleTruncate text={file.name} className="text-sm font-medium" />
 */
export function MiddleTruncate({
  text,
  tail,
  title,
  className,
  renderSegment = (segment) => segment,
}: {
  text: string;
  /** Characters at the end that always stay visible. See `defaultTail`. */
  tail?: number;
  /** The tooltip. Defaults to the full text; `false` for none. */
  title?: string | false;
  className?: string;
  /** Renders a slice of the text, to highlight a search term in it, say. */
  renderSegment?: (segment: string) => ReactNode;
}) {
  const tooltip = title === false ? undefined : (title ?? text);
  const split = splitForMiddleTruncate(text, tail);
  if (!split) {
    return (
      <span title={tooltip} className={cn("block min-w-0 truncate", className)}>
        {renderSegment(text)}
      </span>
    );
  }
  // The head gives way first (its shrink weight dwarfs the tail's); only once
  // it has gone entirely does the tail start to give way, with its own "…", so a
  // box narrower than the tail still never spills.
  return (
    <span title={tooltip} className={cn("flex min-w-0", className)}>
      <span className="min-w-0 shrink-1000 truncate whitespace-pre">
        {renderSegment(split.head)}
      </span>
      <span className="min-w-0 truncate whitespace-pre">{renderSegment(split.tail)}</span>
    </span>
  );
}
