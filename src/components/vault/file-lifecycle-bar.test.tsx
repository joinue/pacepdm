import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FileLifecycleBar } from "./file-lifecycle-bar";
import type { FileLifecycle } from "@/lib/file-lifecycle";

/**
 * Releasing a file took ⋯ → Change State twice and no control was named for
 * it, and once approval was requested the panel said nothing. The moves are
 * buttons here, and a file that is waiting says on whom.
 */

const release = {
  id: "t-release",
  name: "Approve & Release",
  toState: { name: "Released" },
  towardRelease: true,
  approval: { workflowName: "Release sign-off", groups: ["Approvers"] },
};
const reject = {
  id: "t-reject",
  name: "Reject",
  toState: { name: "WIP" },
  towardRelease: false,
  approval: null,
};
const inReview: FileLifecycle = {
  fromState: "In Review",
  transitions: [release, reject],
  pending: null,
};

describe("FileLifecycleBar", () => {
  it("offers each move as a button and runs the one clicked", async () => {
    const onTransition = vi.fn();
    render(
      <FileLifecycleBar lifecycle={inReview} checkedOut={false} onTransition={onTransition} />
    );

    const buttons = screen.getAllByRole("button").map((b) => b.textContent);
    expect(buttons).toEqual(["Approve & Release", "Reject"]);

    await userEvent.setup().click(screen.getByRole("button", { name: "Approve & Release" }));
    expect(onTransition).toHaveBeenCalledWith(release);
  });

  it("says before the click that a move needs approval, and from whom", () => {
    render(<FileLifecycleBar lifecycle={inReview} checkedOut={false} onTransition={vi.fn()} />);

    expect(
      screen.getByText(
        /Approve & Release needs approval from Approvers: the file moves to Released/
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Reject needs approval/)).toBeNull();
  });

  it("shows who the file is waiting on and who asked, instead of buttons", () => {
    render(
      <FileLifecycleBar
        lifecycle={{
          ...inReview,
          pending: {
            requestId: "req-1",
            title: "Approve & Release: bracket.pdf",
            requestedBy: "Carol",
            requestedAt: "2026-12-16T10:00:00Z",
            waitingOn: ["Approvers", "Quality"],
          },
        }}
        checkedOut={false}
        onTransition={vi.fn()}
      />
    );

    const banner = screen.getByTestId("approval-pending");
    expect(banner).toHaveTextContent("Waiting for approval from Approvers and Quality.");
    expect(banner).toHaveTextContent("Requested by Carol");
    expect(screen.getByRole("link", { name: "Open Approvals" })).toHaveAttribute(
      "href",
      "/approvals"
    );
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the waiting banner to someone who cannot change state themselves", () => {
    render(
      <FileLifecycleBar
        lifecycle={{
          ...inReview,
          pending: {
            requestId: "req-1",
            title: "x",
            requestedBy: null,
            requestedAt: "2026-12-16T10:00:00Z",
            waitingOn: ["Approvers"],
          },
        }}
        checkedOut={false}
      />
    );
    expect(screen.getByTestId("approval-pending")).toHaveTextContent(
      "Waiting for approval from Approvers."
    );
  });

  it("disables the moves on a checked-out file and says why", () => {
    render(<FileLifecycleBar lifecycle={inReview} checkedOut onTransition={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Approve & Release" })).toBeDisabled();
    expect(screen.getByText(/Check the file in before moving it/)).toBeInTheDocument();
  });

  it("offers nothing on a released file: leaving that state asks why, from the menu", () => {
    const { container } = render(
      <FileLifecycleBar
        lifecycle={{
          fromState: "Released",
          transitions: [{ ...reject, id: "t-revise", name: "Revise" }],
          pending: null,
        }}
        checkedOut={false}
        onTransition={vi.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("offers nothing to someone who may not change a file's state", () => {
    const { container } = render(<FileLifecycleBar lifecycle={inReview} checkedOut={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});
