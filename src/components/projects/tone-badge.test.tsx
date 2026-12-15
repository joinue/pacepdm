import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ToneBadge } from "./tone-badge";
import { CUSTOM_COLOUR_START } from "@/lib/projects";

/**
 * A custom colour is the one value here that a workspace types and a style
 * attribute carries. Worth a test: that it is drawn, and that nothing but a
 * colour ever gets that far.
 */

const dot = (label: string) => screen.getByText(label).querySelector('[data-slot="tone-dot"]');

describe("ToneBadge", () => {
  it("draws a named tone with the badge's own variant, and no colour of its own", () => {
    render(<ToneBadge tone="success">Launched</ToneBadge>);

    expect(dot("Launched")).toBeNull();
    expect(screen.getByText("Launched")).not.toHaveAttribute("style");
  });

  it("draws a custom colour as a dot beside the name", () => {
    render(<ToneBadge tone={CUSTOM_COLOUR_START.toUpperCase()}>Cutting</ToneBadge>);

    expect(dot("Cutting")).toHaveStyle({ backgroundColor: CUSTOM_COLOUR_START });
  });

  it.each([
    ["something after the colour", `${CUSTOM_COLOUR_START}; background: url(x)`],
    ["a colour name", "red"],
    ["an unknown tone", "teal"],
    ["nothing", null],
  ])("falls back to grey for %s, and styles nothing", (_what, tone) => {
    render(<ToneBadge tone={tone}>Cutting</ToneBadge>);

    expect(dot("Cutting")).toBeNull();
    expect(screen.getByText("Cutting")).not.toHaveAttribute("style");
  });
});
