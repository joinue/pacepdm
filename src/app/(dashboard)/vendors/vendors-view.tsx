"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useFetch } from "@/hooks/use-fetch";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataToolbar } from "@/components/ui/data-toolbar";
import { sortRows, useTableSort } from "@/hooks/use-table-sort";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableSortHead,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  ArrowUpRight,
  ExternalLink,
  ImageDown,
  Loader2,
  Mail,
  MoreHorizontal,
  Package,
  Pencil,
  Phone,
  Plus,
  SearchX,
  ShareLinksIcon,
  Trash2,
  User,
  VendorsIcon,
} from "@/components/icons";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { toast } from "sonner";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeleton } from "@/components/ui/page-skeleton";
import { cn } from "@/lib/utils";
import { useRecordCrumb } from "@/components/layout/record-crumb";
import { PageContainer } from "@/components/ui/page-container";
import { EntityThumbnail, ThumbnailPicker } from "@/components/ui/entity-thumbnail";
import { ImportVendorsButton } from "./components/import-vendors-button";
import { fetchJson, uploadFile, errorMessage } from "@/lib/api-client";
import { vendorsListUrl } from "./initial-requests";
import { VENDOR_PARAM } from "@/lib/vendor-links";

interface Vendor {
  id: string;
  name: string;
  website: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  partCount?: number;
  /** Signed URL for the vendor's logo, or null. See src/lib/thumbnails.ts. */
  thumbnailUrl?: string | null;
}

interface VendorPartLink {
  id: string;
  partId: string;
  vendorPartNumber: string | null;
  unitCost: number | null;
  currency: string | null;
  leadTimeDays: number | null;
  isPrimary: boolean;
  part: { id: string; partNumber: string; name: string } | null;
}

interface VendorDetail extends Vendor {
  usedBy: VendorPartLink[];
}

/**
 * "www.mcmaster.com/x" -> { href: "https://www.mcmaster.com/x", domain: "mcmaster.com" }.
 * A website saved without a scheme would otherwise link relative to this page.
 */
