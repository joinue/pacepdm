import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * "Release changes" was "Mark Implemented": one click, no list, and no way
 * back. It now shows what it will release before it does.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));

import { ReleaseChangesDialog, type ReleasePreview } from "./release-changes-dialog";

const preview: ReleasePreview = {
  ecoNumber: "ECO-0042",
  files: [{ id: "f1", name: "bracket-drawing.pdf" }],
  parts: [{ id: "p1", partNumber: "RVW-1001", toRevision: "R3" }],
  boms: [{ id: "b1", name: "Frame assembly" }],
  unchanged: [{ id: "f2", name: "spacer-drawing.pdf" }],
  blockers: [],
};

const onConfirm = vi.fn();
const onCancel = vi.fn();
const open = () =>
  render(
    <ReleaseChangesDialog
      ecoId="eco-1"
      ecoNumber="ECO-0042"
      submitting={false}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchJson.mockResolvedValue(preview);
});

describe("ReleaseChangesDialog", () => {
  it("lists exactly what will be released, and says it cannot be undone", async () => {
    open();
    const list = await screen.findByTestId("release-preview");

    expect(await within(list).findByText("RVW-1001, as Rev R3")).toBeInTheDocument();
    expect(within(list).getByText("bracket-drawing.pdf")).toBeInTheDocument();
    expect(within(list).getByText("Frame assembly")).toBeInTheDocument();
    expect(list).toHaveTextContent(
      "Already released and unchanged, so left as it is: spacer-drawing.pdf."
    );
    expect(list).toHaveTextContent("This cannot be undone.");
    expect(api.fetchJson).toHaveBeenCalledWith("/api/ecos/eco-1/implement", expect.anything());
  });

  /**
   * An item added as Remove used to be released like any other. It is made
   * obsolete, and the dialog says so before it happens.
   */
  it("lists what will be made obsolete apart from what will be released", async () => {
    api.fetchJson.mockResolvedValue({
      ...preview,
      obsolete: {
        parts: [{ id: "p9", partNumber: "RVW-0900" }],
        files: [{ id: "f9", name: "old-drawing.pdf" }],
        boms: [{ id: "b9", name: "Old frame" }],
      },
    });
    open();
    const obsolete = await screen.findByTestId("release-obsolete");
    expect(obsolete).toHaveTextContent("This will make obsolete:");
    expect(within(obsolete).getByText("Part RVW-0900")).toBeInTheDocument();
    expect(within(obsolete).getByText("BOM Old frame")).toBeInTheDocument();
    expect(within(obsolete).getByText("old-drawing.pdf")).toBeInTheDocument();
  });

  it("can be confirmed when the ECO only makes things obsolete", async () => {
    api.fetchJson.mockResolvedValue({
      ...preview,
      files: [],
      parts: [],
      boms: [],
      unchanged: [],
      obsolete: { parts: [{ id: "p9", partNumber: "RVW-0900" }], files: [], boms: [] },
    });
    open();
    await screen.findByTestId("release-obsolete");
    expect(screen.queryByText("Nothing on this ECO is waiting to be released.")).toBeNull();
    expect(screen.queryByText("This will release:")).toBeNull();
    expect(screen.getByRole("button", { name: "Release changes" })).toBeEnabled();
  });

  it("shows the details a part's release changes, under the part", async () => {
    api.fetchJson.mockResolvedValue({
      ...preview,
      parts: [
        { id: "p1", partNumber: "RVW-1001", toRevision: "R3", changes: { material: "AL7075" } },
      ],
    });
    open();
    const list = await screen.findByTestId("release-preview");
    expect(await within(list).findByText("Material: AL7075")).toBeInTheDocument();
  });

  it("releases only when confirmed", async () => {
    const user = userEvent.setup();
    open();
    const confirm = screen.getByRole("button", { name: "Release changes" });
    // Not before the list has arrived: nobody confirms a list they cannot see.
    expect(confirm).toBeDisabled();

    await screen.findByText("bracket-drawing.pdf");
    expect(onConfirm).not.toHaveBeenCalled();
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("names what stops it and does not offer to release", async () => {
    api.fetchJson.mockResolvedValue({
      ...preview,
      blockers: ["bracket-drawing.pdf is checked out by Bob."],
    });
    open();

    expect(
      await screen.findByText("bracket-drawing.pdf is checked out by Bob.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Release changes" })).toBeDisabled();
    expect(screen.queryByText("This will release:")).toBeNull();
  });

  it("cancels without releasing", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("bracket-drawing.pdf");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
