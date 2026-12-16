import { describe, expect, it } from "vitest";
import { auditActionLabel } from "./audit-labels";

describe("auditActionLabel", () => {
  it("uses the named label for a known action", () => {
    expect(auditActionLabel("eco.status_change")).toBe("ECO Status Change");
    expect(auditActionLabel("file.checkin")).toBe("File Check-in");
  });

  it("spells out an action nobody has named, keeping acronyms", () => {
    expect(auditActionLabel("bom.eco_released")).toBe("BOM ECO Released");
    expect(auditActionLabel("eco.implemented")).toBe("ECO Implemented");
    expect(auditActionLabel("vendor.create")).toBe("Vendor Create");
  });
});
