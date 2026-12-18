import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsClient } from "./settings-client";

/**
 * The page is long, so its Save lives in a bar that appears once something
 * changes and stays in view. The tests are about when the bar shows, what
 * Discard puts back, and that walking away from a change asks first.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

function renderPage() {
  render(
    <>
      <SettingsClient
        tenantName="Acme"
        tenantSlug="acme"
        logo={null}
        initialSettings={{ partNumberPrefix: "PRT-" }}
      />
      <a href="/admin/roles">Roles</a>
    </>
  );
}

const bar = () => screen.queryByRole("region", { name: "Unsaved changes" });
const companyName = () => screen.getByLabelText("Company Name") as HTMLInputElement;

beforeEach(() => {
  fetchJson.mockReset();
  fetchJson.mockResolvedValue({});
  toastCalls.success.mockReset();
  toastCalls.error.mockReset();
});

afterEach(() => vi.restoreAllMocks());

describe("SettingsClient save bar", () => {
  it("shows no Save until something changes, and hides it again when changed back", async () => {
    renderPage();
    const user = userEvent.setup();
    expect(bar()).toBeNull();

    await user.type(companyName(), "!");
    expect(bar()).not.toBeNull();

    await user.type(companyName(), "{Backspace}");
    expect(bar()).toBeNull();
  });

  it("Discard puts every field back as it was loaded", async () => {
    renderPage();
    const user = userEvent.setup();

    await user.clear(companyName());
    await user.type(companyName(), "Other Co");
    await user.click(screen.getByRole("switch", { name: /Block self-approval/ }));
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(companyName().value).toBe("Acme");
    expect(screen.getByRole("switch", { name: /Block self-approval/ })).not.toBeChecked();
    expect(bar()).toBeNull();
    expect(fetchJson).not.toHaveBeenCalledWith("/api/settings", expect.anything());
  });

  it("saves from the bar, then counts what was saved as the new starting point", async () => {
    renderPage();
    const user = userEvent.setup();

    await user.type(companyName(), " Ltd");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(toastCalls.success).toHaveBeenCalled());
    expect(fetchJson).toHaveBeenCalledWith(
      "/api/settings",
      expect.objectContaining({
        method: "PUT",
        body: expect.objectContaining({ name: "Acme Ltd" }),
      })
    );
    expect(bar()).toBeNull();
  });

  it("keeps the change and the bar when the save is refused", async () => {
    fetchJson.mockRejectedValue(new Error("Prefix is too long"));
    renderPage();
    const user = userEvent.setup();

    await user.type(companyName(), " Ltd");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(toastCalls.error).toHaveBeenCalledWith("Prefix is too long"));
    expect(companyName().value).toBe("Acme Ltd");
    expect(bar()).not.toBeNull();
  });

  it("asks before a link leaves the page with a change, and stays if told no", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderPage();
    const user = userEvent.setup();

    const followed = vi.fn((e: MouseEvent) => e.preventDefault());
    const link = screen.getByRole("link", { name: "Roles" });
    link.addEventListener("click", followed);

    await user.click(link);
    expect(confirm).not.toHaveBeenCalled();
    expect(followed).toHaveBeenCalledTimes(1);

    await user.type(companyName(), "!");
    await user.click(link);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(followed).toHaveBeenCalledTimes(1);
  });
  it("names each choice in words on the closed select, not by its stored code", () => {
    renderPage();
    expect(screen.getByText("PACE — unit cost is edited here")).toBeInTheDocument();
    expect(screen.getByText("Auto (server assigns next number)")).toBeInTheDocument();
    expect(screen.queryByText("OPEN")).not.toBeInTheDocument();
    expect(screen.queryByText("AUTO")).not.toBeInTheDocument();
  });
});
