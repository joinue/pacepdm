import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useConfirm } from "./confirm-dialog";

function Harness({ onResult }: { onResult: (ok: boolean) => void }) {
  const [confirm, dialog] = useConfirm();
  return (
    <>
      <button
        type="button"
        onClick={async () =>
          onResult(await confirm({ title: "Delete PRT-1?", confirmLabel: "Delete part" }))
        }
      >
        Delete
      </button>
      {dialog}
    </>
  );
}

describe("useConfirm", () => {
  it("does nothing until asked, then resolves true on the confirm button", async () => {
    const onResult = vi.fn();
    render(<Harness onResult={onResult} />);
    expect(screen.queryByText("Delete PRT-1?")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Delete PRT-1?")).toBeInTheDocument();
    expect(onResult).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Delete part" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
  });

  it("resolves false on Cancel", async () => {
    const onResult = vi.fn();
    render(<Harness onResult={onResult} />);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
  });
});
