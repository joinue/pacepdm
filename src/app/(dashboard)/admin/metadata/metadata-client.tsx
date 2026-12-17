"use client";
import { HelpArticleLink } from "@/components/help/help-article-link";
import { HelpButton } from "@/components/help/help-button";

import { useState } from "react";
import { fetchJson, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Plus, Tag, Trash2 } from "@/components/icons";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/page-header";
import { PageContainer } from "@/components/ui/page-container";

/** What the create dialog calls each type, so the table says the same. */
const FIELD_TYPE_LABELS: Record<string, string> = {
  TEXT: "Text",
  NUMBER: "Number",
  DATE: "Date",
  BOOLEAN: "Yes/No",
  SELECT: "Dropdown",
  URL: "URL",
};

interface Field {
  id: string;
  name: string;
  fieldType: string;
  options: string[] | null;
  isRequired: boolean;
  isSystem: boolean;
  sortOrder: number;
}

export function MetadataClient({ fields: initialFields }: { fields: Field[] }) {
  const [fields, setFields] = useState(initialFields);
  const [showCreate, setShowCreate] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [fieldType, setFieldType] = useState("TEXT");
  const [options, setOptions] = useState("");
  const [isRequired, setIsRequired] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);

    const body: Record<string, unknown> = { name, fieldType, isRequired };
    if (fieldType === "SELECT" && options.trim()) {
      body.options = options
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean);
    }

    try {
      const field = await fetchJson<Field>("/api/metadata-fields", {
        method: "POST",
        body,
      });
      setFields((prev) => [...prev, field]);
      toast.success("Field created");
      setShowCreate(false);
      setName("");
      setFieldType("TEXT");
      setOptions("");
      setIsRequired(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    try {
      await fetchJson("/api/metadata-fields", {
        method: "DELETE",
        body: { fieldId: deleteId },
      });
      setFields((prev) => prev.filter((f) => f.id !== deleteId));
      toast.success("Field deleted");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleteId(null);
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
          <>
            <Button size="sm" onClick={() => setShowCreate(true)}>
              <Plus className="w-4 h-4 mr-2" />
              Add Field
            </Button>
          </>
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
              <TableHead className="hidden w-24 sm:table-cell">Required</TableHead>
              <TableHead className="hidden md:table-cell">Options</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fields.map((field) => (
              <TableRow key={field.id}>
                <TableCell>
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium" title={field.name}>
                      {field.name}
                    </span>
                    {field.isSystem && <Badge variant="secondary">System</Badge>}
                  </div>
                </TableCell>
                <TableCell>{FIELD_TYPE_LABELS[field.fieldType] ?? field.fieldType}</TableCell>
                <TableCell
                  className={cn(
                    "hidden sm:table-cell",
                    !field.isRequired && "text-muted-foreground"
                  )}
                >
                  {field.isRequired ? "Yes" : "No"}
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  <span
                    className="block truncate"
                    title={field.options ? (field.options as string[]).join(", ") : undefined}
                  >
                    {field.options ? (field.options as string[]).join(", ") : "—"}
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  {!field.isSystem && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-destructive"
                      aria-label={`Delete ${field.name}`}
                      title="Delete field"
                      onClick={() => setDeleteId(field.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Metadata Field</DialogTitle>
            <DialogDescription>Create a new custom property for files.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreate}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Field Name</Label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Heat Treatment"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={fieldType} onValueChange={(v) => setFieldType(v ?? "TEXT")}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TEXT">Text</SelectItem>
                    <SelectItem value="NUMBER">Number</SelectItem>
                    <SelectItem value="DATE">Date</SelectItem>
                    <SelectItem value="BOOLEAN">Yes/No</SelectItem>
                    <SelectItem value="SELECT">Dropdown</SelectItem>
                    <SelectItem value="URL">URL</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {fieldType === "SELECT" && (
                <div className="space-y-2">
                  <Label>Options (comma-separated)</Label>
                  <Input
                    value={options}
                    onChange={(e) => setOptions(e.target.value)}
                    placeholder="Option 1, Option 2, Option 3"
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={loading || !name.trim()}>
                {loading ? "Creating..." : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete field?</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove the field and all its values from every file. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageContainer>
  );
}
