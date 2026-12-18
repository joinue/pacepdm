"use client";

import { useEffect, useState } from "react";
import NextLink from "next/link";
import { toast } from "sonner";
import { Link2, Trash2 } from "@/components/icons";
import { ShareDialog } from "@/components/share/share-dialog";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useFetch } from "@/hooks/use-fetch";
import { errorMessage, fetchJson } from "@/lib/api-client";

interface PackageItem {
  id: string;
  itemType: "part" | "file" | "bom";
  itemId: string;
  name: string;
  revision: string | null;
  href: string | null;
}

interface PackageDetail {
  id: string;
  name: string;
  note: string | null;
  items: PackageItem[];
  /** Files in folders the reader cannot open: counted, never named. */
  hiddenCount: number;
}

const TYPE_LABELS: Record<PackageItem["itemType"], string> = {
  part: "Part",
  file: "File",
  bom: "BOM",
};

/**
 * One share package: what is in it, its name and note, a link for a supplier,
 * and deleting it. Items are added from a part ("Add to package") or from a
 * selection in the vault ("Share"), where the records are.
 */
export function PackageSheet({
  packageId,
  onClose,
  onChanged,
}: {
  packageId: string | null;
  onClose: () => void;
  /** Something about the package changed: the list behind it is out of date. */
  onChanged: () => void;
}) {
  const { data, loading, error, setData } = useFetch<PackageDetail>(
    packageId ? `/api/share-packages/${packageId}` : null
  );
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    setName(data?.name ?? "");
    setNote(data?.note ?? "");
  }, [data?.name, data?.note]);

  const dirty = !!data && (name.trim() !== data.name || (note.trim() || null) !== data.note);

  async function patch(body: Record<string, unknown>, done: string) {
    if (!packageId) return;
    setSaving(true);
    try {
      const next = await fetchJson<PackageDetail>(`/api/share-packages/${packageId}`, {
        method: "PATCH",
        body,
      });
      setData(next);
      onChanged();
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: PackageItem) {
    const ok = await confirm({
      title: `Take ${item.name} out of the package?`,
      description:
        "Every link to this package stops showing it at once, including links already sent.",
      confirmLabel: "Take it out",
    });
    if (ok) await patch({ remove: [item.id] }, `${item.name} taken out`);
  }

  async function deletePackage() {
    if (!packageId || !data) return;
    const ok = await confirm({
      title: `Delete "${data.name}"?`,
      description:
        "Its links are revoked: anyone who has one, a supplier included, gets an error from now on. The parts and files in it are not touched.",
      confirmLabel: "Delete package",
    });
    if (!ok) return;
    try {
      const result = await fetchJson<{ linksRevoked: number }>(`/api/share-packages/${packageId}`, {
        method: "DELETE",
      });
      toast.success(
        result.linksRevoked > 0
          ? `Package deleted, and ${result.linksRevoked} link${result.linksRevoked === 1 ? "" : "s"} revoked`
          : "Package deleted"
      );
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <>
      {confirmDialog}
      <Sheet open={!!packageId} onOpenChange={(open) => !open && onClose()}>
        <SheetContent className="flex flex-col overflow-hidden sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{data?.name ?? "Package"}</SheetTitle>
            <SheetDescription>
              One link carries everything here. Make one for each supplier.
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 space-y-5 overflow-y-auto px-4 pb-6">
            {error ? (
              <p className="text-sm text-destructive">{errorMessage(error)}</p>
            ) : loading && !data ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            ) : data ? (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => setSharing(true)}>
                    <Link2 className="mr-2 size-3.5" /> Make a link
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    onClick={() => void deletePackage()}
                  >
                    <Trash2 className="mr-2 size-3.5" /> Delete package
                  </Button>
                </div>

                <div className="space-y-3">
                  <Field label="Name" htmlFor="package-name">
                    <Input
                      id="package-name"
                      value={name}
                      maxLength={200}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </Field>
                  <Field
                    label="Note (optional)"
                    htmlFor="package-note"
                    hint="Shown to the recipient above the list."
                  >
                    <Textarea
                      id="package-note"
                      value={note}
                      maxLength={2000}
                      rows={3}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </Field>
                  {dirty && (
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        disabled={saving || !name.trim()}
                        onClick={() =>
                          void patch(
                            { name: name.trim(), note: note.trim() || null },
                            "Package saved"
                          )
                        }
                      >
                        {saving ? "Saving…" : "Save"}
                      </Button>
                    </div>
                  )}
                </div>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">
                    In this package ({data.items.length + data.hiddenCount})
                  </h3>
                  {data.items.length === 0 && data.hiddenCount === 0 ? (
                    <EmptyState
                      title="Nothing in it yet"
                      description='Add a part with "Add to package" on its panel, or select files in the vault and choose Share.'
                    />
                  ) : (
                    <ul className="divide-y divide-border rounded-lg bg-card shadow-soft">
                      {data.items.map((item) => (
                        <li
                          key={item.id}
                          data-testid="package-item"
                          className="flex items-center gap-2 px-3 py-2 text-sm"
                        >
                          <span className="w-10 shrink-0 text-xs text-muted-foreground">
                            {TYPE_LABELS[item.itemType]}
                          </span>
                          <span className="min-w-0 flex-1">
                            {item.href ? (
                              <NextLink
                                href={item.href}
                                className="block min-w-0 underline-offset-2 hover:underline"
                              >
                                <MiddleTruncate text={item.name} />
                              </NextLink>
                            ) : (
                              <MiddleTruncate text={item.name} className="text-muted-foreground" />
                            )}
                          </span>
                          {item.revision && (
                            <span className="shrink-0 font-mono text-xs text-muted-foreground">
                              rev {item.revision}
                            </span>
                          )}
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Take ${item.name} out`}
                            title="Take it out of the package"
                            disabled={saving}
                            onClick={() => void remove(item)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {data.hiddenCount > 0 && (
                    <p className="text-xs text-muted-foreground">
                      And {data.hiddenCount} file{data.hiddenCount === 1 ? "" : "s"} in folders you
                      cannot open. A link you make leaves them out.
                    </p>
                  )}
                </section>
              </>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
      {data && (
        <ShareDialog
          open={sharing}
          onOpenChange={(open) => {
            setSharing(open);
            if (!open) onChanged();
          }}
          resourceType="package"
          resourceId={data.id}
          resourceName={data.name}
        />
      )}
    </>
  );
}
