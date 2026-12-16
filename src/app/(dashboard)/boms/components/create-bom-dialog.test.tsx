/**
 * A small dialog with two things worth pinning:
 *
 *   - the name field is reachable by its label. The label used to sit beside
 *     the input without pointing at it, so a screen reader announced an
 *     unnamed text box and the end-to-end suite could not find the field;
 *   - when the server refuses the create (a duplicate name is the usual
 *     reason), its own message reaches the user and the dialog stays open
 *     with what they typed.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { fetchJsonMock, toastMock } = vi.hoisted(() => ({
  fetchJsonMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return { ...actual, fetchJson: fetchJsonMock };
});

vi.mock("sonner", () => ({ toast: toastMock }));

import { CreateBomDialog } from "./create-bom-dialog";
import { ApiError } from "@/lib/api-client";

function renderDialog() {
  const onCreated = vi.fn();
  const onOpenChange = vi.fn();
  render(<CreateBomDialog open onOpenChange={onOpenChange} onCreated={onCreated} />);
  return { onCreated, onOpenChange };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("CreateBomDialog", () => {
  it("creates a BOM from the labelled name field, trimmed", async () => {
    const user = userEvent.setup();
    fetchJsonMock.mockResolvedValue({ id: "bom-1", name: "Motor Assembly" });
    const { onCreated, onOpenChange } = renderDialog();

    await user.type(await screen.findByLabelText("Name"), "  Motor Assembly ");
    await user.click(screen.getByRole("button", { name: "Create BOM" }));

    await waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith({ id: "bom-1", name: "Motor Assembly" })
    );
    expect(fetchJsonMock).toHaveBeenCalledWith(
      "/api/boms",
      expect.objectContaining({
        method: "POST",
        body: { name: "Motor Assembly" },
        // A retried create sends the same key and gets the same BOM back.
        headers: { "idempotency-key": expect.any(String) },
      })
    );
    expect(toastMock.success).toHaveBeenCalledWith("BOM created");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("will not submit a name that is only spaces", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(await screen.findByLabelText("Name"), "   ");

    expect(screen.getByRole("button", { name: "Create BOM" })).toBeDisabled();
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the create is refused, and stays open", async () => {
    const user = userEvent.setup();
    fetchJsonMock.mockRejectedValue(
      new ApiError('A BOM named "Motor Assembly" already exists at revision A', 409)
    );
    const { onCreated, onOpenChange } = renderDialog();

    const field = await screen.findByLabelText("Name");
    await user.type(field, "Motor Assembly");
    await user.click(screen.getByRole("button", { name: "Create BOM" }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        'A BOM named "Motor Assembly" already exists at revision A'
      )
    );
    expect(onCreated).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(field).toHaveValue("Motor Assembly");
  });
});
