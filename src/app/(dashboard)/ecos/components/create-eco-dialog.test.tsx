/**
 * What is worth pinning about this dialog:
 *
 *   - the title and description fields are reachable by their labels. The
 *     labels used to sit beside the inputs without pointing at them, so a
 *     screen reader announced unnamed text boxes and the end-to-end suite
 *     could not find either field;
 *   - what is sent: an untouched reason or change type goes as null, not as
 *     an empty string, and priority defaults to MEDIUM;
 *   - when the server refuses, its own message reaches the user and the
 *     dialog stays open with what they typed.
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

import { CreateEcoDialog } from "./create-eco-dialog";
import { ApiError } from "@/lib/api-client";

function renderDialog() {
  const onCreated = vi.fn();
  const onOpenChange = vi.fn();
  render(<CreateEcoDialog open onOpenChange={onOpenChange} onCreated={onCreated} />);
  return { onCreated, onOpenChange };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("CreateEcoDialog", () => {
  it("creates an ECO from the labelled title and description", async () => {
    const user = userEvent.setup();
    const created = { id: "eco-1", ecoNumber: "ECO-0007", title: "Tighten bore tolerance" };
    fetchJsonMock.mockResolvedValue(created);
    const { onCreated, onOpenChange } = renderDialog();

    await user.type(await screen.findByLabelText("Title"), "Tighten bore tolerance");
    await user.type(screen.getByLabelText("Description"), "Bearings walk at 40 C");
    await user.click(screen.getByRole("button", { name: "Create ECO" }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(fetchJsonMock).toHaveBeenCalledWith("/api/ecos", {
      method: "POST",
      body: {
        title: "Tighten bore tolerance",
        description: "Bearings walk at 40 C",
        priority: "MEDIUM",
        reason: null,
        changeType: null,
      },
    });
    expect(toastMock.success).toHaveBeenCalledWith("ECO created");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("will not submit without a title", async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.type(await screen.findByLabelText("Description"), "No title yet");

    expect(screen.getByRole("button", { name: "Create ECO" })).toBeDisabled();
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the create is refused, and stays open", async () => {
    const user = userEvent.setup();
    fetchJsonMock.mockRejectedValue(
      new ApiError("Could not allocate a unique ECO number. Please try again.", 409)
    );
    const { onCreated, onOpenChange } = renderDialog();

    const title = await screen.findByLabelText("Title");
    await user.type(title, "Tighten bore tolerance");
    await user.click(screen.getByRole("button", { name: "Create ECO" }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Could not allocate a unique ECO number. Please try again."
      )
    );
    expect(onCreated).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(title).toHaveValue("Tighten bore tolerance");
  });
});
