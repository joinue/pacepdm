"use client";
import { HelpButton } from "@/components/help/help-button";

/**
 * The share links you have sent outside the workspace: what each points at,
 * whether it has been opened, which need a look, and a way to revoke them.
 * Someone with "Manage settings" can switch to everyone's.
 *
 * A link could only be found from the record it was made for. Nobody could
 * answer "what have I got out there", or find the link a supplier was sent
 * without remembering which drawing it was. And nothing said which links
 * now show a newer revision than whoever has them last saw
 * (lib/share-link-attention.ts).
 */

import { useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import NextLink from "next/link";
import { toast } from "sonner";
import { useFetch } from "@/hooks/use-fetch";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { DataToolbar, FilterSegments } from "@/components/ui/data-toolbar";
import { EmptyState } from "@/components/ui/empty-state";
import { FormattedDate } from "@/components/ui/formatted-date";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AlertTriangle, Copy, ExternalLink, Link2, Lock, Trash2 } from "@/components/icons";
import {
  SHARE_LINK_STATUS_LABELS,
  SHARE_RESOURCE_LABELS,
  type ShareLinkStatus,
} from "@/lib/share-link-status";
import { ATTENTION_LABELS, type AttentionReason } from "@/lib/share-link-attention";
import { PackageSheet } from "./package-sheet";
import { PackagesList, type PackageSummary } from "./packages-list";
import {
  PACKAGES_URL,
  sharedHref,
  sharedLinksUrl,
  type SharedLocation,
  type SharedView as SharedViewName,
  type SharedWho,
} from "./initial-requests";

interface ListedLink {
  id: string;
  url: string;
  resourceType: "file" | "bom" | "release" | "part" | "package";
  resourceName: string | null;
  resourceHref: string | null;
  label: string | null;
  createdAt: string;
  createdByName: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  status: ShareLinkStatus;
  accessCount: number;
  lastAccessedAt: string | null;
  allowDownload: boolean;
  hasPassword: boolean;
  includeWip: boolean;
  /** The supplier it was sent to, when one was named. */
  vendorId?: string | null;
  vendorName?: string | null;
  /** Only on links that still work. */
  attention?: AttentionReason[];
}

interface Page {
  links: ListedLink[];
  nextBefore: string | null;
}

const needsAttention = (link: ListedLink) => (link.attention?.length ?? 0) > 0;

