import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api-client";
import { PasswordCard, PASSWORD_URL } from "./password-card";

/**
 * The card's own rules: the change goes to the server with the current
 * password, the server's reason is what a refusal shows, and someone whose
 * company manages their sign-in is not offered a form.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", async (original) => ({
  ...(await original<typeof import("@/lib/api-client")>()),
  fetchJson: api.fetchJson,
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const current = () => screen.getByLabelText("Current Password") as HTMLInputElement;
const next = () => screen.getByLabelText("New Password") as HTMLInputElement;
const confirm = () => screen.getByLabelText("Confirm New Password") as HTMLInputElement;
const submit = () => screen.getByRole("button", { name: "Update Password" });

async function fill(values: { current: string; next: string; confirm: string }) {
  const user = userEvent.setup();
  await user.type(current(), values.current);
  await user.type(next(), values.next);
  await user.type(confirm(), values.confirm);
  await user.click(submit());
}

beforeEach(() => {
  api.fetchJson.mockReset().mockResolvedValue({ ok: true, otherSessionsSignedOut: true });
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("PasswordCard", () => {
  it("sends the current and the new password, then clears the form", async () => {
    render(<PasswordCard managedBySso={false} />);

    await fill({ current: "old-password", next: "new-password", confirm: "new-password" });

    await waitFor(() =>
      expect(api.fetchJson).toHaveBeenCalledWith(PASSWORD_URL, {
        method: "POST",
        body: { currentPassword: "old-password", newPassword: "new-password" },
      })
    );
    await waitFor(() => expect(current().value).toBe(""));
    expect(next().value).toBe("");
    expect(confirm().value).toBe("");
    expect(toast.success).toHaveBeenCalledWith(
      "Password changed. Your other devices have been signed out."
    );
  });

  it("does not claim the other devices were signed out when they were not", async () => {
    api.fetchJson.mockResolvedValue({ ok: true, otherSessionsSignedOut: false });
    render(<PasswordCard managedBySso={false} />);

    await fill({ current: "old-password", next: "new-password", confirm: "new-password" });

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Password changed."));
  });

  it("shows the server's reason and keeps what was typed", async () => {
    api.fetchJson.mockRejectedValue(new ApiError("Your current password is not right.", 400));
    render(<PasswordCard managedBySso={false} />);

    await fill({ current: "wrong-guess", next: "new-password", confirm: "new-password" });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Your current password is not right.")
    );
    expect(next().value).toBe("new-password");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("asks nothing of the server when the two new passwords differ", async () => {
    render(<PasswordCard managedBySso={false} />);

    await fill({ current: "old-password", next: "new-password", confirm: "new-passw0rd" });

    expect(toast.error).toHaveBeenCalledWith("New passwords do not match");
    expect(api.fetchJson).not.toHaveBeenCalled();
  });

  it("asks nothing of the server for a password that is too short", async () => {
    render(<PasswordCard managedBySso={false} />);

    await fill({ current: "old-password", next: "short", confirm: "short" });

    expect(api.fetchJson).not.toHaveBeenCalled();
  });

  it("offers no form to someone who signs in through their company", () => {
    render(<PasswordCard managedBySso />);

    expect(screen.getByText(/your password is managed there/i)).toBeTruthy();
    expect(screen.queryByLabelText("Current Password")).toBeNull();
    expect(screen.queryByRole("button", { name: "Update Password" })).toBeNull();
  });
});
