import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WhereUsedSection } from "./where-used-section";

/**
 * Where-used answers "what is this in today". A part on five revisions of one
 * assembly showed five rows; the revision in effect leads, and the superseded
 * ones are a click away.
 */
const bom = (id: string, revision: string, extra: Record<string, unknown> = {}) => ({
  bomId: id,
  bomName: "Frame assembly",
  bomRevision: revision,
  bomStatus: "RELEASED",
  quantity: 2,
  unit: "EA",
  ...extra,
});

describe("WhereUsedSection", () => {
  it("leads with the revision in effect and folds the superseded ones away", async () => {
    render(
      <WhereUsedSection boms={[bom("b-new", "R3"), bom("b-old", "R2", { superseded: true })]} />
    );

    expect(screen.getByText("Rev R3")).toBeInTheDocument();
    expect(screen.queryByText("Rev R2")).toBeNull();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Show 1 superseded revision" }));
    expect(screen.getByText("Rev R2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide superseded revisions" })).toBeInTheDocument();
  });

  it("says so when the only BOMs it is on are no longer in effect", () => {
    render(<WhereUsedSection boms={[bom("b-old", "R2", { superseded: true })]} />);
    expect(screen.getByText("Not on any BOM in effect.")).toBeInTheDocument();
  });

  it("shows a file the BOMs its parts are on, naming the part", () => {
    render(<WhereUsedSection partBoms={[bom("b1", "R2", { viaPartNumber: "RVW-1001" })]} />);

    expect(screen.getByText("Used in BOMs, through its parts")).toBeInTheDocument();
    expect(screen.getByText(/through RVW-1001/)).toBeInTheDocument();
  });
});
