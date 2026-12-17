"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ISSUE_FIELD_VALUE_MAX,
  type IssueCustomField,
  type IssueCustomFieldKey,
} from "@/lib/issues";

export type CustomFieldValues = Partial<Record<IssueCustomFieldKey, string>>;

/** What an issue holds in each of the workspace's fields, as a form starts from it. */
export function customFieldValuesOf(issue: {
  customField1?: string | null;
  customField2?: string | null;
}): CustomFieldValues {
  return { customField1: issue.customField1 ?? "", customField2: issue.customField2 ?? "" };
}

/**
 * The fields a request sends: each named field, trimmed, empty as null. With
 * `before`, only those that changed.
 */
export function customFieldChanges(
  fields: readonly IssueCustomField[],
  values: CustomFieldValues,
  before?: { customField1?: string | null; customField2?: string | null }
): Partial<Record<IssueCustomFieldKey, string | null>> {
  const changes: Partial<Record<IssueCustomFieldKey, string | null>> = {};
  for (const { key } of fields) {
    const next = values[key]?.trim() || null;
    if (!before || next !== (before[key] ?? null)) changes[key] = next;
  }
  return changes;
}

/**
 * One input per field the workspace has named ("Serial number"). Renders
 * nothing in a workspace that has none.
 */
export function CustomFieldInputs({
  fields,
  values,
  onChange,
  idPrefix,
}: {
  fields: readonly IssueCustomField[];
  values: CustomFieldValues;
  onChange: (values: CustomFieldValues) => void;
  idPrefix: string;
}) {
  if (fields.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {fields.map((field) => (
        <div key={field.key} className="space-y-2">
          <Label htmlFor={`${idPrefix}-${field.key}`}>{field.label}</Label>
          <Input
            id={`${idPrefix}-${field.key}`}
            value={values[field.key] ?? ""}
            maxLength={ISSUE_FIELD_VALUE_MAX}
            onChange={(e) => onChange({ ...values, [field.key]: e.target.value })}
          />
        </div>
      ))}
    </div>
  );
}
