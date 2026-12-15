import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));

/** The address bar changing, as the router would report it on the next render. */
function urlBecomes(query: string) {
  nav.params = new URLSearchParams(query);
}

vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params }));

import { usePartDeepLink } from "./use-part-deep-link";

const LIST = ["part-1", "part-2"];

function mount(query: string, partIds: readonly string[] = LIST) {
  urlBecomes(query);
  const onOpen = vi.fn();
  const hook = renderHook(
    (props: { partIds: readonly string[]; selectedPartId: string | null }) =>
      usePartDeepLink({ ...props, onOpen }),
    { initialProps: { partIds, selectedPartId: null as string | null } }
  );
  return { ...hook, onOpen };
}

let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
});
afterEach(() => replaceState.mockRestore());

describe("usePartDeepLink", () => {
  it("opens the part the link names", () => {
    const { onOpen } = mount("partId=part-2");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("part-2");
  });

  it("waits for the list before opening", () => {
    const { onOpen, rerender } = mount("partId=part-2", []);
    expect(onOpen).not.toHaveBeenCalled();

    rerender({ partIds: LIST, selectedPartId: null });
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("part-2");
  });

  it("ignores a link to a part that is not in the list", () => {
    const { onOpen } = mount("partId=someone-elses-part");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("does nothing without a link", () => {
    const { onOpen } = mount("");
    expect(onOpen).not.toHaveBeenCalled();
  });

  /**
   * Closing drops the selection one render before the address bar catches up.
   * In that render the link is still there and nothing is selected, and the
   * part used to open again.
   */
  it("does not reopen the part in the render after it is closed", () => {
    const { onOpen, rerender } = mount("partId=part-2");
    rerender({ partIds: LIST, selectedPartId: "part-2" }); // opened
    rerender({ partIds: LIST, selectedPartId: null }); // closed, URL not yet updated

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("opens the same link again when it arrives a second time", () => {
    const { onOpen, rerender } = mount("partId=part-2");
    rerender({ partIds: LIST, selectedPartId: "part-2" });
    rerender({ partIds: LIST, selectedPartId: null });

    urlBecomes(""); // the address bar catches up with the close
    rerender({ partIds: LIST, selectedPartId: null });
    urlBecomes("partId=part-2"); // a notification links to the same part later
    rerender({ partIds: LIST, selectedPartId: null });

    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("does not pull the user away from a part they opened themselves", () => {
    const { onOpen, rerender } = mount("", LIST);
    rerender({ partIds: LIST, selectedPartId: "part-1" });
    urlBecomes("partId=part-2");
    rerender({ partIds: LIST, selectedPartId: "part-1" });

    expect(onOpen).not.toHaveBeenCalled();
  });

  /** Closing a part must never open a different one. */
  it("does not open a link that arrived while another part was open, once that part closes", () => {
    const { onOpen, result, rerender } = mount("", LIST);
    rerender({ partIds: LIST, selectedPartId: "part-1" });
    urlBecomes("partId=part-2");
    rerender({ partIds: LIST, selectedPartId: "part-1" });

    result.current.clearDeepLink(); // what closing the detail does
    rerender({ partIds: LIST, selectedPartId: null }); // URL not yet updated

    expect(onOpen).not.toHaveBeenCalled();
  });

  /**
   * A router navigation to the same dynamic page re-renders it on the server
   * for props that did not change.
   */
  it("clears the link from the address bar without a router navigation", () => {
    const { result } = mount("partId=part-2");
    result.current.clearDeepLink();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/parts");
  });
});
