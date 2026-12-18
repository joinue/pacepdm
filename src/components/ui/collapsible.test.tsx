import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  DisclosureChevron,
} from "./collapsible";

function Disclosure() {
  return (
    <Collapsible>
      <CollapsibleTrigger>
        <DisclosureChevron />
        Stored entry
      </CollapsibleTrigger>
      <CollapsibleContent className="p-2">
        <p>partId: c861</p>
      </CollapsibleContent>
    </Collapsible>
  );
}

describe("Collapsible", () => {
  it("opens and closes from its trigger, saying which it is", async () => {
    const user = userEvent.setup();
    render(<Disclosure />);
    const trigger = screen.getByRole("button", { name: "Stored entry" });

    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("partId: c861")).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("partId: c861")).toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(screen.queryByText("partId: c861")).not.toBeInTheDocument());
  });

  it("puts the call site's padding inside the fold, so it folds away too", async () => {
    const user = userEvent.setup();
    render(<Disclosure />);
    await user.click(screen.getByRole("button", { name: "Stored entry" }));
    const padded = screen.getByText("partId: c861").parentElement!;
    expect(padded).toHaveClass("p-2");
    // The clip around it carries no padding of its own.
    expect(padded.parentElement).toHaveClass("overflow-hidden");
    expect(padded.parentElement).not.toHaveClass("p-2");
  });
});

describe("DisclosureChevron", () => {
  it("turns with the state it is given", () => {
    const { container, rerender } = render(<DisclosureChevron open={false} />);
    expect(container.querySelector("svg")).not.toHaveClass("rotate-90");
    rerender(<DisclosureChevron open />);
    expect(container.querySelector("svg")).toHaveClass("rotate-90");
  });
});
