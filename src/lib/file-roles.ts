/**
 * What a file is to the part it is linked to (`part_files.role`).
 *
 * The labels were restated in the parts feature, the vault's upload dialog,
 * the file panel and the supplier's part page, and three other places printed
 * the stored value as it is, so a part sheet read "DRAWING" and "MODEL_3D".
 *
 * No imports: safe in client components and on the public share page.
 */

export const FILE_ROLES = ["DRAWING", "MODEL_3D", "SPEC_SHEET", "DATASHEET", "OTHER"] as const;

export const FILE_ROLE_LABELS: Record<string, string> = {
  DRAWING: "Drawing",
  MODEL_3D: "3D Model",
  SPEC_SHEET: "Spec Sheet",
  DATASHEET: "Datasheet",
  OTHER: "Other",
};

/** The label for a role, or the stored value in plain words when it is not one of ours. */
export function fileRoleLabel(role: string | null | undefined): string {
  if (!role) return "";
  return FILE_ROLE_LABELS[role] ?? plainWords(role);
}

/** `SOME_VALUE` as "Some value": the fallback for an enum value with no label. */
export function plainWords(value: string): string {
  const words = value.replace(/_/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
