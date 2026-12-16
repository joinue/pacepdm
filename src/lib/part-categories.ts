/**
 * The part categories, with their labels. Client-safe. The parts screens and
 * the BOM's "New part" form both offer this list, and the parts importer
 * validates against the same values.
 */
export const PART_CATEGORIES = [
  { value: "MANUFACTURED", label: "Manufactured" },
  { value: "PURCHASED", label: "Purchased" },
  { value: "STANDARD_HARDWARE", label: "Standard hardware" },
  { value: "RAW_MATERIAL", label: "Raw material" },
  { value: "SUB_ASSEMBLY", label: "Sub-assembly" },
] as const;

export type PartCategory = (typeof PART_CATEGORIES)[number]["value"];
