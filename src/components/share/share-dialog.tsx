"use client";

import { useCallback, useEffect, useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { FormattedDate } from "@/components/ui/formatted-date";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DisclosureChevron,
} from "@/components/ui/collapsible";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  Copy,
  ExternalLink,
  Link,
  Lock,
  Trash2,
} from "@/components/icons";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { useFetch } from "@/hooks/use-fetch";
import { shareLinkStatus } from "@/lib/share-link-status";
import type { ShareFinding } from "@/lib/share-check";
import { ShareActivityPanel } from "./share-activity-panel";
import { VendorPicker, type VendorOption } from "./vendor-picker";

interface ShareLink {
  id: string;
  token: string;
  url: string;
  createdAt: string;
  /** Null when the person has left the workspace, or on an older response. */
  createdByName?: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  allowDownload: boolean;
  hasPassword: boolean;
  label: string | null;
  accessCount: number;
  lastAccessedAt: string | null;
  includeWip: boolean;
  /** The supplier it was sent to. Missing on an older response. */
  vendorName?: string | null;
}

interface ShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceType: "file" | "bom" | "release" | "part" | "package";
  resourceId: string;
  resourceName: string;
}

const RESOURCE_LABELS: Record<ShareDialogProps["resourceType"], string> = {
  file: "file",
  bom: "BOM",
  release: "release",
  part: "part",
  package: "package",
};

/** Summary of what a part share would actually contain. */
interface PartPackageSummary {
  files: Array<{ fileName: string; isPreliminary: boolean }>;
  filesWithheld: number;
  /** Linked files in folders the person making the link cannot open. */
  filesHidden: number;
  preliminaryCount: number;
}

// Expiry options map to a relative offset from "now". "never" serializes
// to a null expiresAt so the token never expires (the decision we agreed
// on earlier — respects the user's intent, visible picker overrides it).
type ExpiryOption = "never" | "1d" | "7d" | "30d";

const EXPIRY_LABELS: Record<ExpiryOption, string> = {
  never: "Never",
  "1d": "24 hours",
  "7d": "7 days",
  "30d": "30 days",
};

function computeExpiryIso(option: ExpiryOption): string | null {
  if (option === "never") return null;
  const now = Date.now();
  const days = option === "1d" ? 1 : option === "7d" ? 7 : 30;
  return new Date(now + days * 24 * 60 * 60 * 1000).toISOString();
}

