import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { listenForInstallPrompt, resetInstallPromptForTests } from "@/hooks/use-install-prompt";
import { InstallAppCard } from "./install-app-card";

/**
 * The card offers what the browser allows: a button once the browser has
 * offered to install, instructions until then, and nothing to do once PACE is
 * running as the installed app.
 */

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

function setStandalone(matches: boolean) {
  window.matchMedia = vi.fn().mockReturnValue({ matches }) as unknown as typeof window.matchMedia;
}

function offerInstall(outcome: "accepted" | "dismissed") {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: vi.fn().mockResolvedValue(undefined),
    userChoice: Promise.resolve({ outcome }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

let stop: () => void;
beforeEach(() => {
  toast.success.mockReset();
  setStandalone(false);
  stop = listenForInstallPrompt();
});
afterEach(() => {
  stop();
  resetInstallPromptForTests();
});

describe("InstallAppCard", () => {
  it("explains how to install when the browser has not offered", () => {
    render(<InstallAppCard />);
    expect(screen.queryByRole("button", { name: /install app/i })).toBeNull();
    expect(screen.getByText(/Add to Dock/)).toBeInTheDocument();
  });

  it("installs through the browser's prompt, caught before the card mounted", async () => {
    const event = offerInstall("accepted");
    expect(event.defaultPrevented).toBe(true);
    render(<InstallAppCard />);

    await userEvent.click(screen.getByRole("button", { name: /install app/i }));

    expect(event.prompt).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledWith("PACE is installed");
  });

  it("drops the used prompt when the person declines", async () => {
    offerInstall("dismissed");
    render(<InstallAppCard />);

    await userEvent.click(screen.getByRole("button", { name: /install app/i }));

    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /install app/i })).toBeNull();
  });

  it("says it is installed when running as the app", () => {
    setStandalone(true);
    render(<InstallAppCard />);
    expect(screen.getByText(/installed on this device/)).toBeInTheDocument();
  });
});
