import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The first-run checklist. It had four steps, none of them "release a file",
 * which is the job the app is for; each led to a list page; and closing it was
 * remembered only in that browser.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ fetchJson: api.fetchJson }));

import { GettingStarted } from "./getting-started";
import { GETTING_STARTED_COOKIE, gettingStartedStepCount } from "./getting-started-cookie";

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

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchJson.mockResolvedValue({});
  document.cookie = `${GETTING_STARTED_COOKIE}=; max-age=0; path=/`;
  localStorage.clear();
});

describe("GettingStarted", () => {
  it("leads to a released file and an invited teammate", () => {
    render(<GettingStarted {...nothingDone} />);

    expect(screen.getByText("0 of 6 done")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Release your first file/ })).toBeInTheDocument();
    expect(hrefOf(/Invite a teammate/)).toBe("/admin/users?invite=1");
  });

  it("opens each action, not the list it is on", () => {
    render(<GettingStarted {...nothingDone} />);

    expect(hrefOf(/Upload a file/)).toBe("/vault?upload=1");
    expect(hrefOf(/Create your first part/)).toBe("/parts?new=1");
    expect(hrefOf(/Build a bill of materials/)).toBe("/boms?new=1");
    expect(hrefOf(/Submit an engineering change/)).toBe("/ecos?new=1");
  });

  it("does not ask someone who cannot invite people to invite one", () => {
    render(<GettingStarted {...nothingDone} canInvite={false} />);

    expect(screen.getByText("0 of 5 done")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Invite a teammate/ })).toBeNull();
  });

  it("counts a step done only when the thing has happened", () => {
    render(<GettingStarted {...nothingDone} hasFiles hasReleasedFile />);
    expect(screen.getByText("2 of 6 done")).toBeInTheDocument();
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

    await userEvent.setup().click(screen.getByRole("button", { name: "Dismiss getting started" }));

    expect(container).toBeEmptyDOMElement();
    expect(api.fetchJson).toHaveBeenCalledWith("/api/profile/preferences", {
      method: "PATCH",
      body: { gettingStartedDismissed: true },
    });
  });

  it("greets a brand-new workspace by name until its first step is done", () => {
    const { rerender } = render(<GettingStarted {...nothingDone} workspaceName="Bracket Works" />);
    expect(screen.getByText("Welcome to Bracket Works")).toBeInTheDocument();

    rerender(<GettingStarted {...nothingDone} hasFiles workspaceName="Bracket Works" />);
    expect(screen.getByText("Getting started")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
  });

  it("asks an admin to choose the workspace's sections, first", () => {
    render(<GettingStarted {...nothingDone} canChooseSections />);
    const links = screen.getAllByRole("link").map((l) => l.getAttribute("href"));
    expect(links[0]).toBe("/admin/settings#sections");
    expect(screen.getByText("0 of 7 done")).toBeInTheDocument();
  });

  it("leaves the sections step out for someone who cannot change them", () => {
    render(<GettingStarted {...nothingDone} />);
    expect(screen.queryByText(/Choose the sections/)).not.toBeInTheDocument();
  });

  it("lists as many steps as the page sizes its placeholder for", () => {
    for (const canInvite of [false, true]) {
      for (const canChooseSections of [false, true]) {
        const { unmount } = render(
          <GettingStarted
            {...nothingDone}
            canInvite={canInvite}
            canChooseSections={canChooseSections}
          />
        );
        const steps = gettingStartedStepCount(canInvite, canChooseSections);
        expect(screen.getByText(`0 of ${steps} done`)).toBeInTheDocument();
        unmount();
      }
    }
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
