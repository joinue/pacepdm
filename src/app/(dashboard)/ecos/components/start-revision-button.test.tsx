import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The way out of "Released, unchanged — this ECO will not change it": reopen
 * the file for this ECO, from the ECO.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock("sonner", () => ({ toast }));

import { StartRevisionButton } from "./start-revision-button";

const onStarted = vi.fn();
const button = () => (
  <StartRevisionButton
    fileId="f1"
    fileName="spacer-drawing.pdf"
    ecoId="eco-1"
    onStarted={onStarted}
  />
);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("StartRevisionButton", () => {
  it("reopens the file for this ECO and says what to do next", async () => {
    api.fetchJson.mockResolvedValue({ success: true, newState: "WIP" });
    const user = userEvent.setup();
    render(button());

    await user.click(screen.getByRole("button", { name: "Start revision" }));

    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    // The ECO is the reason: no free-text reason is sent.
    expect(api.fetchJson).toHaveBeenCalledWith("/api/files/f1/start-revision", {
      method: "POST",
      body: { ecoId: "eco-1" },
    });
    expect(toast.success).toHaveBeenCalledWith(
      "Revision started for spacer-drawing.pdf. Check in the change, then submit the ECO."
    );
  });

  it("says so when the reopen was sent for approval instead", async () => {
    api.fetchJson.mockResolvedValue({ pendingApproval: true, message: "Approval requested" });
    const user = userEvent.setup();
    render(button());
    await user.click(screen.getByRole("button", { name: "Start revision" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Approval requested"));
  });

  it("shows the server's reason when it refuses, and reloads nothing", async () => {
    api.fetchJson.mockRejectedValue(new Error("ECO-0011 is no longer a draft"));
    const user = userEvent.setup();
    render(button());
    await user.click(screen.getByRole("button", { name: "Start revision" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("ECO-0011 is no longer a draft"));
    expect(onStarted).not.toHaveBeenCalled();
  });
});