function websiteLink(website: string | null): { href: string; domain: string } | null {
  if (!website) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(website) ? website : `https://${website}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return { href: url.href, domain: url.hostname.replace(/^www\./, "") };
  } catch {
    return null;
  }
}

const EMPTY_FORM = {
  name: "",
  website: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  notes: "",
};

export function VendorsView() {
  const { can } = usePermissions();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  // Edit dialog handles both create and update — `editingId` discriminates
  const [showDialog, setShowDialog] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Logo chosen in the dialog. Held until save, because a vendor being created
  // has no id to upload against yet — the same two-step the part form uses.
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoCleared, setLogoCleared] = useState(false);

  // Detail sheet — shows contact info + parts linked to this vendor
  const [detailVendorId, setDetailVendorId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // Local debounce — keeps the search snappy without re-running on every
  // keystroke. 250ms matches the parts-page vendor picker for consistency.
  // The debounced value feeds the fetch URL, so the initial load (empty
  // query, all vendors) needs no separate effect.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(searchQuery), 250);
    return () => clearTimeout(id);
  }, [searchQuery]);

  // Built by `vendorsListUrl`, which the server page also uses to preload the
  // first request. Do not assemble this URL by hand here.
  const vendorsUrl = vendorsListUrl(debouncedQuery);
  const { data: vendorData, loading, error, refetch: loadVendors } = useFetch<Vendor[]>(vendorsUrl);
  // The whole list is here (the route pages through every vendor), so it
  // sorts in the browser.
  const { sort, toggle: toggleSort } = useTableSort<"name" | "parts">({ key: "name", dir: "asc" });
  const vendors = useMemo(
    () =>
      sortRows(vendorData ?? [], sort, {
        name: (v) => v.name,
        parts: (v) => v.partCount ?? 0,
      }),
    [vendorData, sort]
  );

  // Detail is keyed off the selected id, so opening the sheet is a URL
  // change rather than a hand-rolled fetch — and switching vendors quickly
  // aborts the previous request instead of racing it.
  const { data: detailVendor, loading: detailLoading } = useFetch<VendorDetail>(
    detailVendorId ? `/api/vendors/${detailVendorId}` : null
  );

  function openDetail(v: Vendor) {
    setDetailVendorId(v.id);
    setDetailOpen(true);
  }

  // `/vendors?vendor=<id>` opens that vendor: how a search result arrives.
  // Followed once per link, and taken out of the address when the panel
  // closes, so a reload does not open it again. Written with replaceState and
  // a null state, not the router (docs/decisions/perceived-performance.md).
  const linkedVendorId = useSearchParams().get(VENDOR_PARAM);
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (!linkedVendorId) {
      followed.current = null;
      return;
    }
    if (followed.current === linkedVendorId) return;
    followed.current = linkedVendorId;
    queueMicrotask(() => {
      setDetailVendorId(linkedVendorId);
      setDetailOpen(true);
    });
  }, [linkedVendorId]);

  function setDetailOpenAndLink(open: boolean) {
    setDetailOpen(open);
    if (!open && new URL(window.location.href).searchParams.has(VENDOR_PARAM)) {
      window.history.replaceState(null, "", "/vendors");
    }
  }

  // The open vendor's name is the header trail's last crumb: "Vendors > Acme".
  // "Vendors" above it closes the sheet.
  const closeDetail = useCallback(() => setDetailOpenAndLink(false), []);
  useRecordCrumb(
    detailOpen && detailVendor?.id === detailVendorId ? detailVendor?.name : null,
    closeDetail
  );

  /** Drop any pending logo choice and release the object URL behind it. */
  const resetLogo = useCallback((existingUrl: string | null = null) => {
    setLogoFile(null);
    setLogoPreview((prev) => {
      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
      return existingUrl;
    });
    setLogoCleared(false);
  }, []);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    resetLogo();
    setShowDialog(true);
  }

  function openEdit(v: Vendor) {
    setEditingId(v.id);
    setForm({
      name: v.name,
      website: v.website ?? "",
      contactName: v.contactName ?? "",
      contactEmail: v.contactEmail ?? "",
      contactPhone: v.contactPhone ?? "",
      notes: v.notes ?? "",
    });
    resetLogo(v.thumbnailUrl ?? null);
    setShowDialog(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const vendor = await fetchJson<Vendor>(
        editingId ? `/api/vendors/${editingId}` : "/api/vendors",
        { method: editingId ? "PUT" : "POST", body: form }
      );

      // The logo is a second request against the saved vendor. A failure here
      // is reported on its own — the vendor itself did save, and telling the
      // user otherwise would send them back to re-enter the form.
      if (logoFile) {
        try {
          await uploadFile(`/api/vendors/${vendor.id}/thumbnail`, logoFile);
        } catch (err) {
          toast.error(`Vendor saved, but the logo did not upload: ${errorMessage(err)}`);
        }
      } else if (editingId && logoCleared) {
        try {
          await fetchJson(`/api/vendors/${vendor.id}/thumbnail`, { method: "DELETE" });
        } catch (err) {
          toast.error(`Vendor saved, but the logo was not removed: ${errorMessage(err)}`);
        }
      }

      toast.success(editingId ? "Vendor updated" : "Vendor created");
      setShowDialog(false);
      resetLogo();
      void loadVendors();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  /** Take the logo from the icon the vendor's own website publishes. */
  async function handleLogoFromWebsite(v: Vendor) {
    const id = toast.loading(`Fetching ${v.name}'s logo from its website…`);
    try {
      await fetchJson(`/api/vendors/${v.id}/logo-from-website`, { method: "POST" });
      toast.success(`Logo set for ${v.name}.`, { id });
      void loadVendors();
    } catch (err) {
      toast.error(errorMessage(err), { id });
    }
  }

  async function handleDelete(v: Vendor) {
    if (!confirm(`Delete vendor "${v.name}"? This cannot be undone.`)) return;
    try {
      await fetchJson(`/api/vendors/${v.id}`, { method: "DELETE" });
      toast.success("Vendor deleted");
      void loadVendors();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const noVendors = !!vendorData && !error && vendors.length === 0 && !debouncedQuery;

  return (
    <PageContainer>
      <PageHeader
        help={<HelpButton article="vendors/vendors" label="How vendors work" />}
        title="Vendors"
        description="Who supplies your parts, and how to reach them."
        actions={
          <>
            <ImportVendorsButton onImported={() => void loadVendors()} />
            {/* Left to the empty state while there are none (see EmptyState). */}
            {!noVendors && (
              <HeaderAction icon={Plus} label="New Vendor" shortLabel="New" onClick={openCreate} />
            )}
          </>
        }
      />

      <DataToolbar
        search={{
          value: searchQuery,
          onChange: setSearchQuery,
          placeholder: "Search vendors",
          label: "Search vendors by name",
        }}
      />

      {/* First load only: `useFetch` reports every refetch as loading, and
          each search keystroke used to swap the table for a spinner. */}
      {loading && !vendorData ? (
        <TableSkeleton rows={8} columns={4} flat />
      ) : error ? (
        <p className="py-12 text-center text-sm text-destructive">{errorMessage(error)}</p>
      ) : vendors.length === 0 ? (
        debouncedQuery ? (
          <EmptyState
            icon={SearchX}
            title="No vendors match your search"
            description="Try another name."
          />
        ) : (
          <EmptyState
            icon={VendorsIcon}
            title="No vendors yet"
            help={<HelpArticleLink article="vendors/vendors">How vendors work</HelpArticleLink>}
            description="Add one, then link it to the parts it supplies."
            action={
              <Button size="sm" onClick={openCreate}>
                <Plus className="w-4 h-4 mr-2" />
                New Vendor
              </Button>
            }
          />
        )
      ) : (
        <div className={cn("transition-opacity duration-150", loading && "opacity-60")}>
          {/* Fixed widths, so the columns hold still while a search narrows
              the rows. Contact drops below `sm` and Website below `md`; the
              name cell then carries the contact on a second line. */}
          <Table variant="flat" className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableSortHead sortKey="name" sort={sort} onSort={toggleSort}>
                  Name
                </TableSortHead>
                <TableHead className="hidden w-64 sm:table-cell">Contact</TableHead>
                <TableHead className="hidden w-48 md:table-cell">Website</TableHead>
                <TableSortHead
                  sortKey="parts"
                  sort={sort}
                  onSort={toggleSort}
                  firstDir="desc"
                  align="right"
                  className="w-20"
                >
                  Parts
                </TableSortHead>
                <TableHead className="w-10">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vendors.map((v) => {
                const site = websiteLink(v.website);
                const contactLine = v.contactName || v.contactEmail || v.contactPhone;
                return (
                  <TableRow
                    key={v.id}
                    className="cursor-pointer"
                    data-state={detailOpen && detailVendorId === v.id ? "selected" : undefined}
                    onClick={() => openDetail(v)}
                  >
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-3">
                        <EntityThumbnail src={v.thumbnailUrl} kind="vendor" size="sm" />
                        <div className="min-w-0">
                          {/* A real button, so the row opens from the keyboard too. */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetail(v);
                            }}
                            className="block max-w-full truncate text-left font-medium focus-visible:underline focus-visible:outline-none"
                            title={v.name}
                          >
                            {v.name}
                          </button>
                          {contactLine && (
                            <p className="truncate text-xs text-muted-foreground sm:hidden">
                              {contactLine}
                            </p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {contactLine ? (
                        <div className="min-w-0">
                          <p className="truncate">{contactLine}</p>
                          {v.contactName && (v.contactEmail || v.contactPhone) && (
                            <p className="truncate text-xs text-muted-foreground">
                              {v.contactEmail || v.contactPhone}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {site ? (
                        <a
                          href={site.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex max-w-full items-center gap-1 text-muted-foreground hover:text-foreground"
                          title={v.website ?? undefined}
                        >
                          <span className="truncate">{site.domain}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell
                      className={cn(
                        "text-right tabular-nums",
                        !v.partCount && "text-muted-foreground"
                      )}
                    >
                      {v.partCount ?? 0}
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Actions for ${v.name}`}
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </Button>
                          }
                        />
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => openEdit(v)}>
                            <Pencil className="w-3.5 h-3.5 mr-2" /> Edit
                          </DropdownMenuItem>
                          {v.website ? (
                            <DropdownMenuItem onClick={() => void handleLogoFromWebsite(v)}>
                              <ImageDown className="w-3.5 h-3.5 mr-2" /> Get logo from website
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuItem
                            onClick={() => handleDelete(v)}
                            className="text-destructive"
                          >
                            <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Sheet open={detailOpen} onOpenChange={setDetailOpenAndLink}>
        <SheetContent className="sm:max-w-xl flex flex-col overflow-hidden">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2.5">
              <EntityThumbnail src={detailVendor?.thumbnailUrl} kind="vendor" size="sm" />
              {detailVendor?.name || "Vendor"}
            </SheetTitle>
            <SheetDescription>Contact details and parts sourced from this vendor.</SheetDescription>
          </SheetHeader>

          {detailLoading || !detailVendor ? (
            <div className="flex-1 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-5">
              <div className="space-y-2 text-sm">
                {detailVendor.website && (
                  <a
                    href={detailVendor.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 text-primary hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {detailVendor.website}
                  </a>
                )}
                {detailVendor.contactName && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <User className="w-3.5 h-3.5" />
                    {detailVendor.contactName}
                  </div>
                )}
                {detailVendor.contactEmail && (
                  <a
                    href={`mailto:${detailVendor.contactEmail}`}
                    className="flex items-center gap-2 text-muted-foreground hover:text-foreground"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {detailVendor.contactEmail}
                  </a>
                )}
                {detailVendor.contactPhone && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Phone className="w-3.5 h-3.5" />
                    {detailVendor.contactPhone}
                  </div>
                )}
                {detailVendor.notes && (
                  <p className="text-muted-foreground whitespace-pre-wrap pt-1">
                    {detailVendor.notes}
                  </p>
                )}
                {!detailVendor.website &&
                  !detailVendor.contactName &&
                  !detailVendor.contactEmail &&
                  !detailVendor.contactPhone &&
                  !detailVendor.notes && (
                    <p className="text-xs text-muted-foreground italic">
                      No contact details on file.
                    </p>
                  )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5" />
                    Linked parts
                  </h3>
                  <Badge variant="secondary">{detailVendor.usedBy.length}</Badge>
                </div>

                {detailVendor.usedBy.length === 0 ? (
                  <Card>
                    <CardContent className="py-6 text-center text-xs text-muted-foreground">
                      No parts are linked to this vendor yet.
                    </CardContent>
                  </Card>
                ) : (
                  <Card className="overflow-hidden">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Part</TableHead>
                          <TableHead>Vendor P/N</TableHead>
                          <TableHead className="text-right">Cost</TableHead>
                          <TableHead className="text-right">Lead</TableHead>
                          <TableHead className="w-8" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {detailVendor.usedBy.map((link) => (
                          <TableRow key={link.id}>
                            <TableCell className="font-medium">
                              {link.part ? (
                                <div className="flex flex-col">
                                  <span className="flex items-center gap-1.5">
                                    {link.part.partNumber}
                                    {link.isPrimary && (
                                      <Badge variant="info" className="text-3xs px-1 py-0">
                                        Primary
                                      </Badge>
                                    )}
                                  </span>
                                  <span className="text-xs text-muted-foreground truncate max-w-45">
                                    {link.part.name}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-muted-foreground italic">Unknown part</span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs">
                              {link.vendorPartNumber || (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-right">
                              {link.unitCost != null ? (
                                `${link.currency || ""} ${Number(link.unitCost).toFixed(2)}`.trim()
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-xs text-right">
                              {link.leadTimeDays != null ? (
                                `${link.leadTimeDays}d`
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {link.part && (
                                <Link
                                  href={`/parts?partId=${link.part.id}`}
                                  className="text-muted-foreground hover:text-foreground inline-flex"
                                  aria-label="Open part"
                                >
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </Link>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Card>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDetailOpenAndLink(false);
                    if (detailVendor) openEdit(detailVendor);
                  }}
                >
                  <Pencil className="w-3.5 h-3.5 mr-2" /> Edit vendor
                </Button>
                {/* What this supplier has been sent, on the Shared page. */}
                {can(PERMISSIONS.SHARE_CREATE) && detailVendor && (
                  <Link
                    href={`/shared?${can(PERMISSIONS.ADMIN_SETTINGS) ? "who=everyone&" : ""}vendor=${detailVendor.id}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <ShareLinksIcon className="w-3.5 h-3.5 mr-2" /> Links sent to this vendor
                  </Link>
                )}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Vendor" : "New Vendor"}</DialogTitle>
            <DialogDescription>
              {editingId
                ? "Update vendor details. Renaming affects everywhere this vendor is used."
                : "Add a vendor that can be linked to parts."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave}>
            <div className="space-y-4 py-4">
              <div className="flex items-start gap-3">
                <ThumbnailPicker
                  src={logoPreview}
                  kind="vendor"
                  size="lg"
                  label="Choose a vendor logo"
                  onSelect={(file) => {
                    setLogoFile(file);
                    setLogoPreview((prev) => {
                      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
                      return URL.createObjectURL(file);
                    });
                    setLogoCleared(false);
                  }}
                  onRemove={() => {
                    setLogoFile(null);
                    setLogoPreview((prev) => {
                      if (prev?.startsWith("blob:")) URL.revokeObjectURL(prev);
                      return null;
                    });
                    setLogoCleared(true);
                  }}
                />
                <Field label="Logo" className="flex-1 min-w-0">
                  <p className="text-2xs text-muted-foreground">
                    Click the tile to {logoPreview ? "replace" : "upload"}. Saved when you save the
                    vendor.
                  </p>
                </Field>
              </div>
              <Field label="Name">
                <Input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="McMaster-Carr"
                  required
                />
              </Field>
              <Field label="Website">
                <Input
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://..."
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Contact Name">
                  <Input
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                  />
                </Field>
                <Field label="Contact Email">
                  <Input
                    type="email"
                    value={form.contactEmail}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                  />
                </Field>
              </div>
              <Field label="Contact Phone">
                <Input
                  value={form.contactPhone}
                  onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                />
              </Field>
              <Field label="Notes">
                <Input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Optional notes..."
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowDialog(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !form.name.trim()}>
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : editingId ? (
                  "Save"
                ) : (
                  "Create"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
