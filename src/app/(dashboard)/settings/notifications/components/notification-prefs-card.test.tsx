import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NotificationPrefsCard } from "./notification-prefs-card";

/**
 * Two columns stored in two places, each tick saved as it is clicked. The
 * tests are about the card showing each from its own source, saving each to
 * its own route in click order, putting back a tick the server refused, and
 * being honest when the workspace has switched email off.
 */

const fetchJson = vi.hoisted(() => vi.fn());
const toastCalls = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("sonner", () => ({ toast: toastCalls }));

const EMAIL = "/api/profile/email-prefs";
const MINE = "/api/profile/preferences";
const WORKSPACE = "/api/settings";

interface Served {
  email?: Record<string, boolean>;
  muted?: string[];
  workspaceEmail?: boolean;
  patch?: (url: string) => Promise<unknown>;
}

function serve({ email = {}, muted = [], workspaceEmail = true, patch }: Served = {}) {
  fetchJson.mockImplementation((url: string, init?: { method?: string }) => {
    if (init?.method === "PATCH") return patch ? patch(url) : Promise.resolve({});
    if (url === EMAIL) return Promise.resolve({ prefs: email });
    if (url === MINE) return Promise.resolve({ preferences: { mutedInApp: muted } });
    if (url === WORKSPACE) {
      return Promise.resolve({ settings: { emailNotifications: workspaceEmail } });
    }
    return Promise.reject(new Error(`unexpected request: ${url}`));
  });
}

const box = (name: string) => screen.findByRole("checkbox", { name });
const patches = () =>
  fetchJson.mock.calls
    .filter(([, init]) => init?.method === "PATCH")
    .map(([url, init]) => [url, init.body]);

beforeEach(() => {
  fetchJson.mockReset();
  toastCalls.success.mockReset();
  toastCalls.error.mockReset();
});

describe("NotificationPrefsCard", () => {
  it("shows each column from its own source", async () => {
    serve({ email: { eco: false }, muted: ["changelog"] });
    render(<NotificationPrefsCard />);

    // In app: everything on except what is muted.
    expect(await box("Updates: in app")).not.toBeChecked();
    expect(await box("ECOs: in app")).toBeChecked();
    // Email: the stored choice, and the type's own default where none is stored.
    expect(await box("ECOs: email")).not.toBeChecked();
    expect(await box("Approvals: email")).toBeChecked();
    expect(await box("System notices: email")).not.toBeChecked();
  });

  it("saves each tick as it is clicked, each to its own route, in click order", async () => {
    serve({ muted: ["changelog"] });
    render(<NotificationPrefsCard />);
    const user = userEvent.setup();

    await user.click(await box("Lead times: in app")); // mute
    await user.click(await box("Updates: in app")); // unmute
    await user.click(await box("Mentions: email")); // stop emailing

    await waitFor(() => expect(patches()).toHaveLength(3));
    expect(patches()).toEqual([
      [MINE, { mutedInApp: ["changelog", "leadtime"] }],
      [MINE, { mutedInApp: ["leadtime"] }],
      // Only the type that changed: the route merges it over what is stored.
      [EMAIL, { mention: false }],
    ]);
    expect(await screen.findByText(/^Saved\./)).toBeVisible();
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
  });

  it("sends saves one at a time, so a later list is never overtaken", async () => {
    let release: () => void = () => undefined;
    const first = new Promise<unknown>((resolve) => (release = () => resolve({})));
    let calls = 0;
    serve({ patch: () => (++calls === 1 ? first : Promise.resolve({})) });
    render(<NotificationPrefsCard />);
    const user = userEvent.setup();

    await user.click(await box("Lead times: in app"));
    await user.click(await box("Updates: in app"));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(screen.getByText("Saving…")).toBeVisible();

    release();
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1]).toEqual([MINE, { mutedInApp: ["leadtime", "changelog"] }]);
  });

  it("says so when the workspace has turned email off, and locks that column", async () => {
    serve({ workspaceEmail: false });
    render(<NotificationPrefsCard />);

    expect(await screen.findByText(/workspace has turned email notifications off/i)).toBeVisible();
    expect(await box("Approvals: email")).toHaveAttribute("aria-disabled", "true");
    // The in-app column is the person's own, and stays theirs.
    expect(await box("Approvals: in app")).not.toHaveAttribute("aria-disabled", "true");
  });

  it("puts back a refused tick and shows the server's reason", async () => {
    serve({ patch: () => Promise.reject(new Error("Could not save your preferences")) });
    render(<NotificationPrefsCard />);
    const user = userEvent.setup();

    const mentions = await box("Mentions: email");
    expect(mentions).toBeChecked();
    await user.click(mentions);

    await waitFor(() =>
      expect(toastCalls.error).toHaveBeenCalledWith("Could not save your preferences")
    );
    expect(await box("Mentions: email")).toBeChecked();
    // The other tick is untouched by the rollback.
    expect(await box("Approvals: email")).toBeChecked();
  });

  it("shows why the choices could not be loaded, instead of a form of defaults", async () => {
    fetchJson.mockImplementation((url: string) =>
      url === MINE
        ? Promise.reject(new Error("Could not load your preferences"))
        : Promise.resolve({ prefs: {}, settings: {} })
    );
    render(<NotificationPrefsCard />);

    expect(await screen.findByText("Could not load your preferences")).toBeVisible();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});
