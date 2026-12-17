import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useWarnBeforeUnload } from "./use-warn-before-unload";

function unload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("useWarnBeforeUnload", () => {
  it("asks before the page unloads only while active", () => {
    const { rerender, unmount } = renderHook(({ active }) => useWarnBeforeUnload(active), {
      initialProps: { active: false },
    });
    expect(unload()).toBe(false);

    rerender({ active: true });
    expect(unload()).toBe(true);

    rerender({ active: false });
    expect(unload()).toBe(false);

    rerender({ active: true });
    unmount();
    expect(unload()).toBe(false);
  });
});
