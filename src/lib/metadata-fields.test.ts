import { describe, it, expect } from "vitest";
import { linkHref, normalizeMetadataValue, planOptionEdit } from "./metadata-fields";

const field = (fieldType: string, options: string[] | null = null) => ({
  name: "Field",
  fieldType,
  options,
});

describe("normalizeMetadataValue", () => {
  it("treats an empty value as clearing the field, whatever the type", () => {
    for (const type of ["TEXT", "NUMBER", "DATE", "SELECT", "VENDOR"]) {
      expect(normalizeMetadataValue(field(type), "  ")).toEqual({ ok: true, value: "" });
    }
  });

  it("stores a number in its plain form and refuses words", () => {
    expect(normalizeMetadataValue(field("NUMBER"), "0.350")).toEqual({ ok: true, value: "0.35" });
    expect(normalizeMetadataValue(field("NUMBER"), 12)).toEqual({ ok: true, value: "12" });
    expect(normalizeMetadataValue(field("NUMBER"), "12 kg").ok).toBe(false);
  });

  it("takes a calendar date only", () => {
    expect(normalizeMetadataValue(field("DATE"), "2026-12-18").ok).toBe(true);
    expect(normalizeMetadataValue(field("DATE"), "12/18/2026").ok).toBe(false);
    expect(normalizeMetadataValue(field("DATE"), "2026-13-40").ok).toBe(false);
  });

  it("takes yes or no", () => {
    expect(normalizeMetadataValue(field("BOOLEAN"), true)).toEqual({ ok: true, value: "true" });
    expect(normalizeMetadataValue(field("BOOLEAN"), "maybe").ok).toBe(false);
  });

  it("takes only one of a dropdown's options", () => {
    const department = field("SELECT", ["Engineering", "Quality"]);
    expect(normalizeMetadataValue(department, "Quality").ok).toBe(true);
    expect(normalizeMetadataValue(department, "Sales")).toEqual({
      ok: false,
      error: `"Sales" is not one of Field's options.`,
    });
  });

  it("takes a web address for a link", () => {
    expect(normalizeMetadataValue(field("URL"), "acme.com/spec.pdf").ok).toBe(true);
    expect(normalizeMetadataValue(field("URL"), "not a link").ok).toBe(false);
  });
});

describe("linkHref", () => {
  it("adds https to a bare address", () => {
    expect(linkHref("acme.com/spec")).toBe("https://acme.com/spec");
  });

  it("refuses anything that is not http or https", () => {
    expect(linkHref("javascript:alert(1)")).toBeNull();
    expect(linkHref("ftp://acme.com")).toBeNull();
    expect(linkHref("notes")).toBeNull();
  });
});

describe("planOptionEdit", () => {
  it("lists the options and the renames that carry files with them", () => {
    expect(
      planOptionEdit([
        { from: "Engineering", to: "Engineering" },
        { from: "Quality", to: "QA" },
        { from: null, to: "Sales" },
        { from: null, to: "  " },
      ])
    ).toEqual({
      ok: true,
      options: ["Engineering", "QA", "Sales"],
      renames: [{ from: "Quality", to: "QA" }],
    });
  });

  it("refuses the same option twice, in any case", () => {
    expect(
      planOptionEdit([
        { from: null, to: "Steel" },
        { from: null, to: "steel" },
      ])
    ).toEqual({ ok: false, error: `"steel" is listed twice.` });
  });

  it("refuses a dropdown with nothing to choose", () => {
    expect(planOptionEdit([{ from: "A", to: "" }]).ok).toBe(false);
  });
});