export function SharedView({
  initial,
  canSeeEveryone,
}: {
  initial: SharedLocation;
  /** Holds "Manage settings", so may list the whole workspace's links. */
  canSeeEveryone: boolean;
}) {
  const [location, setLocation] = useState<SharedLocation>(initial);
  const { who, view, vendor } = location;
  const state = view === "ended" ? "ended" : "active";
  const showingPackages = view === "packages";
  const { data, loading, error, setData } = useFetch<Page>(
    showingPackages ? null : sharedLinksUrl(location)
  );
  const packagesFetch = useFetch<PackageSummary[]>(showingPackages ? PACKAGES_URL : null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const all = data?.links ?? [];
  const links = view === "attention" ? all.filter(needsAttention) : all;
  // Counted from the working links, which come whole for your own; the
  // workspace's come a page at a time, so they are not counted.
  const attentionCount =
    who === "mine" && view !== "ended" ? (data ? all.filter(needsAttention).length : null) : null;

  /** Written with replaceState: the page does not need the server again. */
  function go(next: SharedLocation) {
    setLocation(next);
    window.history.replaceState(null, "", sharedHref(next));
  }

  async function loadMore() {
    if (!data?.nextBefore) return;
    setLoadingMore(true);
    try {
      const next = await fetchJson<Page>(sharedLinksUrl(location, data.nextBefore));
      setData((prev) =>
        prev ? { links: [...prev.links, ...next.links], nextBefore: next.nextBefore } : next
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  function copy(url: string) {
    // The clipboard is the browser's, not the server's: there is no server
    // message to show when it refuses.
    void navigator.clipboard.writeText(url).then(
      () => toast.success("Link copied"),
      () => toast.error("Couldn't copy. Open the link and copy its address.")
    );
  }

  async function revoke(link: ListedLink) {
    const ok = await confirm({
      title: "Revoke this link?",
      description:
        "Anyone who has it, a supplier included, gets an error from now on. It cannot be turned back on; send a new link instead.",
      confirmLabel: "Revoke link",
    });
    if (!ok) return;
    // Off the list at once; back in its place if the server refuses.
    // Its place in everything fetched, not in what this view filters to.
    const index = all.findIndex((l) => l.id === link.id);
    setData((prev) =>
      prev ? { ...prev, links: prev.links.filter((l) => l.id !== link.id) } : prev
    );
    try {
      await fetchJson(`/api/share-tokens/${link.id}`, { method: "DELETE" });
      toast.success("Link revoked. It no longer opens for anyone.");
    } catch (err) {
      setData((prev) => {
        if (!prev || prev.links.some((l) => l.id === link.id)) return prev;
        const restored = [...prev.links];
        restored.splice(Math.min(index, restored.length), 0, link);
        return { ...prev, links: restored };
      });
      toast.error(errorMessage(err));
    }
  }

  return (
    <PageContainer>
      {confirmDialog}
      <PageHeader
        help={
          <HelpButton
            article="releases/share-outside-your-workspace"
            label="How share links work"
          />
        }
        title="Shared"
        description={
          showingPackages
            ? "Packages: one link to several parts, files and BOMs. Anyone who can share can send one."
            : who === "everyone"
              ? "Every link that lets someone outside the workspace see a file, part, BOM or release."
              : "The links you have sent outside the workspace, and which of them need a look."
        }
      />

      <DataToolbar
        filters={
          <>
            {canSeeEveryone && !showingPackages && (
              <FilterSegments<SharedWho>
                label="Whose links"
                value={who}
                onChange={(next) =>
                  // The workspace's links come a page at a time, so they
                  // cannot be filtered to the ones needing attention.
                  go({
                    who: next,
                    view: next === "everyone" && view === "attention" ? "active" : view,
                    vendor,
                  })
                }
                options={[
                  { value: "mine", label: "Mine" },
                  { value: "everyone", label: "Everyone's" },
                ]}
              />
            )}
            <FilterSegments<SharedViewName>
              label="Which links"
              value={view}
              onChange={(next) => go({ who, view: next, vendor, package: null })}
              options={[
                ...(who === "mine"
                  ? [
                      {
                        value: "attention" as const,
                        label: "Needs attention",
                        count: attentionCount,
                      },
                    ]
                  : []),
                { value: "active", label: "Active" },
                { value: "ended", label: "Expired or revoked" },
                { value: "packages", label: "Packages" },
              ]}
            />
          </>
        }
      />

      {vendor && !showingPackages && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span>
            Sent to{" "}
            <span className="font-medium">
              {all.find((l) => l.vendorName)?.vendorName ?? "this supplier"}
            </span>
          </span>
          <Button variant="outline" size="sm" onClick={() => go({ who, view, vendor: null })}>
            Show every supplier
          </Button>
        </div>
      )}

      {showingPackages ? (
        <>
          <PackagesList
            packages={packagesFetch.data}
            loading={packagesFetch.loading}
            error={packagesFetch.error}
            onOpen={(id) => go({ who, view, vendor, package: id })}
          />
          <PackageSheet
            packageId={location.package ?? null}
            onClose={() => go({ who, view, vendor, package: null })}
            onChanged={() => void packagesFetch.refetch()}
          />
        </>
      ) : error ? (
        <p className="py-6 text-sm text-destructive">{errorMessage(error)}</p>
      ) : loading && !data ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : links.length === 0 ? (
        <EmptyState
          icon={Link2}
          title={
            view === "attention"
              ? "Nothing needs attention"
              : state === "active"
                ? "No active share links"
                : "No expired or revoked links"
          }
          description={
            view === "attention"
              ? "A link is listed here when what it shows is revised after it was last opened, when it becomes obsolete, when nobody has opened it a week after it was made, and in its last week before it expires."
              : state === "active"
                ? "A link is made from a file, part, BOM or release, with Share."
                : "Links that have expired or been revoked are listed here."
          }
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shared</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>{state === "active" ? "Expires" : "Ended"}</TableHead>
                <TableHead>Opened</TableHead>
                <TableHead>Options</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {links.map((link) => (
                <TableRow key={link.id} data-testid="share-link-row">
                  <TableCell className="max-w-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-muted-foreground">
                        {SHARE_RESOURCE_LABELS[link.resourceType]}
                      </span>
                      {link.resourceHref ? (
                        <NextLink
                          href={link.resourceHref}
                          className="truncate font-medium underline-offset-2 hover:underline"
                        >
                          {link.resourceName}
                        </NextLink>
                      ) : (
                        <span className="truncate text-muted-foreground">
                          {link.resourceName ?? "No longer in the workspace"}
                        </span>
                      )}
                    </div>
                    {link.vendorName && (
                      <div className="truncate text-xs">
                        Sent to{" "}
                        <button
                          type="button"
                          className="font-medium underline-offset-2 hover:underline"
                          onClick={() => go({ who, view, vendor: link.vendorId ?? null })}
                        >
                          {link.vendorName}
                        </button>
                      </div>
                    )}
                    {link.label && (
                      <div className="truncate text-xs text-muted-foreground">{link.label}</div>
                    )}
                    {needsAttention(link) && (
                      <div
                        data-testid="share-link-attention"
                        className="mt-0.5 flex items-start gap-1 text-xs font-medium text-warning"
                      >
                        <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                        <span>{link.attention!.map((r) => ATTENTION_LABELS[r]).join(" · ")}</span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    <FormattedDate date={link.createdAt} variant="date" />
                    <div className="text-muted-foreground">
                      {link.createdByName ?? "Someone no longer here"}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs">
                    {link.status === "revoked" && link.revokedAt ? (
                      <>
                        {SHARE_LINK_STATUS_LABELS.revoked}{" "}
                        <FormattedDate date={link.revokedAt} variant="date" />
                      </>
                    ) : link.expiresAt ? (
                      <>
                        {link.status === "expired" ? `${SHARE_LINK_STATUS_LABELS.expired} ` : ""}
                        <FormattedDate date={link.expiresAt} variant="date" />
                      </>
                    ) : (
                      <span className="text-muted-foreground">Never</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">
                    {link.accessCount === 0 ? (
                      <span className="text-muted-foreground">Not yet</span>
                    ) : (
                      <>
                        {link.accessCount} time{link.accessCount === 1 ? "" : "s"}
                        {link.lastAccessedAt && (
                          <div className="text-muted-foreground">
                            last <FormattedDate date={link.lastAccessedAt} variant="date" />
                          </div>
                        )}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span>{link.allowDownload ? "Download" : "View only"}</span>
                      {link.hasPassword && (
                        <span className="inline-flex items-center gap-0.5">
                          <Lock className="w-3 h-3" aria-hidden="true" /> Password
                        </span>
                      )}
                      {link.includeWip && (
                        <span className="font-medium text-foreground">Work in progress</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    {link.status === "active" && (
                      <div className="flex justify-end gap-0.5">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => copy(link.url)}
                          title="Copy link"
                          aria-label="Copy link"
                        >
                          <Copy className="w-4 h-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => window.open(link.url, "_blank", "noopener,noreferrer")}
                          title="Open in a new tab"
                          aria-label="Open in a new tab"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => void revoke(link)}
                          title="Revoke link"
                          aria-label="Revoke link"
                          className="text-destructive hover:text-destructive/80"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {data?.nextBefore && (
            <div className="flex justify-center">
              <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading…" : "Load more"}
              </Button>
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}
