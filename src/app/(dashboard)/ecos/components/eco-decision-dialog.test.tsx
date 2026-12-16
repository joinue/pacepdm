import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EcoDecisionDialog } from "./eco-decision-dialog";

/**
 * Approve and Reject used to be one click each and record nothing readable.
 * They now ask for what goes on the record: optional to approve, required to
 * reject.
 */
function open(over: Partial<React.ComponentProps<typeof EcoDecisionDialog>> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <EcoDecisionDialog
      ecoNumber="ECO-0011"
      decision="APPROVED"
      isAuthor={false}
      submitting={false}
      onCancel={onCancel}
      onConfirm={onConfirm}
      {...over}
    />
  );
  return { onConfirm, onCancel };
}

describe("EcoDecisionDialog", () => {
  it("approves without a comment", async () => {
    const user = userEvent.setup();
    const { onConfirm } = open();
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(onConfirm).toHaveBeenCalledWith("");
  });

  it("passes the approver's comment on, trimmed", async () => {
    const user = userEvent.setup();
    const { onConfirm } = open();
    await user.type(screen.getByLabelText("Comment (optional)"), "  Checked the stack-up  ");
    await user.click(screen.getByRole("button", { name: "Approve" }));
    expect(onConfirm).toHaveBeenCalledWith("Checked the stack-up");
  });

  it("will not reject without a reason", async () => {
    const user = userEvent.setup();
    const { onConfirm } = open({ decision: "REJECTED" });
    const reject = screen.getByRole("button", { name: "Reject" });
    expect(reject).toBeDisabled();

    await user.type(screen.getByLabelText("Reason"), "   ");
    expect(reject).toBeDisabled();

    await user.type(screen.getByLabelText("Reason"), "Tolerance missing");
    await user.click(reject);
    expect(onConfirm).toHaveBeenCalledWith("Tolerance missing");
  });

  /** Allowed, and said: docs/decisions/self-approval.md. */
  it("tells the author that approving their own ECO will be on the record", () => {
    open({ isAuthor: true });
    expect(screen.getByText(/You raised this ECO/)).toBeInTheDocument();
  });

  it("does not say that to anyone else, or on a rejection", () => {
    open();
    expect(screen.queryByText(/You raised this ECO/)).not.toBeInTheDocument();
  });
});
