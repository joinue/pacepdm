"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { errorMessage, fetchJson } from "@/lib/api-client";
import {
  homeSectionLabel,
  isPinnedHomeSection,
  withRearranged,
  type HomeSectionId,
} from "@/lib/home-sections";
import { rememberGettingStarted } from "../getting-started";

/**
 * Customize Home: show or hide each section this person can have, and move
 * it up or down (docs/plans/home-page.md, check 3). Saved to their own
 * preferences, so it follows them to another browser. Only sections they
 * can have are listed; the rest keep their places for when they can.
 */
export function CustomizeHome({
  shown,
  hidden,
  fullOrder,
  gettingStartedShown = false,
}: {
  /** The sections this person can have, in their current order, pinned first. */
  shown: HomeSectionId[];
  /** Every section they hid, including ones they cannot have now. */
  hidden: HomeSectionId[];
  /** The saved order of every section. */
  fullOrder: HomeSectionId[];
  /**
   * Whether the getting-started card is open. Listed here so a person who
   * closed it can bring it back; it closes itself once every step is done.
   */
  gettingStartedShown?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState(shown);
  const [off, setOff] = useState(() => new Set(hidden));
  const [guide, setGuide] = useState(gettingStartedShown);
  const [saving, setSaving] = useState(false);

  const start = () => {
    setOrder(shown);
    setOff(new Set(hidden));
    setGuide(gettingStartedShown);
    setOpen(true);
  };

  // An arrow pressed from the keyboard that takes its section to the top or
  // bottom turns itself off, and a disabled button drops focus to the page.
  // After the move, focus goes to that row's other arrow instead.
  const listRef = useRef<HTMLUListElement>(null);
  const movedRef = useRef<{ id: HomeSectionId; by: -1 | 1 } | null>(null);
  useEffect(() => {
    const moved = movedRef.current;
    movedRef.current = null;
    if (!moved) return;
    const row = listRef.current?.querySelector(`[data-section="${moved.id}"]`);
    const pressed = row?.querySelector<HTMLButtonElement>(`[data-move="${moved.by}"]`);
    const other = row?.querySelector<HTMLButtonElement>(`[data-move="${-moved.by}"]`);
    if (pressed?.disabled && document.activeElement !== other) other?.focus();
  }, [order]);

  const move = (id: HomeSectionId, by: -1 | 1) => {
    movedRef.current = { id, by };
    setOrder((list) => {
      const i = list.indexOf(id);
      const j = i + by;
      if (j < 0 || j >= list.length || isPinnedHomeSection(list[j])) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const save = async (
    body: { homeOrder: HomeSectionId[]; homeHidden: HomeSectionId[] },
    showGuide: boolean
  ) => {
    setSaving(true);
    try {
      await fetchJson("/api/profile/preferences", { method: "PATCH", body });
      // Turned back on, it comes back whole: skipped steps return too.
      if (showGuide !== gettingStartedShown) {
        await rememberGettingStarted(!showGuide, showGuide ? { gettingStartedSkipped: [] } : {});
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const movable = order.filter((id) => !isPinnedHomeSection(id));

  return (
    <>
      <div className="flex justify-center pt-2">
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={start}>
          Customize Home
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Customize Home</DialogTitle>
            <DialogDescription>
              Choose what Home shows you, and in what order. A section with nothing for you stays
              out of the way either way.
            </DialogDescription>
          </DialogHeader>
          <ul ref={listRef} className="divide-y">
            <li className="flex items-center gap-3 py-2">
              <Switch
                checked={guide}
                aria-label="Show Getting started"
                onCheckedChange={setGuide}
              />
              <span
                className={
                  guide
                    ? "min-w-0 flex-1 truncate text-sm"
                    : "min-w-0 flex-1 truncate text-sm text-muted-foreground"
                }
              >
                Getting started
              </span>
              <span className="text-xs text-muted-foreground">Always at the top</span>
            </li>
            {order.map((id) => {
              const pinned = isPinnedHomeSection(id);
              const at = movable.indexOf(id);
              const label = homeSectionLabel(id);
              return (
                <li key={id} data-section={id} className="flex items-center gap-3 py-2">
                  <Switch
                    checked={!off.has(id)}
                    aria-label={`Show ${label}`}
                    onCheckedChange={(checked) =>
                      setOff((set) => {
                        const next = new Set(set);
                        if (checked) next.delete(id);
                        else next.add(id);
                        return next;
                      })
                    }
                  />
                  <span
                    className={
                      off.has(id)
                        ? "min-w-0 flex-1 truncate text-sm text-muted-foreground"
                        : "min-w-0 flex-1 truncate text-sm"
                    }
                  >
                    {label}
                  </span>
                  {pinned ? (
                    <span className="text-xs text-muted-foreground">Always at the top</span>
                  ) : (
                    <span className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${label} up`}
                        data-move={-1}
                        disabled={at === 0}
                        onClick={() => move(id, -1)}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${label} down`}
                        data-move={1}
                        disabled={at === movable.length - 1}
                        onClick={() => move(id, 1)}
                      >
                        <ArrowDown />
                      </Button>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <DialogFooter>
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => save({ homeOrder: [], homeHidden: [] }, guide)}
            >
              Reset to default
            </Button>
            <Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={saving}
              onClick={() =>
                save({ homeOrder: withRearranged(fullOrder, movable), homeHidden: [...off] }, guide)
              }
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
