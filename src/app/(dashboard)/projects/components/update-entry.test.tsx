import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UpdateEntry } from "./update-entry";
import type { ProjectUpdate } from "./update-form";

/**
 * Correcting a weekly update from the drawer: offered only where the server
 * says the caller may still correct it, saved through the correction route,
 * and on a refusal the server's reason is shown and the record left alone.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock("sonner", () => ({ toast: toastCalls }));

const base: ProjectUpdate = {
  id: "up-1",
  projectId: "card-1",
  authorId: "u-ana",
  dueFor: "2027-01-08",
  health: "ON_TRACK",
  changed: "Arm casting redesinged",
  next: null,
  blockedOrDecision: null,
  noChange: false,
  createdAt: "2027-01-06T16:00:00.000Z",
  editedAt: null,
  correctable: true,
};

function renderEntry(over: Partial<ProjectUpdate> = {}, canEdit = true) {
  const onCorrected = vi.fn();
  render(
    <UpdateEntry
      update={{ ...base, ...over }}
      authorName="Ana"
      canEdit={canEdit}
      onCorrected={onCorrected}
    />
  );
  return onCorrected;
}

beforeEach(() => {
  fetchJson.mockReset();
  toastCalls.success.mockReset();
  toastCalls.error.mockReset();
});

describe("UpdateEntry", () => {
  it("offers no correction where the server says it is no longer possible", () => {
    renderEntry({ correctable: false });
    expect(screen.queryByRole("button", { name: /correct/i })).toBeNull();
  });

  it("offers no correction to someone who cannot edit the board", () => {
    renderEntry({}, false);
    expect(screen.queryByRole("button", { name: /correct/i })).toBeNull();
  });

  it("saves the correction through the correction route and hands back the row", async () => {
    const saved = { ...base, changed: "Arm casting redesigned", editedAt: "2027-01-06T17:00:00Z" };
    delete (saved as Partial<ProjectUpdate>).correctable;
    fetchJson.mockResolvedValue(saved);
    const onCorrected = renderEntry();

    await userEvent.click(screen.getByRole("button", { name: /correct/i }));
    const changed = screen.getByLabelText("What changed this week");
    await userEvent.clear(changed);
    await userEvent.type(changed, "Arm casting redesigned");
    await userEvent.click(screen.getByRole("button", { name: "Save correction" }));

    expect(fetchJson).toHaveBeenCalledWith("/api/projects/card-1/updates/up-1", {
      method: "PATCH",
      body: { changed: "Arm casting redesigned", next: null, blockedOrDecision: null },
    });
    expect(onCorrected).toHaveBeenCalledWith({ ...saved, correctable: true });
    expect(screen.queryByRole("button", { name: "Save correction" })).toBeNull();
  });

  it("closes without saving when nothing was changed", async () => {
    const onCorrected = renderEntry();

    await userEvent.click(screen.getByRole("button", { name: /correct/i }));
    await userEvent.click(screen.getByRole("button", { name: "Save correction" }));

    expect(fetchJson).not.toHaveBeenCalled();
    expect(toastCalls.success).not.toHaveBeenCalled();
    expect(onCorrected).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Save correction" })).toBeNull();
  });

  it("shows the server's reason when the correction is refused, and keeps the form open", async () => {
    fetchJson.mockRejectedValue(new Error("That week's deadline has passed"));
    const onCorrected = renderEntry();

    await userEvent.click(screen.getByRole("button", { name: /correct/i }));
    await userEvent.type(screen.getByLabelText("What changed this week"), " again");
    await userEvent.click(screen.getByRole("button", { name: "Save correction" }));

    expect(toastCalls.error).toHaveBeenCalledWith("That week's deadline has passed");
    expect(onCorrected).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save correction" })).toBeInTheDocument();
  });
});
