import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { PopupBehaviour, guardSwipeClose, popupInitialFocus } from "./popup-form";

/** Makes the main pointer a finger (a phone) or a mouse. */
function pointer(kind: "finger" | "mouse") {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: kind === "finger" && query === "(pointer: coarse)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as MediaQueryList
  );
}

/** The part of the page the browser is showing. jsdom has none. */
class Viewport extends EventTarget {
  height = window.innerHeight;
  offsetTop = 0;
  scale = 1;
}

function Popup({ autoFocus = false }: { autoFocus?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} tabIndex={-1} data-testid="popup">
      <PopupBehaviour popupRef={ref} />
      <button type="button">Close</button>
      <input aria-label="Name" autoFocus={autoFocus} />
    </div>
  );
}

let viewport: Viewport;

beforeEach(() => {
  viewport = new Viewport();
  Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
  // jsdom lays nothing out, so every element reads as hidden.
  vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (
    this: HTMLElement
  ) {
    return this.parentElement;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "visualViewport");
});

/** Raises a keyboard `height` tall, or lowers it with 0. */
function keyboard(height: number) {
  viewport.height = window.innerHeight - height;
  viewport.dispatchEvent(new Event("resize"));
}

describe("what a pop-up focuses when it opens", () => {
  it("is the first text field with a mouse", () => {
    pointer("mouse");
    render(<Popup />);
    expect(popupInitialFocus(screen.getByTestId("popup"))).toBe(screen.getByLabelText("Name"));
  });

  it("is the pop-up itself on a touch screen, so no keyboard comes up", () => {
    pointer("finger");
    render(<Popup />);
    expect(popupInitialFocus(screen.getByTestId("popup"))).toBe(screen.getByTestId("popup"));
  });

  it("takes focus back from an autoFocus field on a touch screen", () => {
    pointer("finger");
    render(<Popup autoFocus />);
    expect(document.activeElement).toBe(screen.getByTestId("popup"));
  });

  it("leaves an autoFocus field focused with a mouse", () => {
    pointer("mouse");
    render(<Popup autoFocus />);
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });
});

describe("a pop-up beside an on-screen keyboard", () => {
  const inset = () => screen.getByTestId("popup").style.getPropertyValue("--keyboard-inset");
  const visible = () => screen.getByTestId("popup").style.getPropertyValue("--visible-height");

  it("is told how much of the screen the keyboard covers, and what is left", () => {
    pointer("finger");
    render(<Popup />);
    expect(inset()).toBe("");

    keyboard(300);
    expect(inset()).toBe("300px");
    expect(visible()).toBe(`${window.innerHeight - 300}px`);

    keyboard(0);
    expect(inset()).toBe("");
    expect(visible()).toBe("");
  });

  it("counts only what is covered below the part of the page being shown", () => {
    pointer("finger");
    render(<Popup />);
    // The browser slid the page up 120px to show the field being typed in.
    viewport.offsetTop = 120;
    keyboard(300);
    expect(inset()).toBe("180px");
  });

  it("keeps the field being typed in on show", () => {
    pointer("finger");
    const frame = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback) => (callback(0), 0));
    render(<Popup />);
    const field = screen.getByLabelText("Name");
    field.focus();
    const scrolled = vi.spyOn(field, "scrollIntoView");

    keyboard(300);
    expect(frame).toHaveBeenCalled();
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("does not mistake a pinch-zoom or a browser toolbar for a keyboard", () => {
    pointer("finger");
    render(<Popup />);

    viewport.scale = 2;
    keyboard(300);
    expect(inset()).toBe("");

    viewport.scale = 1;
    keyboard(56);
    expect(inset()).toBe("");
  });

  it("does nothing with a mouse", () => {
    pointer("mouse");
    render(<Popup />);
    keyboard(300);
    expect(inset()).toBe("");
  });

  it("stops listening when the pop-up closes", () => {
    pointer("finger");
    const { unmount } = render(<Popup />);
    const popup = screen.getByTestId("popup");
    unmount();
    keyboard(300);
    expect(popup.style.getPropertyValue("--keyboard-inset")).toBe("");
  });
});

/**
 * Sheets and dialogs swipe closed. A swipe is easy to make by accident, so
 * typed input is not thrown away by one without asking, as with Esc.
 */
describe("swiping a pop-up closed", () => {
  function Typed() {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <div ref={ref} data-testid="popup">
        <PopupBehaviour popupRef={ref} />
        <input aria-label="Name" />
      </div>
    );
  }

  function swipeClose(popup: HTMLElement | null, reason = "swipe") {
    const details = { reason, cancel: vi.fn() };
    guardSwipeClose(popup, false, details);
    return details;
  }

  afterEach(() => vi.restoreAllMocks());

  it("closes without asking when nothing was typed", () => {
    render(<Typed />);
    const confirm = vi.spyOn(window, "confirm");
    expect(swipeClose(screen.getByTestId("popup")).cancel).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks once something was typed, and springs back if told to keep it", () => {
    render(<Typed />);
    // What a person typing sets. jsdom cannot make a trusted input event, and
    // only trusted ones count, so set it directly.
    const popup = screen.getByTestId("popup");
    popup.setAttribute("data-unsaved", "");
    vi.spyOn(window, "confirm").mockReturnValue(false);
    expect(swipeClose(popup).cancel).toHaveBeenCalledTimes(1);
  });

  it("closes, and stops asking, when told to discard", () => {
    render(<Typed />);
    const popup = screen.getByTestId("popup");
    popup.setAttribute("data-unsaved", "");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    expect(swipeClose(popup).cancel).not.toHaveBeenCalled();
    expect(popup.hasAttribute("data-unsaved")).toBe(false);
  });

  it("leaves every other way of closing to its own handling", () => {
    render(<Typed />);
    const popup = screen.getByTestId("popup");
    popup.setAttribute("data-unsaved", "");
    const confirm = vi.spyOn(window, "confirm");
    expect(swipeClose(popup, "close-press").cancel).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
  });
});