export function ShareDialog({
  open,
  onOpenChange,
  resourceType,
  resourceId,
  resourceName,
}: ShareDialogProps) {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  // Track which row's activity panel is open. At most one open at a time
  // — keeps the dialog scrollable and avoids the "everyone expanded"
  // mess when there are many links.
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Form state for creating a new link
  const [label, setLabel] = useState("");
  const [expiry, setExpiry] = useState<ExpiryOption>("never");
  const [allowDownload, setAllowDownload] = useState(true);
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  // Part and file shares. Off by default and reset on every open — an
  // opt-in that persists between dialogs is one somebody eventually sends
  // without meaning to.
  const [includeWip, setIncludeWip] = useState(false);
  // Who it is for, from the Vendors list. Reset on every open, like the rest.
  const [vendorId, setVendorId] = useState<string | null>(null);
  const { data: vendors } = useFetch<VendorOption[]>(open ? "/api/vendors" : null);

  const loadLinks = useCallback(async () => {
    if (!resourceId) return;
    setLoading(true);
    try {
      const data = await fetchJson<ShareLink[]>(
        `/api/share-tokens?resourceType=${resourceType}&resourceId=${encodeURIComponent(resourceId)}`
      );
      // Revoked links are gone from the list; the rows stay in the database
      // for the audit trail. Expired ones are listed apart, below.
      setLinks(data.filter((l) => !l.revokedAt));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [resourceType, resourceId]);

  useEffect(() => {
    if (open) {
      void loadLinks();
      // Reset the form each time the dialog opens so stale state from a
      // prior create doesn't linger.
      setLabel("");
      setExpiry("never");
      setAllowDownload(true);
      setPassword("");
      setIncludeWip(false);
      setAcknowledgedFor(null);
      setVendorId(null);
    }
  }, [open, loadLinks]);

  // A part share resolves to the part's *released* files. Anything still in
  // WIP is left out, and the person about to send the link is the one who
  // needs to know that — a supplier told "here's the drawing package" and
  // given three of five documents is the exact failure this feature exists
  // to prevent.
  const { data: pkg } = useFetch<PartPackageSummary>(
    open && resourceType === "part"
      ? `/api/parts/${resourceId}/package?includeWip=${includeWip}`
      : null
  );

  // Parts, files and BOMs have a released/unreleased line to draw. A release
  // is history: everything in it was released.
  const hasReleaseState = resourceType !== "release";

  // What the sender should know before the link exists: it would open on
  // nothing, a change order is about to change it, the PDF going out is older
  // than its drawing (lib/share-check.ts). The route that makes the link reads
  // the same list and refuses one whose warnings were not acknowledged, so
  // this is the place to see them, not the only thing enforcing them.
  const {
    data: check,
    loading: checking,
    refetch: recheck,
  } = useFetch<{ findings: ShareFinding[] }>(
    open && hasReleaseState && resourceId
      ? `/api/share-tokens/check?resourceType=${resourceType}&resourceId=${encodeURIComponent(resourceId)}&includeWip=${includeWip}`
      : null
  );
  const findings = check?.findings ?? [];
  const warnings = findings.filter((f) => f.level === "confirm");
  // The tick is kept against the warnings it was given for. When they change
  // (work in progress toggled, an ECO approved meanwhile) it no longer counts.
  const warningKey = warnings.map((f) => f.key).join("|");
  const [acknowledgedFor, setAcknowledgedFor] = useState<string | null>(null);
  const acknowledged = warnings.length > 0 && acknowledgedFor === warningKey;

  // An expired link sat under "Active share links": a sender reading the
  // list could believe a supplier still had access.
  const activeLinks = links.filter((l) => shareLinkStatus(l) === "active");
  const expiredLinks = links.filter((l) => shareLinkStatus(l) === "expired");

  async function handleCreate() {
    setCreating(true);
    try {
      const body = {
        resourceType,
        resourceId,
        expiresAt: computeExpiryIso(expiry),
        allowDownload,
        password: password.trim() ? password : null,
        label: label.trim() || null,
        vendorId,
        ...(hasReleaseState ? { includeWip } : {}),
        acknowledged: acknowledged ? warnings.map((f) => f.key) : [],
      };
      const created = await fetchJson<ShareLink>("/api/share-tokens", {
        method: "POST",
        body,
      });
      setLinks((prev) => [created, ...prev]);
      setLabel("");
      setPassword("");
      setExpiry("never");
      setAllowDownload(true);
      setIncludeWip(false);
      setVendorId(null);
      // One tick, one link: the next one is asked again.
      setAcknowledgedFor(null);
      // Copy the new URL immediately — the whole point of opening this
      // dialog is usually "give me a link to paste somewhere."
      try {
        await navigator.clipboard.writeText(created.url);
        toast.success("Share link created and copied to clipboard");
      } catch {
        toast.success("Share link created");
      }
    } catch (err) {
      // 409: a warning appeared after the dialog loaded, or the list had not
      // arrived yet. Read it again so the person sees what the server saw.
      if ((err as { status?: number } | null)?.status === 409) void recheck();
      toast.error(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it by hand");
    }
  }

  async function handleRevoke(id: string) {
    const ok = await confirm({
      title: "Revoke this link?",
      description:
        "Anyone who has it, a supplier included, gets an error from now on. It cannot be turned back on; send a new link instead.",
      confirmLabel: "Revoke link",
    });
    if (!ok) return;
    try {
      await fetchJson(`/api/share-tokens/${id}`, { method: "DELETE" });
      setLinks((prev) => prev.filter((l) => l.id !== id));
      toast.success("Link revoked");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  function renderLink(link: ShareLink, active: boolean) {
    const isExpanded = expandedId === link.id;
    return (
      <Collapsible
        key={link.id}
        render={<li />}
        open={isExpanded}
        onOpenChange={(open) => setExpandedId(open ? link.id : null)}
        className="rounded-lg bg-fill"
      >
        <div className="flex items-center gap-2 px-3 py-2">
          <div className="flex-1 min-w-0 overflow-hidden">
            <div className="flex items-center gap-2">
              <code
                className={`text-xs truncate block min-w-0 ${active ? "" : "text-muted-foreground line-through"}`}
              >
                {link.url}
              </code>
              {link.hasPassword && <Lock className="w-3 h-3 text-muted-foreground shrink-0" />}
            </div>
            <div className="text-2xs text-muted-foreground flex flex-wrap gap-x-3 mt-0.5">
              {link.vendorName && (
                <span className="truncate max-w-45 font-medium text-foreground">
                  Sent to {link.vendorName}
                </span>
              )}
              {link.label && <span className="truncate max-w-45">{link.label}</span>}
              <CollapsibleTrigger
                className="inline-flex items-center gap-0.5 hover:text-foreground transition-colors"
                title="View access activity"
              >
                <DisclosureChevron className="w-3 h-3" />
                {link.accessCount} view{link.accessCount === 1 ? "" : "s"}
              </CollapsibleTrigger>
              <span>
                {link.expiresAt ? (
                  <>
                    {active ? "Expires" : "Expired"}{" "}
                    <FormattedDate date={link.expiresAt} variant="date" />
                  </>
                ) : (
                  "No expiry"
                )}
              </span>
              <span>{link.allowDownload ? "Download allowed" : "View only"}</span>
              {link.includeWip && (
                <span className="font-medium text-foreground">Includes work in progress</span>
              )}
              {/* Who to ask about a link, and how old it is. */}
              <span data-testid="share-link-created">
                Created <FormattedDate date={link.createdAt} variant="date" />
                {link.createdByName ? ` by ${link.createdByName}` : ""}
              </span>
            </div>
          </div>
          {active && (
            <>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => handleCopy(link.url)}
                title="Copy link"
              >
                <Copy className="w-4 h-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                onClick={() => window.open(link.url, "_blank", "noopener,noreferrer")}
                title="Open in new tab"
              >
                <ExternalLink className="w-4 h-4" />
              </Button>
            </>
          )}
          <Button
            size="icon"
            variant="ghost"
            onClick={() => handleRevoke(link.id)}
            title={active ? "Revoke link" : "Remove from this list"}
            className="text-destructive hover:text-destructive/80"
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
        <CollapsibleContent className="px-3 pb-2">
          <ShareActivityPanel tokenId={link.id} />
        </CollapsibleContent>
      </Collapsible>
    );
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Link className="w-5 h-5" />
              Share {RESOURCE_LABELS[resourceType]}
            </DialogTitle>
          </DialogHeader>

          <div className="text-sm text-muted-foreground -mt-2 mb-2 truncate">{resourceName}</div>

          {/* What the link will actually contain. Shown before the link is
            minted, because after it is sent it is too late. */}
          {hasReleaseState && (
            <div className="mb-2 space-y-2 rounded-lg bg-fill px-3 py-2 text-xs">
              {resourceType === "part" ? (
                <p className="text-muted-foreground">
                  Recipients see the{" "}
                  <strong className="font-medium text-foreground">
                    {includeWip ? "current" : "released"}
                  </strong>{" "}
                  documents for this part, and the link follows future revisions.
                  {!includeWip &&
                    " A document under revision stays in the package at its last released version."}
                </p>
              ) : resourceType === "package" ? (
                <p className="text-muted-foreground">
                  Recipients see everything in this package, each part, file and BOM as its own link
                  would show it:{" "}
                  <strong className="font-medium text-foreground">
                    {includeWip ? "current" : "released"}
                  </strong>{" "}
                  versions, following future revisions. What you add to the package later reaches
                  every link to it.
                </p>
              ) : resourceType === "bom" ? (
                <p className="text-muted-foreground">
                  Recipients see the{" "}
                  <strong className="font-medium text-foreground">
                    {includeWip ? "newest" : "released"}
                  </strong>{" "}
                  revision of this BOM, and the link follows it when a newer revision is{" "}
                  {includeWip ? "started" : "released"}.
                  {!includeWip &&
                    " A revision still in work stays hidden until it is released. If no revision has been released, recipients are told it isn't available yet."}{" "}
                  Cost is never shown. To send exactly what one change order shipped, share its
                  release instead.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Recipients see the{" "}
                  <strong className="font-medium text-foreground">
                    {includeWip ? "latest checked-in" : "last released"}
                  </strong>{" "}
                  version of this file, and the link follows future{" "}
                  {includeWip ? "check-ins" : "releases"}.
                  {!includeWip &&
                    " Edits checked in after a release stay hidden until they are released. If the file has never been released, recipients are told it isn't available yet."}
                </p>
              )}

              {/* An empty package is a warning beside the button, which asks for a tick. */}
              {resourceType === "part" && pkg && (
                <p className="text-muted-foreground">
                  {pkg.files.length} document{pkg.files.length === 1 ? "" : "s"} included
                  {pkg.preliminaryCount > 0 && (
                    <>
                      {" · "}
                      <span className="font-medium text-foreground">
                        {pkg.preliminaryCount} preliminary
                      </span>
                    </>
                  )}
                  {pkg.filesWithheld > 0 && (
                    <>
                      {" · "}
                      <span className="text-destructive">
                        {pkg.filesWithheld} withheld (not released, or obsolete)
                      </span>
                    </>
                  )}
                  {pkg.filesHidden > 0 && (
                    <>
                      {" · "}
                      {pkg.filesHidden} in folders you cannot open, not included
                    </>
                  )}
                </p>
              )}

              <label className="flex items-start gap-2 cursor-pointer pt-1">
                <Checkbox
                  id="share-include-wip"
                  checked={includeWip}
                  onCheckedChange={(c) => setIncludeWip(c === true)}
                  className="mt-0.5"
                />
                <span className="min-w-0">
                  <span className="block font-medium text-foreground">
                    Include work in progress
                  </span>
                  <span className="block text-muted-foreground">
                    For quoting before release. Recipients see a{" "}
                    <strong className="font-medium">PRELIMINARY: NOT FOR PRODUCTION</strong> label
                    on anything not released, and downloads prefix its filename. Recorded in the
                    audit log.
                  </span>
                </span>
              </label>
            </div>
          )}

          {/* ── Existing links ─────────────────────────────────────── */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-muted-foreground">
              Active share links
            </Label>
            {loading ? (
              <div className="text-sm text-muted-foreground py-4 text-center">Loading…</div>
            ) : activeLinks.length === 0 ? (
              <div className="text-sm text-muted-foreground py-4 text-center bg-fill rounded-lg">
                No active share links yet.
              </div>
            ) : (
              <ul className="space-y-2">{activeLinks.map((link) => renderLink(link, true))}</ul>
            )}
          </div>

          {expiredLinks.length > 0 && (
            <div className="mt-3 space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">
                Expired, no longer open to anyone
              </Label>
              <ul className="space-y-2">{expiredLinks.map((link) => renderLink(link, false))}</ul>
            </div>
          )}

          <Separator className="my-3" />

          {/* ── Create a new link ──────────────────────────────────── */}
          <div className="space-y-3">
            <Label className="text-xs font-semibold text-muted-foreground">Create a new link</Label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Supplier (optional)" htmlFor="share-vendor">
                <VendorPicker
                  id="share-vendor"
                  value={vendorId}
                  onChange={setVendorId}
                  vendors={vendors}
                />
              </Field>

              <Field label="Label (optional)" htmlFor="share-label">
                <Input
                  id="share-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. CM handoff, rev B"
                  maxLength={200}
                />
              </Field>

              <Field label="Expiry" htmlFor="share-expiry">
                <Select
                  value={expiry}
                  items={EXPIRY_LABELS}
                  onValueChange={(v) => setExpiry(v as ExpiryOption)}
                >
                  <SelectTrigger id="share-expiry">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(EXPIRY_LABELS) as ExpiryOption[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {EXPIRY_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Password (optional)" htmlFor="share-password">
                <Input
                  id="share-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Leave blank for no gate"
                  maxLength={200}
                  autoComplete="new-password"
                />
              </Field>

              <div className="space-y-1 sm:col-span-2">
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="share-download"
                    checked={allowDownload}
                    onCheckedChange={(v) => setAllowDownload(v === true)}
                  />
                  <Label htmlFor="share-download" className="text-sm font-normal cursor-pointer">
                    Allow viewers to download{" "}
                    {resourceType === "file"
                      ? "the file"
                      : resourceType === "bom"
                        ? "the BOM as a CSV"
                        : resourceType === "part" || resourceType === "package"
                          ? "the documents as a ZIP"
                          : "the release as a ZIP"}
                  </Label>
                </div>
                {/* "View only" removes the button. It cannot stop a browser
                  saving what it was sent to display, and a sender who
                  believes otherwise may share something they shouldn't. */}
                {!allowDownload &&
                  (resourceType === "file" ||
                    resourceType === "part" ||
                    resourceType === "package") && (
                    <p className="pl-6 text-xs text-muted-foreground">
                      View only hides the download button. A viewer can still save a PDF, image or
                      3D model their browser displays, so don&apos;t rely on it to keep a file from
                      being copied.
                    </p>
                  )}
              </div>
            </div>

            {/* Beside the button, because this is where the decision is made. */}
            {findings.length > 0 && (
              <div
                role="status"
                data-testid="share-findings"
                className="space-y-2 rounded-lg bg-fill px-3 py-2 text-xs"
              >
                <ul className="space-y-1.5">
                  {findings.map((f) =>
                    f.level === "confirm" ? (
                      <li key={f.key} className="flex items-start gap-1.5 font-medium text-warning">
                        <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0">{f.message}</span>
                      </li>
                    ) : (
                      <li key={f.key} className="flex items-start gap-1.5 text-muted-foreground">
                        <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0">{f.message}</span>
                      </li>
                    )
                  )}
                </ul>
                {warnings.length > 0 && (
                  <label className="flex cursor-pointer items-start gap-2">
                    <Checkbox
                      id="share-acknowledge"
                      checked={acknowledged}
                      onCheckedChange={(c) => setAcknowledgedFor(c === true ? warningKey : null)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0 font-medium text-foreground">
                      I have read {warnings.length === 1 ? "this warning" : "these warnings"}.
                      Create the link anyway. Recorded in the audit log.
                    </span>
                  </label>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button
                onClick={handleCreate}
                disabled={creating || checking || (warnings.length > 0 && !acknowledged)}
              >
                {creating ? "Creating…" : "Create link"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </>
  );
}
