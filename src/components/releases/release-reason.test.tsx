import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReleaseReason } from "./release-reason";

/** Someone holding only a release can read why the change was made. */
const change = {
  title: "Bracket hole 6.5 to 7.0 mm",
  reason: "DEFECT_FIX",
  reasonLabel: "Defect / Failure Fix",
  description: "The bolt is M7 and would not pass.",
};

describe("ReleaseReason", () => {
  it("says what the change was, its reason category and its description", () => {
    render(<ReleaseReason change={change} note={null} />);

    const block = screen.getByTestId("release-reason");
    expect(block).toHaveTextContent("Bracket hole 6.5 to 7.0 mm");
    expect(block).toHaveTextContent("Reason: Defect / Failure Fix");
    expect(block).toHaveTextContent("The bolt is M7 and would not pass.");
  });

  it("starts a long description short, with the rest one click away", async () => {
    const long = "Long reason. ".repeat(60);
    render(<ReleaseReason change={{ ...change, description: long }} note={null} />);

    const toggle = screen.getByRole("button", { name: "Show all" });
    await userEvent.setup().click(toggle);
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
  });

  it("falls back to the release's note when nothing was captured", () => {
    render(<ReleaseReason change={undefined} note="Tooling moved to the new supplier." />);
    expect(screen.getByText("Tooling moved to the new supplier.")).toBeInTheDocument();
  });

  it("is nothing at all when there is no reason and no note", () => {
    const { container } = render(<ReleaseReason change={undefined} note={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
