import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api-client";
import { TenantProvider } from "@/components/providers/tenant-provider";
import { AccountDetailsCard, PROFILE_URL } from "./account-details-card";

/**
 * The name is the one editable thing here. Saving it has to reach the header
 * and the avatars, which read it from the server-rendered layout, so a save
 * is followed by a refresh; and a refusal has to show the server's reason.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", async (original) => ({
  ...(await original<typeof import("@/lib/api-client")>()),
  fetchJson: api.fetchJson,
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const me = {
  id: "me",
  fullName: "Marta Riuz",
  email: "marta@example.com",
  tenantId: "tenant-1",
  tenantName: "Acme",
  tenantSlug: "acme",
  role: "Engineer",
  permissions: [],
};

const renderCard = () =>
  render(
    <TenantProvider tenantUser={me}>
      <AccountDetailsCard />
    </TenantProvider>
  );

const nameField = () => screen.getByLabelText("Name") as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

async function retype(value: string) {
  const user = userEvent.setup();
  await user.clear(nameField());
  if (value) await user.type(nameField(), value);
  return user;
}

beforeEach(() => {
  api.fetchJson.mockReset().mockResolvedValue({ fullName: "Marta Ruiz" });
  toast.success.mockReset();
  toast.error.mockReset();
  router.refresh.mockReset();
});

describe("AccountDetailsCard", () => {
  it("starts from the current name, with nothing to save", () => {
    renderCard();

    expect(nameField().value).toBe("Marta Riuz");
    expect(save().disabled).toBe(true);
    expect(screen.getByText("marta@example.com")).toBeTruthy();
  });

  it("saves a corrected name and refreshes what the rest of the app shows", async () => {
    renderCard();
    const user = await retype("Marta Ruiz");
    await user.click(save());

    await waitFor(() =>
      expect(api.fetchJson).toHaveBeenCalledWith(PROFILE_URL, {
        method: "PATCH",
        body: { fullName: "Marta Ruiz" },
      })
    );
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("Name updated");
    // Saved, so there is nothing left to save.
    await waitFor(() => expect(save().disabled).toBe(true));
  });

  it("does not offer to save spaces, or the same name with spaces around it", async () => {
    renderCard();

    await retype("   ");
    expect(save().disabled).toBe(true);

    await retype("  Marta Riuz ");
    expect(save().disabled).toBe(true);
    expect(api.fetchJson).not.toHaveBeenCalled();
  });

  it("shows the server's reason and keeps what was typed", async () => {
    api.fetchJson.mockRejectedValue(new ApiError("Use 120 characters or fewer", 400));
    renderCard();
    const user = await retype("Marta Ruiz");
    await user.click(save());

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Use 120 characters or fewer"));
    expect(nameField().value).toBe("Marta Ruiz");
    expect(router.refresh).not.toHaveBeenCalled();
    expect(save().disabled).toBe(false);
  });
});
