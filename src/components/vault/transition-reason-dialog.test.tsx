import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * "Revise → WIP" and "Mark Obsolete" on a released file ran the moment they
 * were clicked. They now state what will happen, from facts, and need a
 * reason.
 */

const fetchState = vi.hoisted(() => ({
  data: null as Record<string, unknown> | null,
  urls: [] as (string | null)[],
}));
vi.mock("@/hooks/use-fetch", () => ({
  useFetch: (url: string | null) => {
    fetchState.urls.push(url);
    return { data: fetchState.data, loading: false, error: null };
  },
}));
vi.mock("@/lib/api-client", () => ({
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

import { TransitionReasonDialog } from "./transition-reason-dialog";

const facts = {
  requiresEco: false,
  reopen:
    "Starts revision R3. Rev R2 stays the released version on RVW-1001, and for suppliers, until R3 is released.",
  obsolete: "Withdraws this file: Rev R2 is no longer one to build from.",
};

function open(toState = "WIP") {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <TransitionReasonDialog
      target={{ fileId: "f1", fileName: "bracket-drawing.pdf", toState }}
      submitting={false}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
  return { onConfirm, onCancel };
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchState.data = facts;
  fetchState.urls.length = 0;
});

describe("TransitionReasonDialog", () => {
  it("states what reopening will do, read from the file's own facts", () => {
    open();
    expect(fetchState.urls).toContain("/api/files/f1/reopen-facts");
    expect(screen.getByTestId("reopen-consequence")).toHaveTextContent(
      "Starts revision R3. Rev R2 stays the released version on RVW-1001"
    );
  });

  it("will not go ahead without a reason", async () => {
    const user = userEvent.setup();
    const { onConfirm } = open();
    const start = screen.getByRole("button", { name: "Start revision" });
    expect(start).toBeDisabled();

    await user.type(screen.getByLabelText("Reason"), "   ");
    expect(start).toBeDisabled();

    await user.type(screen.getByLabelText("Reason"), "Customer changed the hole pattern");
    await user.click(start);
    expect(onConfirm).toHaveBeenCalledWith("Customer changed the hole pattern");
  });

  it("states what obsoleting withdraws, and asks why the same way", async () => {
    const user = userEvent.setup();
    const { onConfirm } = open("Obsolete");
    expect(screen.getByTestId("reopen-consequence")).toHaveTextContent("Withdraws this file");

    await user.type(screen.getByLabelText("Reason"), "Superseded by 1002");
    await user.click(screen.getByRole("button", { name: "Make obsolete" }));
    expect(onConfirm).toHaveBeenCalledWith("Superseded by 1002");
  });

  it("says a reopen has to come from an ECO where the workspace requires it, and offers no form", () => {
    fetchState.data = { ...facts, requiresEco: true };
    open();
    expect(screen.getByTestId("reopen-consequence")).toHaveTextContent(
      "reopens released files only from an ECO"
    );
    expect(screen.queryByLabelText("Reason")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start revision" })).not.toBeInTheDocument();
  });

  it("does not apply the ECO rule to making a file obsolete", () => {
    fetchState.data = { ...facts, requiresEco: true };
    open("Obsolete");
    expect(screen.getByLabelText("Reason")).toBeInTheDocument();
  });
});
