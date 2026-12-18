import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { arrangeHomeSections } from "@/lib/home-sections";
import { CustomizeHome } from "./customize-home";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const fetchJson = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
vi.mock("@/lib/api-client", () => ({
  fetchJson: (...args: unknown[]) => fetchJson(...args),
  errorMessage: (err: unknown) => String(err),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

beforeEach(() => {
  fetchJson.mockClear();
  refresh.mockClear();
});

function open() {
  render(
    <CustomizeHome
      shown={["start-something", "needs-you", "whats-new", "activity"]}
      hidden={[]}
      fullOrder={arrangeHomeSections([])}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Customize Home" }));
}

describe("CustomizeHome", () => {
  it("saves a moved section in its new place and keeps the others where they were", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Move Recent activity up" }));
    fireEvent.click(screen.getByRole("switch", { name: "Show What's new" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(fetchJson).toHaveBeenCalled());
    const [url, init] = fetchJson.mock.calls[0] as [string, { body: unknown }];
    expect(url).toBe("/api/profile/preferences");
    expect(init.body).toEqual({
      homeOrder: [
        "needs-you",
        "team-queues",
        "your-reports",
        "pick-up",
        "your-projects",
        "change-pipeline",
        "activity",
        "whats-new",
      ],
      homeHidden: ["whats-new"],
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("brings a closed getting-started card back, skipped steps and all", async () => {
    document.cookie = "pace-pdm-getting-started-dismissed=1; path=/";
    open();
    const toggle = screen.getByRole("switch", { name: "Show Getting started" });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(fetchJson).toHaveBeenCalledWith("/api/profile/preferences", {
        method: "PATCH",
        body: { gettingStartedDismissed: false, gettingStartedSkipped: [] },
      })
    );
    expect(document.cookie).not.toContain("pace-pdm-getting-started-dismissed=1");
  });

  it("does not move a section above the actions pinned at the top", () => {
    open();
    expect(screen.getByRole("button", { name: "Move Needs you up" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Move Start something up" })).toBeNull();
  });

  it("keeps keyboard focus on the row when its arrow turns itself off", () => {
    open();
    const down = screen.getByRole("button", { name: "Move What's new down" });
    down.focus();
    fireEvent.click(down);
    // What's new is now last: its down arrow is off, so focus is on its up arrow.
    expect(screen.getByRole("button", { name: "Move What's new down" })).toBeDisabled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Move What's new up" }));
  });

  it("puts Home back as it came", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(fetchJson).toHaveBeenCalled());
    expect((fetchJson.mock.calls[0] as [string, { body: unknown }])[1].body).toEqual({
      homeOrder: [],
      homeHidden: [],
    });
  });
});
