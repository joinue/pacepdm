import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/** An admin fixing the letter of a drawing that came in at the wrong revision. */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { CorrectRevisionDialog } from "./correct-revision-dialog";

const onClose = vi.fn();
const onCorrected = vi.fn();
const open = () =>
  render(
    <CorrectRevisionDialog
      fileId="f1"
      fileName="bracket-drawing.pdf"
      current="A"
      onClose={onClose}
      onCorrected={onCorrected}
    />
  );
const field = () => screen.getByLabelText("Revision");
const save = () => screen.getByRole("button", { name: "Correct revision" });

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchJson.mockResolvedValue({ revision: "R2" });
});

describe("CorrectRevisionDialog", () => {
  it("sends the new revision and tells the panel to read again", async () => {
    const user = userEvent.setup();
    open();
    expect(save()).toBeDisabled(); // nothing changed yet

    await user.clear(field());
    await user.type(field(), "R2");
    await user.click(save());

    await waitFor(() => expect(onCorrected).toHaveBeenCalled());
    expect(api.fetchJson).toHaveBeenCalledWith("/api/files/f1/revision", {
      method: "PUT",
      body: { revision: "R2" },
    });
    expect(toast.success).toHaveBeenCalledWith("bracket-drawing.pdf is now Rev R2");
    expect(onClose).toHaveBeenCalled();
  });

  it("says why a revision cannot be used, and does not offer to save it", async () => {
    const user = userEvent.setup();
    open();
    await user.clear(field());
    await user.type(field(), "Z");

    expect(screen.getByRole("alert")).toHaveTextContent(/uses a letter drawing standards reserve/);
    expect(save()).toBeDisabled();
  });

  it("shows the server's reason and stays open when the file turns out to be released", async () => {
    api.fetchJson.mockRejectedValue(new Error("bracket-drawing.pdf has been released"));
    const user = userEvent.setup();
    open();
    await user.clear(field());
    await user.type(field(), "R2");
    await user.click(save());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("bracket-drawing.pdf has been released")
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});
