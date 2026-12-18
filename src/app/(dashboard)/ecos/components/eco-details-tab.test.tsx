import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EcoDetailsTab } from "./eco-details-tab";
import type { ECO } from "../types";

/**
 * The edit form's Save and Cancel live in a bar that stays in view. The tests
 * are about what the bar says, that an unchanged Save only closes the form,
 * and that the view is told when there is an edit to lose.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));

const ECO_A: ECO = {
  id: "eco-a",
  ecoNumber: "ECO-0001",
  title: "Thicker bracket",
  description: "Go to 3 mm",
  status: "DRAFT",
  priority: "MEDIUM",
  reason: null,
  changeType: null,
  costImpact: null,
  disposition: null,
  effectivity: null,
  effectivityType: null,
  effectiveFrom: null,
  effectiveSerial: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};

function setup(onDirtyChange = vi.fn(), onUpdated = vi.fn()) {
  render(<EcoDetailsTab eco={ECO_A} onUpdated={onUpdated} onDirtyChange={onDirtyChange} />);
  return { user: userEvent.setup(), onDirtyChange, onUpdated };
}

const title = () => screen.getAllByRole("textbox")[0] as HTMLInputElement;

// The panel's ScrollArea asks the browser for running animations; jsdom has
// none to give.
Element.prototype.getAnimations ??= () => [];

beforeEach(() => {
  fetchJson.mockReset();
  toastCalls.success.mockReset();
  toastCalls.error.mockReset();
});

describe("EcoDetailsTab edit form", () => {
  it("shows the bar for as long as the form is open, and says when there is a change", async () => {
    const { user, onDirtyChange } = setup();
    await user.click(screen.getByRole("button", { name: /Edit Details/ }));

    expect(screen.getByText("No changes yet.")).toBeVisible();
    await user.type(title(), "s");
    expect(screen.getByText("You have unsaved changes.")).toBeVisible();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("closes without a request when Save has nothing to save", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Edit Details/ }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(fetchJson).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Edit Details/ })).toBeVisible();
  });

  it("saves a change from the bar, and Enter in a field does the same", async () => {
    fetchJson.mockImplementation((_url: string, init: { body: Partial<ECO> }) =>
      Promise.resolve({ ...ECO_A, ...init.body })
    );
    const { user, onUpdated } = setup();
    await user.click(screen.getByRole("button", { name: /Edit Details/ }));
    await user.type(title(), "s{Enter}");

    await waitFor(() => expect(onUpdated).toHaveBeenCalled());
    expect(fetchJson).toHaveBeenCalledWith(
      "/api/ecos/eco-a",
      expect.objectContaining({
        method: "PUT",
        body: expect.objectContaining({ title: "Thicker brackets" }),
      })
    );
    expect(screen.getByRole("button", { name: /Edit Details/ })).toBeVisible();
  });

  it("will not save an empty title", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Edit Details/ }));
    await user.clear(title());

    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });
});
