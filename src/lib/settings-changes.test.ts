import { describe, it, expect } from "vitest";
import { describeSettingsChanges, settingsChanges } from "./settings-changes";

describe("settingsChanges", () => {
  it("keeps only what differs, reading an absent switch as on", () => {
    const changes = settingsChanges(
      { name: "Acme", settings: { partNumberPrefix: "P", sectionIssues: true } },
      { name: "Acme", settings: { partNumberPrefix: "PN", sectionProjects: false } }
    );
    expect(changes).toEqual({
      partNumberPrefix: { from: "P", to: "PN" },
      sectionProjects: { from: true, to: false },
    });
  });
});

describe("describeSettingsChanges", () => {
  it("says each change in words", () => {
    expect(
      describeSettingsChanges({
        maxUploadSizeMb: { from: null, to: 200 },
        issueSeverities: { from: ["Low"], to: ["Low", "High"] },
      })
    ).toBe("Maximum upload size: none → 200 MB. Issue severities: Low → Low, High.");
  });

  it("says when a save changed nothing", () => {
    expect(describeSettingsChanges({})).toBe("Saved with no changes.");
  });
});
