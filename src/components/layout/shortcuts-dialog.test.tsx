import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { useShortcutsKey } from "./shortcuts-dialog";

function Harness({ onOpen }: { onOpen: () => void }) {
  useShortcutsKey(onOpen);
  return <input aria-label="field" />;
}

describe("useShortcutsKey", () => {
  it("opens the list on ?", () => {
    const onOpen = vi.fn();
    render(<Harness onOpen={onOpen} />);
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("leaves ? alone while typing", () => {
    const onOpen = vi.fn();
    const { getByLabelText } = render(<Harness onOpen={onOpen} />);
    fireEvent.keyDown(getByLabelText("field"), { key: "?", shiftKey: true });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("ignores ? with a modifier", () => {
    const onOpen = vi.fn();
    render(<Harness onOpen={onOpen} />);
    fireEvent.keyDown(document.body, { key: "?", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "?", metaKey: true });
    expect(onOpen).not.toHaveBeenCalled();
  });
});
