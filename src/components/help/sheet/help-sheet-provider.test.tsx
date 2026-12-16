/* eslint-disable @next/next/no-html-link-for-pages -- the provider must catch any anchor, not only next/link */
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

// The panel itself is loaded on demand; here a stand-in says what it was asked to show.
vi.mock("next/dynamic", () => ({
  default: () =>
    function HelpSheetStandIn(props: {
      open: boolean;
      target: { article: string; section?: string };
    }) {
      return props.open ? (
        <div data-testid="help-panel">
          {props.target.article}
          {props.target.section ? `#${props.target.section}` : ""}
        </div>
      ) : null;
    },
}));

import { HelpSheetProvider } from "./help-sheet-provider";

function renderWith(link: React.ReactNode) {
  return render(<HelpSheetProvider>{link}</HelpSheetProvider>);
}

/** Click a link and say whether its navigation was called off. */
function click(name: string, init: MouseEventInit = {}) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  act(() => {
    screen.getByRole("link", { name }).dispatchEvent(event);
  });
  return event.defaultPrevented;
}

describe("HelpSheetProvider", () => {
  it("opens a help article link in the panel instead of following it", () => {
    renderWith(<a href="/help/vault/folder-access#who-can-set-it">Folder help</a>);
    expect(click("Folder help")).toBe(true);
    expect(screen.getByTestId("help-panel")).toHaveTextContent(
      "vault/folder-access#who-can-set-it"
    );
  });

  it("leaves other links, the hub and modified clicks alone", () => {
    renderWith(
      <>
        <a href="/vault?fileId=f1">Vault</a>
        <a href="/help">Hub</a>
        <a href="/help/vault/folder-access" data-help-page="">
          Page
        </a>
        <a href="/help/vault/lifecycle-states">Lifecycle</a>
      </>
    );
    expect(click("Vault")).toBe(false);
    expect(click("Hub")).toBe(false);
    expect(click("Page")).toBe(false);
    expect(click("Lifecycle", { ctrlKey: true })).toBe(false);
    expect(screen.queryByTestId("help-panel")).toBeNull();
  });
});
