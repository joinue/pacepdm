"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, AlertCircle } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useFetch } from "@/hooks/use-fetch";
import { ApiError, errorMessage, fetchJson } from "@/lib/api-client";
import type { ShareFinding } from "@/lib/share-check";
import type { PackageItemType } from "@/lib/share-package";
import { ShareDialog } from "./share-dialog";

const NEW = "new";

interface PackageSummary {
  id: string;
  name: string;
  itemCount: number;
  activeLinkCount: number;
}

/**
 * Put parts, files or BOMs into a share package, new or existing, so one link
 * can carry them all to a supplier (docs/plans/share-packages.md, Step 3).
 *
 * A new package goes straight on to its share dialog. Adding to one that
 * already has working links sends the addition to every supplier holding one,
 * so the server answers with the warnings for what is being added and this
 * asks for the same tick a new link does.
 */
export function AddToPackageDialog({
  open,
  onOpenChange,
  items,
  what,
  defaultName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: readonly { itemType: PackageItemType; itemId: string }[];
  /** What is being added, as a person reads it: "RVW-1001", "3 files". */
  what: string;
  /** The new package's name until the person types one. */
  defaultName: string;
}) {
  const { data: packages } = useFetch<PackageSummary[]>(open ? "/api/share-packages" : null);
  const [target, setTarget] = useState<string>(NEW);
  const [name, setName] = useState(defaultName);
  const [saving, setSaving] = useState(false);
  const [findings, setFindings] = useState<ShareFinding[] | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [sharing, setSharing] = useState<{ id: string; name: string } | null>(null);
  // One key per attempt to create, so a retried click makes one package.
  const requestKey = useRef<string>("");

  useEffect(() => {
    if (!open) return;
    setTarget(NEW);
    setName(defaultName);
    setFindings(null);
    setAcknowledged(false);
    requestKey.current = crypto.randomUUID();
  }, [open, defaultName]);

  const chosen = packages?.find((p) => p.id === target) ?? null;
  const warnings = findings?.filter((f) => f.level === "confirm") ?? [];

  async function submit() {
    setSaving(true);
    try {
      if (target === NEW) {
        const created = await fetchJson<{ id: string; name: string }>("/api/share-packages", {
          method: "POST",
          headers: { "idempotency-key": requestKey.current },
          body: { name: name.trim(), items },
        });
        onOpenChange(false);
        toast.success(`Package "${created.name}" made. Now make a link for each supplier.`);
        setSharing(created);
        return;
      }
      await fetchJson(`/api/share-packages/${target}`, {
        method: "PATCH",
        body: {
          add: items,
          acknowledged: acknowledged ? warnings.map((f) => f.key) : [],
        },
      });
      onOpenChange(false);
      toast.success(`Added ${what} to "${chosen?.name ?? "the package"}".`);
    } catch (err) {
      // 409: the package has working links and what is being added has
      // warnings. Show them, and ask for the tick.
      if (err instanceof ApiError && err.status === 409) {
        const details = err.details as { details?: { findings?: ShareFinding[] } } | undefined;
        const listed = details?.details?.findings;
        if (listed) {
          setFindings(listed);
          setAcknowledged(false);
        }
      }
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add {what} to a package</DialogTitle>
          </DialogHeader>
          <p className="-mt-2 text-sm text-muted-foreground">
            A package is one link that carries several parts, files and BOMs. Each supplier gets
            their own link to it.
          </p>

          <div className="space-y-3">
            <Field label="Package" htmlFor="package-target">
              <Select
                value={target}
                onValueChange={(v) => {
                  setTarget(String(v ?? NEW));
                  setFindings(null);
                }}
              >
                <SelectTrigger id="package-target" className="w-full min-w-0">
                  <SelectValue>
                    {(selected) =>
                      selected === NEW
                        ? "New package"
                        : (packages?.find((p) => p.id === selected)?.name ?? "Package")
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} align="start" className="max-w-96">
                  <SelectItem value={NEW}>New package</SelectItem>
                  {(packages ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      <span className="whitespace-normal">
                        {p.name}{" "}
                        <span className="text-muted-foreground">
                          · {p.itemCount} item{p.itemCount === 1 ? "" : "s"}
                          {p.activeLinkCount > 0
                            ? ` · ${p.activeLinkCount} working link${p.activeLinkCount === 1 ? "" : "s"}`
                            : ""}
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            {target === NEW ? (
              <Field label="Name" htmlFor="package-name">
                <Input
                  id="package-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={200}
                  placeholder="e.g. Bracket assembly RFQ"
                />
              </Field>
            ) : (
              chosen &&
              chosen.activeLinkCount > 0 && (
                <p className="text-xs text-muted-foreground">
                  This package has {chosen.activeLinkCount} working link
                  {chosen.activeLinkCount === 1 ? "" : "s"}. Whoever holds one sees what you add
                  straight away.
                </p>
              )
            )}

            {findings && findings.length > 0 && (
              <div role="status" className="space-y-2 rounded-lg bg-fill px-3 py-2 text-xs">
                <ul className="space-y-1.5">
                  {findings.map((f) => (
                    <li
                      key={f.key}
                      className={
                        f.level === "confirm"
                          ? "flex items-start gap-1.5 font-medium text-warning"
                          : "flex items-start gap-1.5 text-muted-foreground"
                      }
                    >
                      {f.level === "confirm" ? (
                        <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0">{f.message}</span>
                    </li>
                  ))}
                </ul>
                {warnings.length > 0 && (
                  <label className="flex cursor-pointer items-start gap-2">
                    <Checkbox
                      checked={acknowledged}
                      onCheckedChange={(c) => setAcknowledged(c === true)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0 font-medium text-foreground">
                      I have read {warnings.length === 1 ? "this warning" : "these warnings"}. Add
                      it anyway. Recorded in the audit log.
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={
                saving || (target === NEW && !name.trim()) || (warnings.length > 0 && !acknowledged)
              }
            >
              {saving ? "Saving…" : target === NEW ? "Make package" : "Add to package"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {sharing && (
        <ShareDialog
          open
          onOpenChange={(next) => {
            if (!next) setSharing(null);
          }}
          resourceType="package"
          resourceId={sharing.id}
          resourceName={sharing.name}
        />
      )}
    </>
  );
}
