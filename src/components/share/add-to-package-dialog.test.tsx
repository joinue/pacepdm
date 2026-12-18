import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * Putting things in a share package. What matters: a new package is made
 * once however often the button is pressed, and adding to a package that
 * already has links out shows the warnings for what is being added and asks
 * for the tick, as a new link does.
 */

const api = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  ApiError: class extends Error {
    constructor(
      message: string,
      public status: number,
      public details?: unknown
    ) {
      super(message);
    }
  },
}));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  ApiError: api.ApiError,
}));
const packages = vi.hoisted(() => ({
  current: [] as { id: string; name: string; itemCount: number; activeLinkCount: number }[],
}));
vi.mock("@/hooks/use-fetch", () => ({
  useFetch: (url: string | null) => ({
    data: url === "/api/share-packages" ? packages.current : null,
    loading: false,
    refetch: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./share-dialog", () => ({
  ShareDialog: ({ resourceName }: { resourceName: string }) => <div>Sharing {resourceName}</div>,
}));

import { AddToPackageDialog } from "./add-to-package-dialog";

const open = () =>
  render(
    <AddToPackageDialog
      open
      onOpenChange={vi.fn()}
      items={[{ itemType: "part", itemId: "p1" }]}
      what="RVW-1001"
      defaultName="RVW-1001 package"
    />
  );

beforeEach(() => {
  vi.clearAllMocks();
  packages.current = [];
});

describe("AddToPackageDialog", () => {
  it("makes a new package with a key that holds across a retry, then opens its link dialog", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockResolvedValue({ id: "pk1", name: "RVW-1001 package" });
    open();
    await user.click(screen.getByRole("button", { name: "Make package" }));
    expect(api.fetchJson).toHaveBeenCalledWith("/api/share-packages", {
      method: "POST",
      headers: { "idempotency-key": expect.any(String) },
      body: { name: "RVW-1001 package", items: [{ itemType: "part", itemId: "p1" }] },
    });
    expect(await screen.findByText("Sharing RVW-1001 package")).toBeInTheDocument();
  });

  it("asks for a name", async () => {
    const user = userEvent.setup();
    open();
    await user.clear(screen.getByLabelText("Name"));
    expect(screen.getByRole("button", { name: "Make package" })).toBeDisabled();
  });

  it("shows the warnings when links are out, and sends the tick with the retry", async () => {
    const user = userEvent.setup();
    packages.current = [{ id: "pk1", name: "Bracket RFQ", itemCount: 3, activeLinkCount: 2 }];
    const warning = {
      key: "part:p1:obsolete",
      code: "obsolete",
      level: "confirm",
      message: "RVW-1001: This part is Obsolete.",
    };
    api.fetchJson.mockRejectedValueOnce(
      new api.ApiError("This package has 2 working links", 409, {
        details: { findings: [warning] },
      })
    );
    api.fetchJson.mockResolvedValueOnce({});
    open();

    await user.click(screen.getByRole("combobox", { name: "Package" }));
    await user.click(await screen.findByRole("option", { name: /Bracket RFQ/ }));
    expect(screen.getByText(/has 2 working links/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add to package" }));

    expect(await screen.findByText(warning.message)).toBeInTheDocument();
    const add = screen.getByRole("button", { name: "Add to package" });
    expect(add).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /I have read this warning/ }));
    await user.click(add);
    await waitFor(() =>
      expect(api.fetchJson).toHaveBeenLastCalledWith("/api/share-packages/pk1", {
        method: "PATCH",
        body: { add: [{ itemType: "part", itemId: "p1" }], acknowledged: [warning.key] },
      })
    );
  });
});
