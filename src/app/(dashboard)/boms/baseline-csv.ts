import { toCsv } from "@/lib/csv";
import type { BomSnapshotItem } from "@/lib/bom-snapshot";

/**
 * A baseline as a CSV: the BOM exactly as it stood when the baseline was
 * captured. The as-released picture existed only on screen, behind "View";
 * this is what gets attached to an email or filed with a build.
 */
export function baselineCsv(baseline: {
  bomName: string;
  bomRevision: string | null;
  bomStatus: string | null;
  snapshotAt: string;
  items: BomSnapshotItem[];
}): { filename: string; csv: string } {
  const headers = [
    "Item #",
    "Part Number",
    "Name",
    "Description",
    "Qty",
    "Unit",
    "Level",
    "Rev",
    "State",
    "Material",
    "Vendor",
    "Unit Cost",
  ];
  const rows = baseline.items.map((item) => {
    // The cost frozen with the baseline; ones captured before that was stored
    // are read the way they were totalled then.
    const cost =
      item.effectiveUnitCost !== undefined
        ? item.effectiveUnitCost
        : (item.part?.unitCost ?? item.unitCost ?? null);
    return [
      item.itemNumber,
      item.part?.partNumber ?? item.partNumber ?? item.file?.partNumber ?? "",
      item.part?.name ?? item.name,
      item.description ?? "",
      item.quantity,
      item.part?.unit ?? item.unit,
      item.level,
      item.part?.revision ?? item.file?.revision ?? item.linkedBom?.revision ?? "",
      item.part?.lifecycleState ?? item.file?.lifecycleState ?? item.linkedBom?.status ?? "",
      item.part?.material ?? item.material ?? "",
      (item.effectiveVendor !== undefined ? item.effectiveVendor : item.vendor) ?? "",
      cost !== null && cost !== undefined ? cost.toFixed(2) : "",
    ];
  });
  const day = baseline.snapshotAt.slice(0, 10);
  const name =
    `${baseline.bomName}${baseline.bomRevision ? ` Rev ${baseline.bomRevision}` : ""} ` +
    `baseline ${day}`;
  return { filename: `${name.replace(/["\\/\r\n\t]/g, "_")}.csv`, csv: toCsv(headers, rows) };
}
