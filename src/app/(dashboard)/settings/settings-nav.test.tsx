import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SettingsNav } from "./settings-nav";

/**
 * The nav keeps no state of its own: the selected section is whatever the URL
 * says, and each tab is a real link to its section.
 */

const nav = vi.hoisted(() => ({ segment: null as string | null }));
vi.mock("next/navigation", () => ({ useSelectedLayoutSegment: () => nav.segment }));

const tab = (name: string) => screen.getByRole("tab", { name });

describe("SettingsNav", () => {
  it("links each tab to its section", () => {
    nav.segment = "profile";
    render(<SettingsNav />);

    expect(tab("Profile").getAttribute("href")).toBe("/settings/profile");
    expect(tab("Notifications").getAttribute("href")).toBe("/settings/notifications");
    expect(tab("Security").getAttribute("href")).toBe("/settings/security");
  });

  it("selects the section in the URL", () => {
    nav.segment = "security";
    render(<SettingsNav />);

    expect(tab("Security").getAttribute("aria-selected")).toBe("true");
    expect(tab("Profile").getAttribute("aria-selected")).toBe("false");
  });

  it("selects the first section when the URL names none", () => {
    nav.segment = null;
    render(<SettingsNav />);

    expect(tab("Profile").getAttribute("aria-selected")).toBe("true");
  });
});
