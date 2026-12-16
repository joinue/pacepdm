import { describe, it, expect } from "vitest";
import { fileRoleLabel, plainWords } from "./file-roles";

describe("fileRoleLabel", () => {
  it("labels the roles the app offers", () => {
    expect(fileRoleLabel("DRAWING")).toBe("Drawing");
    expect(fileRoleLabel("MODEL_3D")).toBe("3D Model");
  });

  it("never prints a stored value in capitals with underscores", () => {
    expect(fileRoleLabel("TEST_REPORT")).toBe("Test report");
  });

  it("is empty for a link with no role", () => {
    expect(fileRoleLabel(null)).toBe("");
  });
});

describe("plainWords", () => {
  it("turns an enum value into words", () => {
    expect(plainWords("IN_REVIEW")).toBe("In review");
    expect(plainWords("RELEASED")).toBe("Released");
  });
});
