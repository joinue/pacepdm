"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  ArrowRight,
  BomsIcon,
  EcosIcon,
  FileQuestion,
  FileText,
  FolderOpen,
  type IconType,
  IssuesIcon,
  PartsIcon,
  ProjectsIcon,
  RotateCw,
  Search,
  VendorsIcon,
  X,
} from "@/components/icons";
import { cn } from "@/lib/utils";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { usePermissions } from "@/hooks/use-permissions";
import { usePaletteSearch } from "@/hooks/use-palette-search";
import { useHelpIndex } from "@/hooks/use-help-index";
import { useOpenHelpArticle } from "@/components/help/sheet/help-sheet-provider";
import { helpSheetTarget } from "@/components/help/sheet/target";
import { searchHelp } from "@/lib/help/search/search";
import { useIsMac } from "@/hooks/use-is-mac";
import { visibleNavGroups, visibleAdminItems } from "./nav-items";
import { useTenantUser } from "@/components/providers/tenant-provider";
import type { AnchoredBox } from "@/lib/search/anchored-box";
import { FIELD_HEIGHT_PX, FIELD_INSET_PX } from "@/lib/search/anchored-box";
import {
  MIN_SEARCH,
  NARROWED_LIMIT,
  PALETTE_LIMIT,
  PLACEHOLDER,
  SCOPES,
  buildRows,
  fullSearchHref,
  scopeForSection,
  scopeInfo,
  type PaletteScope,
  groupRows,
  helpRows,
  keepBestGroups,
  matchPages,
  mergeRecent,
  readRecents,
  writeRecents,
  termWords,
  type PaletteRow,
  type RecentRow,
  type RowKind,
} from "@/lib/search/palette";

/**
 * The ⌘K palette. What makes it feel quick, in the order a user meets it:
 *
 * - It grows out of the header's pill (see `.search-palette` in globals.css),
 *   so the thing clicked is the thing typed into.
 * - Before a term, it shows what was last opened from it.
 * - The app's pages answer from the first letter, on the device.
 * - Server results never blank: the last answer stays up and refines in
 *   place while the next one loads (`usePaletteSearch`), with a thin progress
 *   line only when a search runs long enough to notice.
 * - The group that matches best leads, so a part number puts Parts first.
 * - A segmented control narrows to one kind, with room for more of it; a full
 *   group on All ends in "More parts" (or files, ECOs…), which narrows to it.
 * - Pages also answer to the words people use for them ("drawings" finds
 *   Vault; `PAGE_KEYWORDS`).
 *
 * Mounted once by `GlobalSearch` and kept mounted, so its close animates.
 */

const KIND_ICON: Record<Exclude<RowKind, "page">, IconType> = {
  file: FileText,
  part: PartsIcon,
  eco: EcosIcon,
  issue: IssuesIcon,
  project: ProjectsIcon,
  bom: BomsIcon,
  vendor: VendorsIcon,
  folder: FolderOpen,
  help: FileQuestion,
};

const RECENT_SECTION = "Recent";
const SEE_ALL = "__see-all__";
const CLEAR_RECENTS = "__clear-recents__";
const RETRY = "__retry__";
const EVERYTHING = "__everything__";
/** Keys a focused segment handles itself (base-ui Tabs), kept from cmdk. */
const TAB_KEYS = new Set([
  "Enter",
  " ",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
]);
const moreKey = (section: string) => `__more__${section.toLowerCase()}`;

