import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api-client";
import { AvatarProvider } from "@/components/providers/avatar-provider";
import { TenantProvider } from "@/components/providers/tenant-provider";
import { AVATAR_MAX_BYTES } from "@/lib/avatars";
import { AvatarCard } from "./avatar-card";

/**
 * The card shows a change before the server has agreed to it. So the tests
 * are about the two ways that can end: the server's answer replaces the
 * preview, or the server refuses and the picture goes back to exactly what it
 * was, with the server's own reason on screen.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn(), uploadFile: vi.fn() }));
vi.mock("@/lib/api-client", async (original) => ({
  ...(await original<typeof import("@/lib/api-client")>()),
  fetchJson: api.fetchJson,
  uploadFile: api.uploadFile,
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const me = {
  id: "me",
  fullName: "Marta Ruiz",
  email: "marta@example.com",
  tenantId: "tenant-1",
  tenantName: "Acme",
  tenantSlug: "acme",
  role: "Engineer",
  permissions: [],
};

function renderCard(selfAvatarUrl: string | null = null) {
  return render(
    <TenantProvider tenantUser={me}>
      <AvatarProvider selfId="me" selfAvatarUrl={selfAvatarUrl} available>
        <AvatarCard />
      </AvatarProvider>
    </TenantProvider>
  );
}

const photo = (size = 3) => {
  const file = new File([new Uint8Array(3)], "me.png", { type: "image/png" });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

const picture = (container: HTMLElement) => container.querySelector("img");
const input = () => screen.getByLabelText("Choose a profile picture");

beforeEach(() => {
  api.fetchJson.mockReset();
  api.uploadFile.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  // The workspace list, never answered: the card must work from what the page came with.
  api.fetchJson.mockReturnValue(new Promise(() => {}));
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

describe("AvatarCard", () => {
  it("shows the chosen picture at once, then the stored one when the server answers", async () => {
    let finish!: (value: { avatarUrl: string }) => void;
    api.uploadFile.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { container } = renderCard();

    await userEvent.upload(input(), photo());

    expect(picture(container)).toHaveAttribute("src", "blob:preview");
    expect(api.uploadFile).toHaveBeenCalledWith("/api/profile/avatar", expect.any(File));

    finish({ avatarUrl: "/api/avatars/me-9" });

    await waitFor(() => expect(picture(container)).toHaveAttribute("src", "/api/avatars/me-9"));
    expect(toast.success).toHaveBeenCalledWith("Profile picture updated");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
  });

  it("puts the old picture back and says why when the server refuses", async () => {
    api.uploadFile.mockRejectedValue(
      new ApiError("That file could not be read as an image. Try a PNG or a JPEG.", 422)
    );
    const { container } = renderCard("/api/avatars/me-1");

    await userEvent.upload(input(), photo());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "That file could not be read as an image. Try a PNG or a JPEG."
      )
    );
    expect(picture(container)).toHaveAttribute("src", "/api/avatars/me-1");
  });

  it("does not upload a file the server would refuse for its size", async () => {
    const { container } = renderCard();

    await userEvent.upload(input(), photo(AVATAR_MAX_BYTES + 1));

    expect(api.uploadFile).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Image is too large (max 10 MB)");
    expect(picture(container)).toBeNull();
  });

  it("offers Remove only when there is a picture, and clears it at once", async () => {
    api.fetchJson.mockImplementation((url: string, options?: { method?: string }) =>
      options?.method === "DELETE" ? Promise.resolve({ avatarUrl: null }) : new Promise(() => {})
    );
    const { container } = renderCard("/api/avatars/me-1");

    await userEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(picture(container)).toBeNull();
    expect(screen.getByText("MR")).toBeInTheDocument();
    expect(api.fetchJson).toHaveBeenCalledWith("/api/profile/avatar", { method: "DELETE" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove" })).toBeNull());
    expect(screen.getByRole("button", { name: "Upload picture" })).toBeInTheDocument();
  });

  it("puts the picture back when removing it fails", async () => {
    api.fetchJson.mockImplementation((url: string, options?: { method?: string }) =>
      options?.method === "DELETE"
        ? Promise.reject(new ApiError("Storage is unavailable", 500))
        : new Promise(() => {})
    );
    const { container } = renderCard("/api/avatars/me-1");

    await userEvent.click(screen.getByRole("button", { name: "Remove" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Storage is unavailable"));
    expect(picture(container)).toHaveAttribute("src", "/api/avatars/me-1");
  });
});
