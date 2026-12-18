"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { useState } from "react";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Pencil, Plus, Tag, Trash2, X } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "sonner";
import { HeaderAction, PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";
import {
  METADATA_FIELD_TYPES,
  METADATA_FIELD_TYPE_HINTS,
  METADATA_FIELD_TYPE_LABELS,
  metadataFieldTypeLabel,
  planOptionEdit,
  type MetadataFieldType,
} from "@/lib/metadata-fields";
import { UnitPicker } from "./unit-picker";

interface MetadataField {
  id: string;
  name: string;
  fieldType: string;
  options: string[] | null;
  unit: string | null;
  sortOrder: number;
}

/** One row of the options editor: what it says now, and what it started as. */
interface OptionRow {
  key: number;
  from: string | null;
  to: string;
}

/** What the dialog is doing: adding a field, or editing one. */
type Editing = { kind: "create" } | { kind: "edit"; field: MetadataField };

export function MetadataClient({ fields: initialFields }: { fields: MetadataField[] }) {
  const [fields, setFields] = useState(initialFields);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  async function handleDelete(field: MetadataField) {
    const ok = await confirm({
      title: `Delete ${field.name}?`,
      description: "The field and every file's value in it are removed. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!ok) return;
    try {
      await fetchJson("/api/metadata-fields", { method: "DELETE", body: { fieldId: field.id } });
      setFields((prev) => prev.filter((f) => f.id !== field.id));
      toast.success(`${field.name} deleted`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <PageContainer>
      <PageHeader
        help={
          <HelpButton article="workspace-admin/metadata-fields" label="How metadata fields work" />
        }
        title="Metadata Fields"
        description="Properties every file carries, filled in on its Properties tab. Issues have their own fields, set in Settings."
        actions={
          <HeaderAction
            icon={Plus}
            label="Add Field"
            shortLabel="Add"
            onClick={() => setEditing({ kind: "create" })}
          />
        }
      />

      {fields.length === 0 ? (
        <EmptyState
          icon={Tag}
          title="No fields yet"
          help={
            <HelpArticleLink article="workspace-admin/metadata-fields">
              How metadata fields work
            </HelpArticleLink>
          }
          description="Add a field to give every file a property of your own, like heat treatment or finish."
        />
      ) : (
        <Table variant="flat" className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead className="w-28 sm:w-36">Type</TableHead>
              <TableHead className="hidden md:table-cell">Options or unit</TableHead>
              <TableHead className="w-20">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fields.map((field) => {
              const detail =
                field.fieldType === "SELECT"
                  ? (field.options ?? []).join(", ")
                  : field.fieldType === "NUMBER"
                    ? field.unit || "No unit"
                    : "—";
              return (
                <TableRow key={field.id}>
                  <TableCell>
                    <span className="block truncate font-medium" title={field.name}>
                      {field.name}
                    </span>
                  </TableCell>
                  <TableCell>{metadataFieldTypeLabel(field.fieldType)}</TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    <span className="block truncate" title={detail}>
                      {detail}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Edit ${field.name}`}
                        title="Edit field"
                        onClick={() => setEditing({ kind: "edit", field })}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="text-destructive"
                        aria-label={`Delete ${field.name}`}
                        title="Delete field"
                        onClick={() => void handleDelete(field)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {editing && (
        <FieldDialog
          key={editing.kind === "edit" ? editing.field.id : "create"}
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setFields((prev) =>
              prev.some((f) => f.id === saved.id)
                ? prev.map((f) => (f.id === saved.id ? saved : f))
                : [...prev, saved]
            );
            setEditing(null);
          }}
        />
      )}

      {confirmDialog}
    </PageContainer>
  );
}

let nextKey = 0;
const optionRow = (from: string | null): OptionRow => ({ key: nextKey++, from, to: from ?? "" });

/**
 * Add a field, or edit one. A field's type is fixed once it exists: every
 * file's value was written for it. Renaming a dropdown option carries the
 * files that chose it; removing one leaves it on those files until changed.
 */
function FieldDialog({
  editing,
  onClose,
  onSaved,
}: {
  editing: Editing;
  onClose: () => void;
  onSaved: (field: MetadataField) => void;
}) {
  const existing = editing.kind === "edit" ? editing.field : null;
  const [name, setName] = useState(existing?.name ?? "");
  const [fieldType, setFieldType] = useState<MetadataFieldType>(
    (existing?.fieldType as MetadataFieldType | undefined) ?? "TEXT"
  );
  const [options, setOptions] = useState<OptionRow[]>(() =>
    existing ? (existing.options ?? []).map(optionRow) : [optionRow(null)]
  );
  const [unit, setUnit] = useState(existing?.unit ?? "");
  const [saving, setSaving] = useState(false);

  const plan = fieldType === "SELECT" ? planOptionEdit(options) : null;
  // Options taken out (not renamed): the files that chose one keep it.
  const removed =
    existing?.fieldType === "SELECT"
      ? (existing.options ?? []).filter(
          (o) => !options.some((row) => row.from === o && row.to.trim() !== "")
        )
      : [];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (plan && !plan.ok) {
      toast.error(plan.error);
      return;
    }
    setSaving(true);
    try {
      const saved = existing
        ? await fetchJson<MetadataField>(`/api/metadata-fields/${existing.id}`, {
            method: "PATCH",
            body: {
              name: name.trim(),
              ...(fieldType === "SELECT" ? { options } : {}),
              ...(fieldType === "NUMBER" ? { unit: unit || null } : {}),
            },
          })
        : await fetchJson<MetadataField>("/api/metadata-fields", {
            method: "POST",
            body: {
              name: name.trim(),
              fieldType,
              ...(plan?.ok ? { options: plan.options } : {}),
              ...(fieldType === "NUMBER" ? { unit: unit || null } : {}),
            },
          });
      toast.success(existing ? "Field saved" : "Field created");
      onSaved(saved);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{existing ? `Edit ${existing.name}` : "Add Metadata Field"}</DialogTitle>
          <DialogDescription>
            {existing
              ? "Changes show on every file at once."
              : "A new property on every file, filled in on its Properties tab."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <Field label="Field name" htmlFor="field-name">
            <Input
              id="field-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Heat Treatment"
              required
            />
          </Field>

          {existing ? (
            <Field
              label="Type"
              hint="A field's type cannot change once it exists. To change it, delete the field and add it again."
            >
              <p className="text-sm">{metadataFieldTypeLabel(fieldType)}</p>
            </Field>
          ) : (
            <Field label="Type" htmlFor="field-type" hint={METADATA_FIELD_TYPE_HINTS[fieldType]}>
              <Select
                items={METADATA_FIELD_TYPE_LABELS}
                value={fieldType}
                onValueChange={(v) => setFieldType((v as MetadataFieldType | null) ?? "TEXT")}
              >
                <SelectTrigger id="field-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {METADATA_FIELD_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {METADATA_FIELD_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          {fieldType === "NUMBER" && (
            <Field
              label="Unit"
              htmlFor="field-unit"
              hint="Shown beside every value, such as 0.35 kg. Once a file has a value, the unit is fixed: changing it would change what every value means."
            >
              <UnitPicker id="field-unit" value={unit} onChange={setUnit} />
            </Field>
          )}

          {fieldType === "SELECT" && (
            <Field
              label="Options"
              hint={
                removed.length > 0
                  ? `Files that chose ${removed.map((r) => `"${r}"`).join(", ")} keep it until someone changes it.`
                  : existing
                    ? "Renaming an option moves the files that chose it."
                    : undefined
              }
            >
              <div className="space-y-2">
                {options.map((row, index) => (
                  <div key={row.key} className="flex items-center gap-2">
                    <Input
                      aria-label={`Option ${index + 1}`}
                      value={row.to}
                      onChange={(e) => {
                        const to = e.target.value;
                        setOptions((prev) =>
                          prev.map((r) => (r.key === row.key ? { ...r, to } : r))
                        );
                      }}
                      placeholder={`Option ${index + 1}`}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove option ${index + 1}`}
                      onClick={() => setOptions((prev) => prev.filter((r) => r.key !== row.key))}
                    >
                      <X />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setOptions((prev) => [...prev, optionRow(null)])}
                >
                  <Plus />
                  Add option
                </Button>
              </div>
            </Field>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !name.trim() || (plan !== null && !plan.ok)}>
              {saving ? "Saving..." : existing ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