export function SearchPalette({
  open,
  onOpenChange,
  box,
  identity,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Measured from the header pill; null opens it as a plain drop-down sheet. */
  box: AnchoredBox | null;
  /** The tenant user's id: scopes recents and the response cache. */
  identity: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const { permissions } = usePermissions();
  const { sections: workspaceSections } = useTenantUser();
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState("");
  const [scope, setScope] = useState<PaletteScope>("all");
  const info = scopeInfo(scope);
  // Read lazily: localStorage is not there during the server render, and the
  // palette only mounts on the client (`ssr: false`).
  const [recents, setRecents] = useState<RecentRow[]>(() => readRecents(identity));

  const trimmed = term.trim();
  const search = usePaletteSearch(term, identity, open, scope);
  const openHelp = useOpenHelpArticle();
  // The help center's search index, fetched the first time the palette opens
  // and kept: help articles answer on All, after the records.
  const [helpWanted, setHelpWanted] = useState(false);
  if (open && !helpWanted) setHelpWanted(true);
  const helpIndex = useHelpIndex(helpWanted);

  // Pages the caller may open, with their icons, in the sidebar's words: its
  // groups, then the admin pages it reaches through the admin hub.
  const pages = useMemo(
    () => [
      // The same pages the sidebar lists: none this person's role does not
      // reach, and none from a section the workspace has switched off.
      ...visibleNavGroups(permissions, workspaceSections).flatMap((g) =>
        g.items.map((item) => ({
          name: item.name,
          href: item.href,
          group: g.label,
          icon: item.icon,
        }))
      ),
      ...visibleAdminItems(permissions, workspaceSections).map((item) => ({
        name: item.name,
        href: item.href,
        group: "Admin",
        icon: item.icon,
      })),
    ],
    [permissions, workspaceSections]
  );
  const pageIcon = useMemo(() => new Map(pages.map((p) => [p.href, p.icon])), [pages]);

  // `found` counts each group's rows before the cut to what is shown: the
  // route sends one more than the palette shows, so a group that arrives
  // with more has more to offer.
  const { rows, found } = useMemo<{ rows: PaletteRow[]; found: Map<string, number> }>(() => {
    const found = new Map<string, number>();
    if (!trimmed) {
      return {
        rows: recents
          .filter((r) => !info.kind || r.kind === info.kind)
          .map((r) => ({ ...r, section: RECENT_SECTION, score: 0 })),
        found,
      };
    }
    // Pages answer on All only: a narrowed scope says what kind of thing is wanted.
    const pageRows = scope === "all" ? matchPages(trimmed, pages) : [];
    if (trimmed.length < MIN_SEARCH) return { rows: pageRows, found };
    const built = buildRows(search.data, search.dataTerm || trimmed, pageRows);
    // While a new scope loads, a related answer may stand in, so cut it to
    // what this scope shows: its own kind, or on All five of each.
    const mine = info.section ? built.filter((r) => r.section === info.section) : built;
    const cap = info.section ? NARROWED_LIMIT : PALETTE_LIMIT;
    const kept = mine.filter((r) => {
      const n = (found.get(r.section) ?? 0) + 1;
      found.set(r.section, n);
      return n <= cap;
    });
    // On All, the best four record groups; "See all results" has the rest.
    const shown = info.section ? kept : keepBestGroups(kept);
    // Help articles last, on All only, from the help center's own search.
    const help =
      scope === "all" && helpIndex.data ? helpRows(searchHelp(helpIndex.data, trimmed).hits) : [];
    return { rows: [...shown, ...help], found };
  }, [trimmed, recents, pages, search.data, search.dataTerm, scope, info, helpIndex.data]);

  const sections = groupRows(rows);
  const searchable = trimmed.length >= MIN_SEARCH;
  // A group on All that arrived with more than it shows offers its scope.
  const offersMore = (section: string) =>
    scope === "all" &&
    searchable &&
    (found.get(section) ?? 0) > PALETTE_LIMIT &&
    scopeForSection(section) !== null;
  const noMatches = searchable && !search.loading && !search.error && rows.length === 0;
  const keys: string[] = [];
  if (search.error) keys.push(RETRY);
  for (const { section, rows: sectionRows } of sections) {
    keys.push(...sectionRows.map((r) => r.key));
    if (offersMore(section)) keys.push(moreKey(section));
  }
  if (!trimmed && rows.length > 0) keys.push(CLEAR_RECENTS);
  if (noMatches && scope !== "all") keys.push(EVERYTHING);
  if (trimmed) keys.push(SEE_ALL);
  // The first row is active until the user moves, and again after each
  // keystroke; a selection whose row has refined away falls back to it.
  const active = keys.includes(selected) ? selected : (keys[0] ?? "");
  const rowByKey = new Map(rows.map((r) => [r.key, r]));
  const isMac = useIsMac();

  function close() {
    onOpenChange(false);
  }

  function reset() {
    setTerm("");
    setSelected("");
    setScope("all");
  }

  /** A kind with a tab narrows to it here; the rest open the search page on it. */
  function moreOf(target: { value: PaletteScope; tab: boolean }) {
    if (target.tab) changeScope(target.value);
    else {
      router.push(fullSearchHref(trimmed, target.value));
      close();
    }
  }

  function changeScope(next: PaletteScope) {
    setScope(next);
    setSelected("");
    inputRef.current?.focus();
  }

  function go(row: Pick<PaletteRow, "key" | "kind" | "href" | "title" | "subtitle">) {
    // An article opens in the help panel over the page, not as a page.
    const article = row.kind === "help" ? helpSheetTarget(row.href) : null;
    if (article) {
      openHelp(article);
      close();
      return;
    }
    setRecents((prev) => {
      const next = mergeRecent(prev, row);
      writeRecents(identity, next);
      return next;
    });
    router.push(row.href);
    close();
  }

  /**
   * Ctrl/⌘+click, a middle click or Ctrl/⌘+Enter: open the row in a new tab
   * and leave the palette open, as a link would, so several results can be
   * opened from one search. It still counts as opened, for the recents.
   */
  function goInNewTab(row: PaletteRow) {
    if (row.kind === "help") {
      window.open(row.href, "_blank", "noopener");
      return;
    }
    setRecents((prev) => {
      const next = mergeRecent(prev, row);
      writeRecents(identity, next);
      return next;
    });
    window.open(row.href, "_blank", "noopener");
  }

  function seeAll() {
    router.push(fullSearchHref(trimmed, scope));
    close();
  }

  function clearRecents() {
    setRecents([]);
    writeRecents(identity, []);
    inputRef.current?.focus();
  }

  const showSkeleton = searchable && search.loading && rows.length === 0;
  const showProgress = searchable && search.loading && rows.length > 0;
  const keepTyping = !!trimmed && !searchable && rows.length === 0;

  const anchored = box !== null;
  // As tall as the window allows under where it opens, up to 40rem, so a
  // common term's results are not cut off at half the screen.
  const style: CSSProperties & Record<`--${string}`, string> = anchored
    ? {
        top: box.top,
        left: box.left,
        maxHeight: `min(40rem, calc(100dvh - ${box.top}px - 1.5rem))`,
        "--palette-w": `${box.width}px`,
        "--pill-w": `${box.pillWidth}px`,
        "--pill-x": `${box.pillX}px`,
        "--field-inset": `${FIELD_INSET_PX}px`,
        "--field-h": `${FIELD_HEIGHT_PX}px`,
      }
    : {
        "--palette-w": "min(36rem, calc(100vw - 2rem))",
        maxHeight: "min(40rem, calc(100dvh - 5.5rem))",
      };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => onOpenChange(next)}
      onOpenChangeComplete={(isOpen) => {
        // Cleared once the close has played, so the field does not empty
        // while it is still shrinking back into the pill.
        if (!isOpen) reset();
      }}
    >
      <DialogPrimitive.Portal>
        {/* A light scrim, no blur: a lookup is not a modal form, and the page
            behind stays readable, for a part number to be typed off it. */}
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/10 transition-opacity duration-200 ease-ios data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/30" />
        <DialogPrimitive.Popup
          initialFocus={inputRef}
          data-anchored={anchored ? "" : undefined}
          style={style}
          className={cn(
            "search-palette fixed z-50 flex flex-col overflow-hidden rounded-sheet bg-card text-card-foreground shadow-sheet outline-none",
            !anchored && "inset-x-0 top-16 mx-auto"
          )}
        >
          <DialogPrimitive.Title className="sr-only">Search</DialogPrimitive.Title>
          <Command
            shouldFilter={false}
            value={active}
            onValueChange={setSelected}
            loop
            label="Search"
            className="min-h-0 flex-1"
            onKeyDown={(e) => {
              // cmdk skips a key already handled, so Enter here does not
              // also open the row in this tab.
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                const row = rowByKey.get(active);
                if (row) {
                  e.preventDefault();
                  goInNewTab(row);
                }
              }
            }}
          >
            <div className="flex shrink-0 items-center">
              <div className="min-w-0 flex-1">
                <CommandInput
                  ref={inputRef}
                  placeholder={PLACEHOLDER[scope]}
                  value={term}
                  // 16px on a phone, or iOS zooms the page into the field.
                  className="text-base sm:text-sm"
                  onValueChange={(v) => {
                    setTerm(v);
                    setSelected("");
                  }}
                />
              </div>
              {/* The phone's way out: there is no Esc key, and the scrim
                  around a full-width sheet is a sliver. */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-1 mr-1 shrink-0 text-primary sm:hidden"
                onClick={close}
              >
                Cancel
              </Button>
            </div>
            {/* A mouse click on a segment would take focus from the field,
                and the typing after it would go nowhere. The click still lands. */}
            {/* Keys pressed on a segment stay with it: cmdk listens on its
                root, so an Enter here also opened the selected result. */}
            <div
              className="no-scrollbar shrink-0 overflow-x-auto px-1 pt-1.5"
              onMouseDown={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if (TAB_KEYS.has(e.key)) e.stopPropagation();
              }}
            >
              <Tabs value={scope} onValueChange={(v) => changeScope(v as PaletteScope)}>
                {/* At least the panel's width, wider when a phone cannot fit
                    every kind: then the row scrolls sideways. */}
                <TabsList aria-label="What to search" className="w-max min-w-full">
                  {/* Issues only while the workspace has the section on. */}
                  {SCOPES.filter(
                    (s) => s.tab && (s.value !== "issues" || workspaceSections.issues)
                  ).map((s) => (
                    <TabsTrigger key={s.value} value={s.value}>
                      {s.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
            <div className="relative h-0.5 shrink-0 overflow-hidden" aria-hidden>
              {showProgress ? <div className="search-palette-progress" /> : null}
            </div>
            <CommandList aria-busy={search.loading} className="max-h-none min-h-0 flex-1">
              {showSkeleton ? <ResultsSkeleton /> : null}

              {search.error ? (
                <CommandGroup>
                  <p role="alert" className="px-2.5 pt-2 pb-1 text-sm text-destructive">
                    {search.error}
                  </p>
                  <CommandItem value={RETRY} onSelect={search.retry}>
                    <RotateCw className="text-muted-foreground" aria-hidden />
                    <span>Try again</span>
                  </CommandItem>
                </CommandGroup>
              ) : null}

              {noMatches ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {scope === "all" ? "Nothing matches" : `No ${info.noun} match`} &ldquo;
                  {trimmed}&rdquo;.
                  <span className="mt-1 block text-xs">
                    Search looks at names, numbers and descriptions.
                  </span>
                </p>
              ) : null}

              {keepTyping ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  Keep typing to search.
                </p>
              ) : null}

              {!trimmed && rows.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {scope === "all"
                    ? "Search files, parts, ECOs and more, or jump to any page."
                    : `Search ${info.noun} by name or number.`}
                </p>
              ) : null}

              {sections.map(({ section, rows: sectionRows }) => (
                <CommandGroup key={section} heading={section}>
                  {sectionRows.map((row) => {
                    const Icon =
                      row.kind === "page"
                        ? (pageIcon.get(row.href) ?? ArrowRight)
                        : KIND_ICON[row.kind];
                    return (
                      <CommandItem
                        key={row.key}
                        value={row.key}
                        title={row.title}
                        onSelect={() => go(row)}
                        // cmdk sets its own onClick on an item; a modified
                        // click is taken in the capture phase, before it.
                        onClickCapture={(e) => {
                          if (e.metaKey || e.ctrlKey) {
                            e.preventDefault();
                            e.stopPropagation();
                            goInNewTab(row);
                          }
                        }}
                        onMouseDown={(e) => {
                          // No autoscroll on a middle press.
                          if (e.button === 1) e.preventDefault();
                        }}
                        onAuxClick={(e) => {
                          if (e.button === 1) {
                            e.preventDefault();
                            goInNewTab(row);
                          }
                        }}
                      >
                        <Icon className="text-muted-foreground" aria-hidden />
                        <div className="flex min-w-0 flex-1 flex-col">
                          {row.kind === "file" ? (
                            <FileName name={row.title} term={trimmed} />
                          ) : (
                            <span className="truncate">
                              <Highlight text={row.title} term={trimmed} />
                            </span>
                          )}
                          {row.subtitle ? (
                            <span className="truncate text-2xs text-muted-foreground">
                              <Highlight text={row.subtitle} term={trimmed} />
                            </span>
                          ) : null}
                        </div>
                        {row.detail ? (
                          <span className="ml-auto shrink-0 font-mono text-2xs text-muted-foreground">
                            {row.detail}
                          </span>
                        ) : null}
                        {row.status && row.statusKind ? (
                          <StatusBadge
                            status={row.status}
                            kind={row.statusKind}
                            className={row.detail ? "shrink-0" : "ml-auto shrink-0"}
                          />
                        ) : null}
                      </CommandItem>
                    );
                  })}
                  {offersMore(section) ? (
                    <CommandItem
                      value={moreKey(section)}
                      onSelect={() => moreOf(scopeForSection(section)!)}
                    >
                      <ArrowRight className="text-muted-foreground" aria-hidden />
                      <span className="text-primary">More {scopeForSection(section)!.noun}</span>
                    </CommandItem>
                  ) : null}
                  {section === RECENT_SECTION ? (
                    <CommandItem value={CLEAR_RECENTS} onSelect={clearRecents}>
                      <X className="text-muted-foreground" aria-hidden />
                      <span className="text-muted-foreground">Clear recent</span>
                    </CommandItem>
                  ) : null}
                </CommandGroup>
              ))}

              {noMatches && scope !== "all" ? (
                <CommandGroup>
                  <CommandItem value={EVERYTHING} onSelect={() => changeScope("all")}>
                    <ArrowRight className="text-muted-foreground" aria-hidden />
                    <span className="truncate">Search everything for &ldquo;{trimmed}&rdquo;</span>
                  </CommandItem>
                </CommandGroup>
              ) : null}

              {trimmed ? (
                <CommandGroup>
                  <CommandItem value={SEE_ALL} onSelect={seeAll}>
                    <Search className="text-muted-foreground" aria-hidden />
                    <span className="truncate">
                      See all {info.noun} for &ldquo;{trimmed}&rdquo;
                    </span>
                  </CommandItem>
                </CommandGroup>
              ) : null}
            </CommandList>
            <div className="hidden shrink-0 items-center gap-3 px-3 pt-2 pb-1 text-2xs text-muted-foreground sm:flex">
              <span>
                <Kbd>↑</Kbd> <Kbd>↓</Kbd> to move
              </span>
              <span>
                <Kbd>↵</Kbd> to open
              </span>
              <span>
                <Kbd>esc</Kbd> to close
              </span>
              <span className="ml-auto">
                <Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd> <Kbd>↵</Kbd> new tab
              </span>
            </div>
          </Command>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex min-w-4 items-center justify-center rounded bg-fill px-1 font-sans text-3xs">
      {children}
    </kbd>
  );
}

