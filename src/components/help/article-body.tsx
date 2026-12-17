import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { HELP_LINK_RE, slugifyHeading } from "@/lib/help/blocks";
import { helpShotSize, helpShotSrc } from "@/lib/help/shots";
import type { HelpBlock } from "@/lib/help/types";

// Renders an article's typed blocks. One renderer for the help page and (in
// Stage 2) the in-app help sheet, so the two cannot drift. Inline
// `[label](href)` links are the only rich syntax, and where a link goes is the
// one thing a caller may change (`renderLink`): in the sheet a help link
// swaps the article in place instead of leaving the screen.

export const HELP_INLINE_LINK =
  "font-medium text-primary underline decoration-current/40 underline-offset-2 hover:decoration-current";

export type HelpLinkRenderer = (link: { href: string; label: string }) => React.ReactNode;

const pageLink: HelpLinkRenderer = ({ href, label }) =>
  href.startsWith("/") ? (
    <Link href={href} className={HELP_INLINE_LINK}>
      {label}
    </Link>
  ) : (
    <a href={href} className={HELP_INLINE_LINK}>
      {label}
    </a>
  );

function renderInline(text: string, renderLink: HelpLinkRenderer): React.ReactNode {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(HELP_LINK_RE)) {
    const [full, label, href] = match;
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    parts.push(
      <React.Fragment key={`${index}-${href}`}>{renderLink({ href, label })}</React.Fragment>
    );
    last = index + full.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length === 1 ? parts[0] : parts;
}

export function HelpArticleBody({
  blocks,
  renderLink = pageLink,
  anchors = true,
}: {
  blocks: HelpBlock[];
  renderLink?: HelpLinkRenderer;
  /** Give each heading its `id`, so `#section` lands on it. Off where the body
   * sits over another page (the sheet), so its ids cannot collide with that
   * page's; there a section is found by `data-help-section`. */
  anchors?: boolean;
}) {
  const inline = (text: string) => renderInline(text, renderLink);
  return (
    <div className="space-y-5">
      {blocks.map((block, i) => {
        switch (block.type) {
          case "h2": {
            const id = slugifyHeading(block.text);
            return (
              <h2
                key={i}
                id={anchors ? id : undefined}
                data-help-section={id}
                className="scroll-mt-24 pt-5 text-xl font-semibold tracking-tight text-foreground"
              >
                {block.text}
              </h2>
            );
          }
          case "p":
            return (
              <p key={i} className="leading-relaxed text-muted-foreground">
                {inline(block.text)}
              </p>
            );
          case "steps":
            return (
              <ol key={i}>
                {block.items.map((item, j) => (
                  <li key={j} className="relative flex gap-4 pb-4 last:pb-0">
                    {j < block.items.length - 1 ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-8 bottom-1 left-3 w-px bg-border"
                      />
                    ) : null}
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-background font-mono text-xs text-foreground tabular-nums">
                      {j + 1}
                    </span>
                    <span className="pt-px leading-relaxed text-muted-foreground">
                      {inline(item)}
                    </span>
                  </li>
                ))}
              </ol>
            );
          case "list":
            return (
              <ul key={i} className="space-y-2.5">
                {block.items.map((item, j) => (
                  <li key={j} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-3 h-px w-2.5 shrink-0 bg-foreground/40"
                    />
                    <span className="leading-relaxed text-muted-foreground">{inline(item)}</span>
                  </li>
                ))}
              </ul>
            );
          case "note":
            return (
              <div
                key={i}
                className="border-l-2 border-primary bg-primary/5 py-3 pr-4 pl-4 text-sm leading-relaxed text-foreground"
              >
                {inline(block.text)}
              </div>
            );
          case "image": {
            // shots.test.ts fails on a picture with no recorded size, so a
            // missing one here is a picture taken out after the build.
            const size = helpShotSize(block.shot);
            if (!size) return null;
            return (
              <figure key={i} className="py-2">
                <Image
                  src={helpShotSrc(block.shot)}
                  alt={block.alt}
                  width={size.width}
                  height={size.height}
                  sizes="(min-width: 1024px) 42rem, 100vw"
                  className="h-auto w-full rounded-lg border border-border bg-muted"
                />
                {block.caption ? (
                  <figcaption className="mt-2.5 text-sm text-muted-foreground">
                    {inline(block.caption)}
                  </figcaption>
                ) : null}
              </figure>
            );
          }
        }
      })}
    </div>
  );
}
