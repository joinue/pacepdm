import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The first-run checklist. It had four steps, none of them "release a file",
 * which is the job the app is for; each led to a list page; and closing it was
 * remembered only in that browser.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn(), refresh: vi.fn(), toast: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (e: unknown) => String(e),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: api.refresh }) }));
vi.mock("sonner", () => ({ toast: Object.assign(api.toast, { error: vi.fn() }) }));

import { GettingStarted } from "./getting-started";
import { GETTING_STARTED_COOKIE } from "./getting-started-cookie";

const nothingDone = {
  hasFiles: false,
  hasParts: false,
  hasBoms: false,
  hasSubmittedEco: false,
  hasReleasedFile: false,
  hasTeammate: false,
  canInvite: true,
  dismissed: false,
};
const hrefOf = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href");
const showAll = () => userEvent.setup().click(screen.getByRole("button", { name: "Show all" }));

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchJson.mockResolvedValue({});
  document.cookie = `${GETTING_STARTED_COOKIE}=; max-age=0; path=/`;
  localStorage.clear();
});

describe("GettingStarted", () => {
  it("is one line naming the next step until the list is opened", async () => {
    render(<GettingStarted {...nothingDone} hasFiles />);

    expect(screen.getByRole("progressbar")).toHaveTextContent("1 of 6 done");
    expect(hrefOf(/Next:.*Release your first file/)).toBe("/vault");
    expect(screen.queryByRole("link", { name: /Build a bill of materials/ })).toBeNull();

    await showAll();
    expect(hrefOf(/Build a bill of materials/)).toBe("/boms?new=1");
  });

  it("leads to a released file and an invited teammate", async () => {
    render(<GettingStarted {...nothingDone} />);
    await showAll();

    expect(screen.getByRole("progressbar")).toHaveTextContent("0 of 6 done");
    expect(screen.getByRole("link", { name: /Release your first file/ })).toBeInTheDocument();
    expect(hrefOf(/Invite a teammate/)).toBe("/admin/users?invite=1");
  });

  it("opens each action, not the list it is on", async () => {
    render(<GettingStarted {...nothingDone} />);
    await showAll();

    expect(hrefOf(/Upload a file/)).toBe("/vault?upload=1");
    expect(hrefOf(/Create your first part/)).toBe("/parts?new=1");
    expect(hrefOf(/Build a bill of materials/)).toBe("/boms?new=1");
    expect(hrefOf(/Submit an engineering change/)).toBe("/ecos?new=1");
  });

  it("does not ask someone who cannot invite people to invite one", async () => {
    render(<GettingStarted {...nothingDone} canInvite={false} />);
    await showAll();

    expect(screen.getByRole("progressbar")).toHaveTextContent("0 of 5 done");
    expect(screen.queryByRole("link", { name: /Invite a teammate/ })).toBeNull();
  });

  it("counts a step done only when the thing has happened", () => {
    render(<GettingStarted {...nothingDone} hasFiles hasReleasedFile />);
    expect(screen.getByRole("progressbar")).toHaveTextContent("2 of 6 done");
  });

  it("goes away when every step is done, or when it was closed before", () => {
    const allDone = {
      ...nothingDone,
      hasFiles: true,
      hasParts: true,
      hasBoms: true,
      hasSubmittedEco: true,
      hasReleasedFile: true,
      hasTeammate: true,
    };
    const done = render(<GettingStarted {...allDone} />);
    expect(done.container).toBeEmptyDOMElement();
    done.unmount();

    const closed = render(<GettingStarted {...nothingDone} dismissed />);
    expect(closed.container).toBeEmptyDOMElement();
  });

  it("remembers being closed on the person's account, not only in this browser", async () => {
    const { container } = render(<GettingStarted {...nothingDone} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "Hide getting started" }));

    expect(container).toBeEmptyDOMElement();
    expect(api.fetchJson).toHaveBeenCalledWith("/api/profile/preferences", {
      method: "PATCH",
      body: { gettingStartedDismissed: true },
    });
  });

  it("says where to bring it back from, and can be undone", async () => {
    const { container } = render(<GettingStarted {...nothingDone} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Hide getting started" }));

    const [title, options] = api.toast.mock.calls[0];
    expect(title).toBe("Getting started hidden");
    expect(options.description).toMatch(/Customize Home/);

    await act(() => options.action.onClick());
    expect(container).not.toBeEmptyDOMElement();
    expect(api.fetchJson).toHaveBeenLastCalledWith("/api/profile/preferences", {
      method: "PATCH",
      body: { gettingStartedDismissed: false },
    });
    expect(document.cookie).not.toContain(`${GETTING_STARTED_COOKIE}=1`);
  });

  it("skips one step without closing the rest, and brings it back", async () => {
    render(<GettingStarted {...nothingDone} />);
    await showAll();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Skip Submit an engineering change" }));

    expect(screen.getByRole("progressbar")).toHaveTextContent("0 of 5 done");
    expect(screen.queryByRole("link", { name: /Submit an engineering change/ })).toBeNull();
    expect(api.fetchJson).toHaveBeenCalledWith("/api/profile/preferences", {
      method: "PATCH",
      body: { gettingStartedSkipped: ["eco"] },
    });

    await user.click(
      screen.getByRole("button", { name: "Bring back Submit an engineering change" })
    );
    expect(screen.getByRole("progressbar")).toHaveTextContent("0 of 6 done");
    expect(api.fetchJson).toHaveBeenLastCalledWith("/api/profile/preferences", {
      method: "PATCH",
      body: { gettingStartedDismissed: false, gettingStartedSkipped: [] },
    });
  });

  it("puts a skipped step back when the save fails", async () => {
    api.fetchJson.mockRejectedValueOnce(new Error("offline"));
    render(<GettingStarted {...nothingDone} />);
    await showAll();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Skip Build a bill of materials" }));

    expect(screen.getByRole("progressbar")).toHaveTextContent("0 of 6 done");
    expect(screen.getByRole("link", { name: /Build a bill of materials/ })).toBeInTheDocument();
  });

  it("leaves out steps skipped before", () => {
    render(<GettingStarted {...nothingDone} skipped={["eco", "bom"]} />);
    expect(screen.getByRole("progressbar")).toHaveTextContent("0 of 4 done");
  });

  it("greets a brand-new workspace by name until its first step is done", () => {
    const { rerender } = render(<GettingStarted {...nothingDone} workspaceName="Bracket Works" />);
    expect(screen.getByText("Welcome to Bracket Works")).toBeInTheDocument();

    rerender(<GettingStarted {...nothingDone} hasFiles workspaceName="Bracket Works" />);
    expect(screen.getByText("Getting started")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  });

  it("asks an admin to choose the workspace's sections, first", async () => {
    render(<GettingStarted {...nothingDone} canChooseSections />);
    await showAll();
    const links = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(links[0]).toBe("/admin/settings#sections");
    expect(screen.getByRole("progressbar")).toHaveTextContent("0 of 7 done");
  });

  it("leaves the sections step out for someone who cannot change them", () => {
    render(<GettingStarted {...nothingDone} />);
    expect(screen.queryByText(/Choose the sections/)).not.toBeInTheDocument();
  });

  it("remembers a finished checklist as closed, so it is not asked for again", () => {
    const { container } = render(
      <GettingStarted
        hasFiles
        hasParts
        hasBoms
        hasSubmittedEco
        hasReleasedFile
        hasTeammate
        canInvite
        dismissed={false}
      />
    );

    expect(container).toBeEmptyDOMElement();
    expect(document.cookie).toContain(`${GETTING_STARTED_COOKIE}=1`);
    expect(api.fetchJson).toHaveBeenCalledWith("/api/profile/preferences", {
      method: "PATCH",
      body: { gettingStartedDismissed: true },
    });
  });
});
