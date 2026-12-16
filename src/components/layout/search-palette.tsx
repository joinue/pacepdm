"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  ArrowRight,
  ClipboardList,
  Cpu,
  FileText,
  FolderOpen,
  Package,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { DialogOverlay } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { usePermissions } from "@/hooks/use-permissions";
import { usePaletteSearch } from "@/hooks/use-palette-search";
import { navGroups, visibleAdminItems } from "./nav-items";
import { hasPermission } from "@/lib/permissions";
import type { AnchoredBox } from "@/lib/search/anchored-box";
import { FIELD_HEIGHT_PX, FIELD_INSET_PX } from "@/lib/search/anchored-box";
import {
  MIN_SEARCH,
  PALETTE_LIMIT,
  PLACEHOLDER,
  SCOPES,
  buildRows,
  fullSearchHref,
  scopeForSection,
  scopeInfo,
  type PaletteScope,
  groupRows,
  matchPages,
  mergeRecent,
  readRecents,
  writeRecents,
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

const KIND_ICON: Record<Exclude<RowKind, "page">, LucideIcon> = {
  file: FileText,
  part: Cpu,
  eco: ClipboardList,
  bom: Package,
  folder: FolderOpen,
};

const RECENT_SECTION = "Recent";
const SEE_ALL = "__see-all__";
const CLEAR_RECENTS = "__clear-recents__";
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
  const [term, setTerm] = useState("");
  const [selected, setSelected] = useState("");
  const [scope, setScope] = useState<PaletteScope>("all");
  const info = scopeInfo(scope);
  // Read lazily: localStorage is not there during the server render, and the
  // palette only mounts on the client (`ssr: false`).
  const [recents, setRecents] = useState<RecentRow[]>(() => readRecents(identity));

  const trimmed = term.trim();
  const search = usePaletteSearch(term, identity, open, scope);

  // Pages the caller may open, with their icons, in the sidebar's words: its
  // groups, then the admin pages it reaches through the admin hub.
  const pages = useMemo(
    () => [
      ...navGroups.flatMap((g) =>
        g.items
          .filter((item) => !item.permission || hasPermission(permissions, item.permission))
          .map((item) => ({ name: item.name, href: item.href, group: g.label, icon: item.icon }))
      ),
      ...visibleAdminItems(permissions).map((item) => ({
        name: item.name,
        href: item.href,
        group: "Admin",
        icon: item.icon,
      })),
    ],
    [permissions]
  );
  const pageIcon = useMemo(() => new Map(pages.map((p) => [p.href, p.icon])), [pages]);

  const rows = useMemo<PaletteRow[]>(() => {
    if (!trimmed) {
      return recents
        .filter((r) => !info.kind || r.kind === info.kind)
        .map((r) => ({ ...r, section: RECENT_SECTION, score: 0 }));
    }
    // Pages answer on All only: a narrowed scope says what kind of thing is wanted.
    const pageRows = scope === "all" ? matchPages(trimmed, pages) : [];
    if (trimmed.length < MIN_SEARCH) return pageRows;
    const built = buildRows(search.data, search.dataTerm || trimmed, pageRows);
    // While a new scope loads, the last answer stays up, so trim it to what
    // this scope shows: its own kind, or on All five of each.
    if (info.section) return built.filter((r) => r.section === info.section);
    const seen = new Map<string, number>();
    return built.filter((r) => {
      const n = (seen.get(r.section) ?? 0) + 1;
      seen.set(r.section, n);
      return n <= PALETTE_LIMIT;
    });
  }, [trimmed, recents, pages, search.data, search.dataTerm, scope, info]);

  const sections = groupRows(rows);
  // A full group on All may hold more than it shows: offer its scope.
  const offersMore = (section: string, count: number) =>
    scope === "all" &&
    trimmed.length >= MIN_SEARCH &&
    count >= PALETTE_LIMIT &&
    scopeForSection(section) !== null;
  const keys: string[] = [];
  for (const { section, rows: sectionRows } of sections) {
    keys.push(...sectionRows.map((r) => r.key));
    if (offersMore(section, sectionRows.length)) keys.push(moreKey(section));
  }
  if (!trimmed && rows.length > 0) keys.push(CLEAR_RECENTS);
  if (trimmed) keys.push(SEE_ALL);
  // The first row is active until the user moves, and again after each
  // keystroke; a selection whose row has refined away falls back to it.
  const active = keys.includes(selected) ? selected : (keys[0] ?? "");

  function close() {
    onOpenChange(false);
  }

  function reset() {
    setTerm("");
    setSelected("");
    setScope("all");
  }

  function changeScope(next: PaletteScope) {
    setScope(next);
    setSelected("");
    inputRef.current?.focus();
  }

  function go(row: Pick<PaletteRow, "key" | "kind" | "href" | "title" | "subtitle">) {
    setRecents((prev) => {
      const next = mergeRecent(prev, row);
      writeRecents(identity, next);
      return next;
    });
    router.push(row.href);
    close();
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

  const searchable = trimmed.length >= MIN_SEARCH;
  const showSkeleton = searchable && search.loading && rows.length === 0;
  const showProgress = searchable && search.loading && rows.length > 0;
  const noMatches = searchable && !search.loading && !search.error && rows.length === 0;
  const keepTyping = !!trimmed && !searchable && rows.length === 0;

  const anchored = box !== null;
  const style: CSSProperties & Record<`--${string}`, string> = anchored
    ? {
        top: box.top,
        left: box.left,
        "--palette-w": `${box.width}px`,
        "--pill-w": `${box.pillWidth}px`,
        "--pill-x": `${box.pillX}px`,
        "--field-inset": `${FIELD_INSET_PX}px`,
        "--field-h": `${FIELD_HEIGHT_PX}px`,
      }
    : { "--palette-w": "min(36rem, calc(100vw - 2rem))" };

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
        <DialogOverlay />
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
          >
            <CommandInput
              ref={inputRef}
              placeholder={PLACEHOLDER[scope]}
              value={term}
              onValueChange={(v) => {
                setTerm(v);
                setSelected("");
              }}
            />
            {/* A mouse click on a segment would take focus from the field,
                and the typing after it would go nowhere. The click still lands. */}
            <div className="px-1 pt-1.5" onMouseDown={(e) => e.preventDefault()}>
              <Tabs value={scope} onValueChange={(v) => changeScope(v as PaletteScope)}>
                <TabsList aria-label="What to search" className="w-full">
                  {SCOPES.map((s) => (
                    <TabsTrigger key={s.value} value={s.value}>
                      {s.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
            <div className="relative h-0.5 overflow-hidden" aria-hidden>
              {showProgress ? <div className="search-palette-progress" /> : null}
            </div>
            <CommandList
              aria-busy={search.loading}
              className="max-h-[min(26rem,calc(100dvh-10rem))]"
            >
              {showSkeleton ? <ResultsSkeleton /> : null}

              {search.error ? (
                <p className="px-3 py-4 text-sm text-destructive">{search.error}</p>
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
                  Keep typing to search the vault.
                </p>
              ) : null}

              {!trimmed && rows.length === 0 ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {scope === "all"
                    ? "Search files, parts, ECOs, BOMs and folders, or jump to any page."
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
                      <CommandItem key={row.key} value={row.key} onSelect={() => go(row)}>
                        <Icon className="text-muted-foreground" aria-hidden />
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate">
                            <Highlight text={row.title} term={trimmed} />
                          </span>
                          {row.subtitle ? (
                            <span className="truncate text-2xs text-muted-foreground">
                              {row.subtitle}
                            </span>
                          ) : null}
                        </div>
                        {row.status && row.statusKind ? (
                          <StatusBadge
                            status={row.status}
                            kind={row.statusKind}
                            className="ml-auto shrink-0"
                          />
                        ) : null}
                      </CommandItem>
                    );
                  })}
                  {offersMore(section, sectionRows.length) ? (
                    <CommandItem
                      value={moreKey(section)}
                      onSelect={() => changeScope(scopeForSection(section)!.value)}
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
            <div className="hidden items-center gap-3 border-t border-border px-3 pt-2 pb-1 text-2xs text-muted-foreground sm:flex">
              <span>
                <Kbd>↑</Kbd> <Kbd>↓</Kbd> to move
              </span>
              <span>
                <Kbd>↵</Kbd> to open
              </span>
              <span>
                <Kbd>esc</Kbd> to close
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

/** The first place `term` occurs in `text`, drawn in the foreground ink. */
function Highlight({ text, term }: { text: string; term: string }) {
  const at = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (at === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-transparent font-semibold text-foreground">
        {text.slice(at, at + term.length)}
      </mark>
      {text.slice(at + term.length)}
    </>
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
