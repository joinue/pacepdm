"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { fetchJson, errorMessage } from "@/lib/api-client";
import type { FeedbackItem } from "@/lib/platform-data";
import {
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABELS,
  type FeedbackStatus,
} from "@/lib/platform-feedback";
import { EmptyState } from "@/components/ui/empty-state";
import { ImageViewer } from "@/components/ui/image-viewer";
import { FormattedDate } from "@/components/ui/formatted-date";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Filter = "open" | "closed" | "all";

const IN_FILTER: Record<Filter, (s: FeedbackStatus) => boolean> = {
  open: (s) => s === "open" || s === "triaged",
  closed: (s) => s === "resolved" || s === "dismissed",
  all: () => true,
};

/**
 * Bug reports or feature requests, one card each. The status changes on the
 * spot and is put back if the server refuses.
 */
export function FeedbackList({ items: initial, noun }: { items: FeedbackItem[]; noun: string }) {
  const [items, setItems] = useState(initial);
  const [filter, setFilter] = useState<Filter>("open");
  // The screenshot open full size, and the report whose pictures the viewer
  // steps through.
  const [viewing, setViewing] = useState<{ itemId: string; shotId: string } | null>(null);
  const viewingItem = viewing ? items.find((i) => i.id === viewing.itemId) : undefined;
  const shown = useMemo(() => items.filter((i) => IN_FILTER[filter](i.status)), [items, filter]);
  const openCount = items.filter((i) => IN_FILTER.open(i.status)).length;

  async function changeStatus(id: string, status: FeedbackStatus) {
    const before = items.find((i) => i.id === id)?.status;
    if (!before || before === status) return;
    const set = (s: FeedbackStatus) =>
      setItems((list) => list.map((i) => (i.id === id ? { ...i, status: s } : i)));
    set(status);
    try {
      await fetchJson(`/api/platform/feedback/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
    } catch (err) {
      set(before);
      toast.error(errorMessage(err));
    }
  }

  const statusPicker = (item: FeedbackItem) => (
    <Select
      value={item.status}
      onValueChange={(v) => v && changeStatus(item.id, v as FeedbackStatus)}
    >
      <SelectTrigger aria-label={`Status of ${item.title}`} className="w-full sm:w-32">
        <SelectValue>{(v) => FEEDBACK_STATUS_LABELS[v as FeedbackStatus] ?? String(v)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {FEEDBACK_STATUSES.map((s) => (
          <SelectItem key={s} value={s}>
            {FEEDBACK_STATUS_LABELS[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-4">
      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList className="w-full sm:w-fit">
          <TabsTrigger value="open">Open ({openCount})</TabsTrigger>
          <TabsTrigger value="closed">Closed</TabsTrigger>
          <TabsTrigger value="all">All ({items.length})</TabsTrigger>
        </TabsList>
      </Tabs>
      {shown.length === 0 ? (
        <EmptyState
          title={filter === "open" ? `No open ${noun}` : `No ${noun} here`}
          description={
            items.length === 0 ? "People send these from the account menu in the app." : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {shown.map((item) => (
            <li key={item.id} className="space-y-2 rounded-card border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-medium">{item.title}</h2>
                    <StatusBadge kind="feedback" status={item.status} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.reporterName ?? "Someone"}
                    {item.reporterEmail && <> · {item.reporterEmail}</>}
                    {item.workspace && <> · {item.workspace}</>} ·{" "}
                    <FormattedDate date={item.createdAt} variant="date" />
                  </p>
                </div>
                <div className="hidden shrink-0 sm:block">{statusPicker(item)}</div>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{item.body}</p>
              {item.screenshots.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {item.screenshots.map((shot, n) => (
                    <button
                      key={shot.id}
                      type="button"
                      onClick={() => setViewing({ itemId: item.id, shotId: shot.id })}
                      aria-label={`Open screenshot ${n + 1} of ${item.title}`}
                      className="h-20 w-28 overflow-hidden rounded-lg border border-border bg-muted transition-opacity hover:opacity-90"
                    >
                      {/* A signed storage link: next/image would proxy and cache it. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={shot.src} alt="" className="size-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
              {item.pageUrl && (
                <p className="truncate text-xs text-muted-foreground">
                  Sent from <span className="font-mono">{item.pageUrl}</span>
                </p>
              )}
              {/* On a phone the picker sits under the report, full width,
                  so the title and what was said stay together. */}
              <div className="pt-1 sm:hidden">{statusPicker(item)}</div>
            </li>
          ))}
        </ul>
      )}
      <ImageViewer
        images={(viewingItem?.screenshots ?? []).map((shot, n) => ({
          id: shot.id,
          src: shot.src,
          name: `${viewingItem?.title ?? "Screenshot"} (${n + 1})`,
        }))}
        activeId={viewing?.shotId ?? null}
        onActiveChange={(shotId) =>
          setViewing((v) => (shotId && v ? { itemId: v.itemId, shotId } : null))
        }
      />
    </div>
  );
}
