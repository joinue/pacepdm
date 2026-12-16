import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * Releasing a BOM, and making one obsolete, used to happen on the click. A
 * release now shows the lines that are not released first.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));

import { BomStatusConfirmDialog } from "./bom-status-confirm-dialog";

const onConfirm = vi.fn();
const onCancel = vi.fn();
const open = (target: "RELEASED" | "OBSOLETE") =>
  render(
    <BomStatusConfirmDialog
      bomId="bom-1"
      bomName="RVW-2000 bracket assembly"
      target={target}
      submitting={false}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchJson.mockResolvedValue({
    unreleased: [{ itemNumber: "002", label: "PRT-00001", why: "WIP" }],
    summary: "1 line is not released: 002 PRT-00001 (WIP)",
  });
});

describe("BomStatusConfirmDialog", () => {
  it("shows the line that is not released, and releases only on a deliberate yes", async () => {
    const user = userEvent.setup();
    open("RELEASED");

    expect(await screen.findByText("1 line is not released:")).toBeInTheDocument();
    expect(screen.getByText("002 PRT-00001 (WIP)")).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Release anyway" }));
    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it("can go back instead", async () => {
    const user = userEvent.setup();
    open("RELEASED");
    await screen.findByText("002 PRT-00001 (WIP)");

    await user.click(screen.getByRole("button", { name: "Go back" }));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("still asks when every line is released, with nothing to acknowledge", async () => {
    api.fetchJson.mockResolvedValue({ unreleased: [], summary: "" });
    const user = userEvent.setup();
    open("RELEASED");

    expect(await screen.findByText("Every line on it is released.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Release" }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it("says that obsolete has no way back, and reads no lines for it", async () => {
    const user = userEvent.setup();
    open("OBSOLETE");

    expect(screen.getByText(/cannot be moved back/)).toBeInTheDocument();
    expect(api.fetchJson).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Make obsolete" }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });
});
