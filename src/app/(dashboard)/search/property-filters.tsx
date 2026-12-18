"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Check, Plus, Tag, X } from "@/components/icons";
import { cn } from "@/lib/utils";
import { RecordPicker, type RecordOption } from "@/components/vault/record-picker";
import type { MetadataFieldDef } from "@/lib/metadata-fields";
import {
  MAX_PROPERTY_CONDITIONS,
  conditionOpsFor,
  type PropertyCondition,
} from "@/lib/metadata-filters";

const OP_LABELS: Record<PropertyCondition["op"], string> = {
  contains: "contains",
  is: "is",
  range: "between",
  set: "has a value",
};

/** A new condition for a field: its type's first way of comparing, empty. */
function blankCondition(field: MetadataFieldDef, op = conditionOpsFor(field.fieldType)[0]) {
  switch (op) {
    case "contains":
      return { fieldId: field.id, op, value: "" } as PropertyCondition;
    case "is":
      return { fieldId: field.id, op, values: [] } as PropertyCondition;
    case "range":
      return { fieldId: field.id, op, min: "", max: "" } as PropertyCondition;
    default:
      return { fieldId: field.id, op: "set" } as PropertyCondition;
  }
}

/**
 * Files' custom properties as search filters: one row per condition, each
 * the field, how it compares, and a value control that fits its type. Every
 * condition must hold. The page searches as they change.
 */
export function PropertyFilters({
  fields,
  conditions,
  onChange,
}: {
  fields: MetadataFieldDef[];
  conditions: PropertyCondition[];
  onChange: (next: PropertyCondition[]) => void;
}) {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const [adding, setAdding] = useState(false);
  const replace = (index: number, next: PropertyCondition) =>
    onChange(conditions.map((c, i) => (i === index ? next : c)));
  const remove = (index: number) => onChange(conditions.filter((_, i) => i !== index));

  if (fields.length === 0) return null;

  return (
    <div className="w-full space-y-2">
      {conditions.map((condition, index) => {
        const field = byId.get(condition.fieldId);
        if (!field) return null;
        const ops = conditionOpsFor(field.fieldType);
        return (
          <div key={`${condition.fieldId}-${index}`} className="flex flex-wrap items-center gap-2">
            <span className="min-w-24 text-xs font-medium">{field.name}</span>
            {ops.length > 1 ? (
              <Select
                value={condition.op}
                onValueChange={(op) =>
                  replace(index, blankCondition(field, op as PropertyCondition["op"]))
                }
              >
                <SelectTrigger size="sm" aria-label={`How ${field.name} compares`} className="w-32">
                  <SelectValue>{(v) => OP_LABELS[v as PropertyCondition["op"]]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {ops.map((op) => (
                    <SelectItem key={op} value={op}>
                      {OP_LABELS[op]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <span className="text-xs text-muted-foreground">{OP_LABELS[condition.op]}</span>
            )}
            <div className="min-w-0 flex-1">
              <ConditionValue
                field={field}
                condition={condition}
                onChange={(next) => replace(index, next)}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove the ${field.name} filter`}
              onClick={() => remove(index)}
            >
              <X />
            </Button>
          </div>
        );
      })}

      {conditions.length < MAX_PROPERTY_CONDITIONS &&
        (adding ? (
          <Select
            items={Object.fromEntries(fields.map((f) => [f.id, f.name]))}
            open
            onOpenChange={(open) => !open && setAdding(false)}
            value=""
            onValueChange={(id) => {
              const field = byId.get(String(id));
              if (field) onChange([...conditions, blankCondition(field)]);
              setAdding(false);
            }}
          >
            <SelectTrigger size="sm" className="w-48" aria-label="Property to filter by">
              <SelectValue placeholder="Choose a property" />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="start">
              {fields.map((field) => (
                <SelectItem key={field.id} value={field.id}>
                  {field.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => setAdding(true)}
          >
            <Tag className="size-3.5" />
            <Plus className="size-3" />
            Property
          </Button>
        ))}
    </div>
  );
}

/** The value part of one condition, by the field's type. */
function ConditionValue({
  field,
  condition,
  onChange,
}: {
  field: MetadataFieldDef;
  condition: PropertyCondition;
  onChange: (next: PropertyCondition) => void;
}) {
  switch (condition.op) {
    case "set":
      return null;

    case "contains":
      return (
        <Input
          aria-label={`${field.name} contains`}
          value={condition.value}
          onChange={(e) => onChange({ ...condition, value: e.target.value })}
          placeholder="Text"
          className="h-7 max-w-64"
        />
      );

    case "range": {
      const type = field.fieldType === "DATE" ? "date" : "number";
      const end = (key: "min" | "max", label: string) => (
        <InputGroup className="h-7 w-36">
          <InputGroupInput
            aria-label={`${field.name} ${label}`}
            type={type}
            inputMode={type === "number" ? "decimal" : undefined}
            step="any"
            value={condition[key] ?? ""}
            onChange={(e) => onChange({ ...condition, [key]: e.target.value })}
            placeholder={label}
          />
          {field.unit && (
            <InputGroupAddon align="inline-end">
              <InputGroupText>{field.unit}</InputGroupText>
            </InputGroupAddon>
          )}
        </InputGroup>
      );
      return (
        <div className="flex flex-wrap items-center gap-2">
          {end("min", type === "date" ? "From" : "Min")}
          <span className="text-xs text-muted-foreground">and</span>
          {end("max", type === "date" ? "To" : "Max")}
        </div>
      );
    }

    case "is": {
      if (field.fieldType === "VENDOR" || field.fieldType === "PROJECT") {
        const isVendor = field.fieldType === "VENDOR";
        return (
          <div className="max-w-64">
            <RecordPicker
              value={condition.values[0] ?? ""}
              valueName={condition.labels?.[0]}
              onChange={(id, name) =>
                onChange({
                  ...condition,
                  values: id ? [id] : [],
                  labels: id ? [name ?? ""] : [],
                })
              }
              url={isVendor ? "/api/vendors" : "/api/projects/options"}
              toOptions={(data) =>
                isVendor
                  ? ((data as RecordOption[]) ?? []).map(({ id, name }) => ({ id, name }))
                  : ((data as { projects: RecordOption[] }).projects ?? [])
              }
              placeholder={isVendor ? "Any vendor" : "Any project"}
              searchPlaceholder={isVendor ? "Search vendors…" : "Search projects…"}
              emptyText={isVendor ? "No vendor matches." : "No project matches."}
            />
          </div>
        );
      }
      const choices =
        field.fieldType === "BOOLEAN"
          ? [
              { value: "true", label: "Yes" },
              { value: "false", label: "No" },
            ]
          : (field.options ?? []).map((o) => ({ value: o, label: o }));
      const toggle = (value: string) =>
        onChange({
          ...condition,
          values: condition.values.includes(value)
            ? condition.values.filter((v) => v !== value)
            : [...condition.values, value],
        });
      return (
        <div className="flex flex-wrap gap-1" role="group" aria-label={`${field.name} is any of`}>
          {choices.map((choice) => {
            const on = condition.values.includes(choice.value);
            return (
              <Button
                key={choice.value}
                type="button"
                size="sm"
                variant={on ? "default" : "outline"}
                aria-pressed={on}
                className={cn("h-7 text-xs", on && "pl-2")}
                onClick={() => toggle(choice.value)}
              >
                {on && <Check className="size-3" />}
                {choice.label}
              </Button>
            );
          })}
        </div>
      );
    }
  }
}
