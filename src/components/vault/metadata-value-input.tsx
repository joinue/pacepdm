"use client";

import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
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
import { ExternalLink } from "@/components/icons";
import { fetchJson } from "@/lib/api-client";
import { linkHref, type MetadataFieldDef } from "@/lib/metadata-fields";
import { RecordPicker, type RecordOption } from "./record-picker";

/** What a Vendor or Project value is called, from the file's own read. */
export type MetadataRefs = Record<
  string,
  { name: string; kind: "vendor" | "project"; archived?: boolean }
>;

const NONE = "__none";

/**
 * The control for one custom property on a file's Properties tab, chosen by
 * the field's type. Every value travels as a string, "" meaning not set; the
 * server checks it against the type again before storing it.
 */
export function MetadataValueInput({
  id,
  field,
  value,
  onChange,
  refs,
  disabled,
}: {
  id: string;
  field: MetadataFieldDef;
  value: string;
  onChange: (value: string) => void;
  refs: MetadataRefs;
  disabled?: boolean;
}) {
  switch (field.fieldType) {
    case "NUMBER":
      return (
        <InputGroup>
          <InputGroupInput
            id={id}
            type="number"
            inputMode="decimal"
            step="any"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
          />
          {field.unit && (
            <InputGroupAddon align="inline-end">
              <InputGroupText>{field.unit}</InputGroupText>
            </InputGroupAddon>
          )}
        </InputGroup>
      );

    case "DATE":
      return (
        <Input
          id={id}
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      );

    case "BOOLEAN":
      return (
        <ChoiceSelect
          id={id}
          value={value}
          onChange={onChange}
          disabled={disabled}
          choices={[
            { value: "true", label: "Yes" },
            { value: "false", label: "No" },
          ]}
        />
      );

    case "SELECT":
      return (
        <ChoiceSelect
          id={id}
          value={value}
          onChange={onChange}
          disabled={disabled}
          choices={(field.options ?? []).map((option) => ({ value: option, label: option }))}
        />
      );

    case "URL": {
      const href = linkHref(value);
      return (
        <InputGroup>
          <InputGroupInput
            id={id}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            aria-invalid={(value.trim() !== "" && !href) || undefined}
          />
          {href && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label={`Open ${field.name}`}
                title="Open in a new tab"
                onClick={() => window.open(href, "_blank", "noopener,noreferrer")}
              >
                <ExternalLink />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
      );
    }

    case "VENDOR":
      return (
        <RecordPicker
          id={id}
          value={value}
          valueName={refs[value]?.name}
          onChange={(next) => onChange(next)}
          url="/api/vendors"
          toOptions={(data) =>
            ((data as Array<{ id: string; name: string }>) ?? []).map(({ id, name }) => ({
              id,
              name,
            }))
          }
          placeholder="Choose a vendor"
          searchPlaceholder="Search or add a vendor…"
          emptyText="No vendors yet. Type a name to add one."
          onCreate={(name) =>
            fetchJson<RecordOption>("/api/vendors", { method: "POST", body: { name } }).then(
              (vendor) => ({ id: vendor.id, name: vendor.name })
            )
          }
          disabled={disabled}
        />
      );

    case "PROJECT": {
      const ref = refs[value];
      return (
        <RecordPicker
          id={id}
          value={value}
          valueName={ref ? (ref.archived ? `${ref.name} (archived)` : ref.name) : null}
          onChange={(next) => onChange(next)}
          url="/api/projects/options"
          toOptions={(data) => (data as { projects: RecordOption[] }).projects ?? []}
          placeholder="Choose a project"
          searchPlaceholder="Search projects…"
          emptyText="No project matches."
          disabled={disabled}
        />
      );
    }

    default:
      return (
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      );
  }
}

/**
 * A short fixed list with a way back to "not set". A value that is no longer
 * one of the choices (an option an admin removed) stays shown, so the file
 * does not appear to have lost it.
 */
function ChoiceSelect({
  id,
  value,
  onChange,
  choices,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  choices: Array<{ value: string; label: string }>;
  disabled?: boolean;
}) {
  const stale = value !== "" && !choices.some((c) => c.value === value);
  const labelOf = (v: string) => choices.find((c) => c.value === v)?.label ?? v;
  return (
    <Select
      value={value === "" ? NONE : value}
      onValueChange={(next) => onChange(!next || next === NONE ? "" : String(next))}
      disabled={disabled}
    >
      <SelectTrigger id={id} className="w-full min-w-0">
        <SelectValue>
          {(selected) =>
            selected === NONE ? (
              <span className="text-muted-foreground">Not set</span>
            ) : (
              <span className="truncate">{labelOf(String(selected))}</span>
            )
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        <SelectItem value={NONE}>
          <span className="text-muted-foreground">Not set</span>
        </SelectItem>
        {stale && (
          <SelectItem value={value} disabled>
            {value} (no longer an option)
          </SelectItem>
        )}
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
