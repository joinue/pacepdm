import { describe, it, expect } from "vitest";
import { parseCsv } from "@/lib/csv";
import type { BomSnapshotItem } from "@/lib/bom-snapshot";
import { baselineCsv } from "./baseline-csv";

/** The as-released picture could only be read on screen; this is the file. */
describe("baselineCsv", () => {
  const item = (extra: Partial<BomSnapshotItem>): BomSnapshotItem =>
    ({
      id: "line-1",
      itemNumber: "001",
      partNumber: null,
      name: "Bracket",
      description: null,
      quantity: 2,
      unit: "EA",
      level: 1,
      parentItemId: null,
      material: null,
      vendor: null,
      unitCost: null,
      sortOrder: 1,
      part: null,
      file: null,
      linkedBom: null,
      ...extra,
    }) as BomSnapshotItem;

  it("writes each line as it stood: the part's revision, state and cost then", () => {
    const { csv, filename } = baselineCsv({
      bomName: "Frame assembly",
      bomRevision: "A",
      bomStatus: "RELEASED",
      snapshotAt: "2026-12-16T09:39:19.000Z",
      items: [
        item({
          effectiveUnitCost: 4.5,
          effectiveVendor: "Acme",
          part: {
            id: "p1",
            partNumber: "RVW-1001",
            name: "Mounting bracket",
            revision: "R2",
            lifecycleState: "Released",
            category: "PART",
            material: "AL6061",
            unit: "EA",
            unitCost: 9.99,
          },
        }),
      ],
    });

    const [header, row] = parseCsv(csv);
    const line = Object.fromEntries(header.map((h, i) => [h, row[i]]));
    expect(line).toMatchObject({
      "Item #": "001",
      "Part Number": "RVW-1001",
      Name: "Mounting bracket",
      Rev: "R2",
      State: "Released",
      Vendor: "Acme",
      "Unit Cost": "4.50",
    });
    expect(filename).toBe("Frame assembly Rev A baseline 2026-12-16.csv");
  });

  it("reads a baseline captured before the cost was frozen the way it was totalled", () => {
    const { csv } = baselineCsv({
      bomName: "Frame",
      bomRevision: null,
      bomStatus: null,
      snapshotAt: "2026-01-02T00:00:00.000Z",
      items: [
        item({
          unitCost: 3,
          linkedBom: { id: "b", name: "Sub", revision: "Z", status: "RELEASED" },
        }),
      ],
    });
    const [header, row] = parseCsv(csv);
    const line = Object.fromEntries(header.map((h, i) => [h, row[i]]));
    expect(line["Unit Cost"]).toBe("3.00");
    expect(line.Rev).toBe("Z");
  });
});