/**
 * Every place a typed word occurs in `text`, drawn in the foreground ink, so
 * a row says why it matched: a part number in the second line, or two words
 * found apart in a name.
 */
export function Highlight({ text, term }: { text: string; term: string }) {
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  for (const word of termWords(term)) {
    for (let at = lower.indexOf(word); at !== -1; at = lower.indexOf(word, at + word.length)) {
      ranges.push([at, at + word.length]);
    }
  }
  if (ranges.length === 0) return <>{text}</>;
  ranges.sort((x, y) => x[0] - y[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  const parts: React.ReactNode[] = [];
  let from = 0;
  merged.forEach(([start, end], i) => {
    if (start > from) parts.push(text.slice(from, start));
    parts.push(
      <mark key={i} className="bg-transparent font-semibold text-foreground">
        {text.slice(start, end)}
      </mark>
    );
    from = end;
  });
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}

/**
 * A file's name, cut in the middle when it is too long, so the end stays in
 * view: "…bracket_revC.SLDPRT", where the revision and the format are. The
 * full name is the row's tooltip.
 */
function FileName({ name, term }: { name: string; term: string }) {
  const keep = Math.min(name.length, Math.max(14, name.length - name.lastIndexOf(".") + 8));
  if (name.length <= keep + 8) {
    return (
      <span className="truncate">
        <Highlight text={name} term={term} />
      </span>
    );
  }
  const head = name.slice(0, name.length - keep);
  const tail = name.slice(name.length - keep);
  return (
    <span className="flex min-w-0">
      <span className="truncate whitespace-pre">
        <Highlight text={head} term={term} />
      </span>
      <span className="shrink-0 whitespace-pre">
        <Highlight text={tail} term={term} />
      </span>
    </span>
  );
}

function ResultsSkeleton() {
  return (
    <div className="space-y-1 p-1" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-2 px-2.5 py-2">
          <Skeleton className="size-4" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-2.5 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}
