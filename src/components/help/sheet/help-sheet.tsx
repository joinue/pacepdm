"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage } from "@/lib/api-client";
import type { HelpArticlePayload } from "@/lib/help/types";
import { helpArticleUrl } from "@/lib/help/urls";
import { HELP_INLINE_LINK, HelpArticleBody, type HelpLinkRenderer } from "../article-body";
import { HelpFeedback } from "../help-feedback";
import { helpSheetPageHref, helpSheetTarget, type HelpSheetTarget } from "./target";

// The in-app help panel: one article, drawn by the same renderer as its page,
// over whatever screen the reader was on. Opened by `HelpSheetProvider`.

function isPlainClick(event: React.MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function HelpSheet({
  open,
  onOpenChange,
  target,
  canGoBack,
  onBack,
  onFollow,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: HelpSheetTarget;
  /** Whether an article was read before this one in the same sitting. */
  canGoBack: boolean;
  onBack: () => void;
  /** A link inside the article named another one. */
  onFollow: (next: HelpSheetTarget) => void;
}) {
  // A static file per article (`/api/help/articles/...`), cached by the browser.
  const { data, error, refetch } = useFetch<HelpArticlePayload>(helpArticleUrl(target.article), {
    enabled: open,
  });
  const article = data?.ref === target.article ? data : null;

  // Land on the section the link named, else at the top: the panel keeps its
  // scroll when a link inside it swaps the article.
  const bodyRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const body = bodyRef.current;
    if (!open || !body || !article) return;
    const heading = target.section
      ? body.querySelector(`[data-help-section="${CSS.escape(target.section)}"]`)
      : null;
    if (heading) heading.scrollIntoView({ block: "start" });
    else body.scrollTop = 0;
  }, [open, article, target.section]);

  const renderLink: HelpLinkRenderer = ({ href, label }) => {
    const next = helpSheetTarget(href);
    if (next) {
      return (
        <a
          href={href}
          className={HELP_INLINE_LINK}
          onClick={(event) => {
            if (!isPlainClick(event)) return;
            event.preventDefault();
            onFollow(next);
          }}
        >
          {label}
        </a>
      );
    }
    return (
      <a
        href={href}
        className={HELP_INLINE_LINK}
        target={href.startsWith("mailto:") ? undefined : "_blank"}
        rel="noreferrer"
      >
        {label}
      </a>
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* An article is prose: wider than a form panel, narrower than a table. */}
      <SheetContent side="right" className="gap-0 sm:max-w-lg!" data-help-sheet="">
        <div className="flex items-start gap-1 p-5 pr-14">
          {canGoBack ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Back to the last article"
              className="-ml-2 shrink-0"
              onClick={onBack}
            >
              <ChevronLeft className="size-4" />
            </Button>
          ) : null}
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              {article ? `Help · ${article.category.title}` : "Help"}
            </p>
            <SheetTitle className="mt-1 text-xl text-balance">
              {article?.title ?? (error ? "The article did not load" : "Loading the article")}
            </SheetTitle>
          </div>
        </div>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          {article ? (
            <>
              <SheetDescription className="text-base leading-relaxed">
                {article.summary}
              </SheetDescription>
              <div className="mt-6">
                <HelpArticleBody blocks={article.body} renderLink={renderLink} anchors={false} />
              </div>
              <div className="mt-8 border-t border-border pt-4">
                <HelpFeedback key={article.ref} articleRef={article.ref} />
              </div>
              <div className="mt-6 border-t border-border pt-4">
                <Link
                  href={helpSheetPageHref({ article: article.ref })}
                  data-help-page=""
                  target="_blank"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  Open in the help center
                  <ArrowUpRight className="size-4" />
                </Link>
              </div>
            </>
          ) : error ? (
            <div>
              <SheetDescription className="text-base leading-relaxed">
                {errorMessage(error)}
              </SheetDescription>
              <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
                Try again
              </Button>
            </div>
          ) : (
            // About the height of a short article, so the panel does not jump
            // when the words arrive.
            <div className="space-y-3">
              <SheetDescription className="sr-only">The article is loading.</SheetDescription>
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-11/12" />
              <Skeleton className="h-5 w-4/5" />
              <Skeleton className="mt-6 h-5 w-full" />
              <Skeleton className="h-5 w-3/4" />
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
