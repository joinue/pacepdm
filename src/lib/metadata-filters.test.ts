import { describe, it, expect } from "vitest";
import {
  MAX_PROPERTY_CONDITIONS,
  describeCondition,
  parsePropertyConditions,
  valueMatches,
} from "./metadata-filters";

describe("valueMatches", () => {
  it("compares a number range as numbers, not text", () => {
    const range = { fieldId: "w", op: "range" as const, min: "9", max: "" };
    expect(valueMatches("NUMBER", range, "10")).toBe(true);
    expect(valueMatches("NUMBER", range, "8.5")).toBe(false);
    expect(valueMatches("NUMBER", { ...range, min: "1.25", max: "1.5" }, "1.3")).toBe(true);
  });

  it("compares a date range by calendar order", () => {
    const range = { fieldId: "d", op: "range" as const, min: "2026-01-01", max: "2026-06-30" };
    expect(valueMatches("DATE", range, "2026-03-15")).toBe(true);
    expect(valueMatches("DATE", range, "2026-07-01")).toBe(false);
  });

  it("finds text inside a value, any case", () => {
    const contains = { fieldId: "m", op: "contains" as const, value: "6061" };
    expect(valueMatches("TEXT", contains, "Al 6061-T6")).toBe(true);
    expect(valueMatches("TEXT", { ...contains, value: "al" }, "AL 7075")).toBe(true);
    expect(valueMatches("TEXT", contains, "7075")).toBe(false);
  });

  it("takes any of the chosen values, exactly", () => {
    const is = { fieldId: "d", op: "is" as const, values: ["Quality", "Sales"] };
    expect(valueMatches("SELECT", is, "Sales")).toBe(true);
    expect(valueMatches("SELECT", is, "sales")).toBe(false);
  });

  it("never matches an empty value, even for 'has a value'", () => {
    expect(valueMatches("TEXT", { fieldId: "n", op: "set" }, "")).toBe(false);
    expect(valueMatches("TEXT", { fieldId: "n", op: "set" }, "x")).toBe(true);
  });
});

describe("parsePropertyConditions", () => {
  it("reads nothing as no conditions", () => {
    expect(parsePropertyConditions(undefined)).toEqual({ ok: true, conditions: [] });
  });

  it("drops a condition with nothing to test yet", () => {
    const raw = JSON.stringify([
      { fieldId: "w", op: "range", min: "", max: "" },
      { fieldId: "m", op: "contains", value: "6061" },
    ]);
    expect(parsePropertyConditions(raw)).toEqual({
      ok: true,
      conditions: [{ fieldId: "m", op: "contains", value: "6061" }],
    });
  });

  it("refuses something that is not a list of conditions", () => {
    expect(parsePropertyConditions("{not json").ok).toBe(false);
    expect(parsePropertyConditions(JSON.stringify([{ fieldId: "x", op: "near" }])).ok).toBe(false);
  });

  it("refuses more conditions than it will read", () => {
    const many = Array.from({ length: MAX_PROPERTY_CONDITIONS + 1 }, (_, i) => ({
      fieldId: `f${i}`,
      op: "set",
    }));
    expect(parsePropertyConditions(JSON.stringify(many)).ok).toBe(false);
  });
});

describe("describeCondition", () => {
  it("reads a range with its unit, and a picked vendor by name", () => {
    expect(
      describeCondition(
        { name: "Weight", fieldType: "NUMBER", unit: "lb" },
        { fieldId: "w", op: "range", min: "1", max: "5" }
      )
    ).toBe("Weight 1–5 lb");
    expect(
      describeCondition(
        { name: "Vendor", fieldType: "VENDOR" },
        { fieldId: "v", op: "is", values: ["v1"], labels: ["Acme"] }
      )
    ).toBe("Vendor is Acme");
  });
});
