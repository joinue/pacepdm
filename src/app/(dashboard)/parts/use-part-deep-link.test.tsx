import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));

/** The address bar changing, as the router would report it on the next render. */
function urlBecomes(query: string) {
  nav.params = new URLSearchParams(query);
}

vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params }));

import { usePartDeepLink } from "./use-part-deep-link";

function mount(query: string, opened: boolean | void = true) {
  urlBecomes(query);
  const onOpen = vi.fn(async () => opened);
  const hook = renderHook(
    (props: { selectedPartId: string | null }) => usePartDeepLink({ ...props, onOpen }),
    { initialProps: { selectedPartId: null as string | null } }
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

  /** The list loads 200 at a time; a search result can name any part. */
  it("opens a part the loaded list does not hold", () => {
    const { onOpen } = mount("partId=part-9000");
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("part-9000");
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
    rerender({ selectedPartId: "part-2" }); // opened
    rerender({ selectedPartId: null }); // closed, URL not yet updated

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("opens the same link again when it arrives a second time", () => {
    const { onOpen, rerender } = mount("partId=part-2");
    rerender({ selectedPartId: "part-2" });
    rerender({ selectedPartId: null });

    urlBecomes(""); // the address bar catches up with the close
    rerender({ selectedPartId: null });
    urlBecomes("partId=part-2"); // a notification links to the same part later
    rerender({ selectedPartId: null });

    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  /** A link arrives only because someone clicked it. */
  it("switches to a linked part while another is open", () => {
    const { onOpen, rerender } = mount("");
    rerender({ selectedPartId: "part-1" });
    urlBecomes("partId=part-2");
    rerender({ selectedPartId: "part-1" });

    expect(onOpen).toHaveBeenCalledExactlyOnceWith("part-2");
    expect(replaceState).not.toHaveBeenCalled();
  });

  it("does not open a link for the part already open", () => {
    const { onOpen, rerender } = mount("");
    rerender({ selectedPartId: "part-2" });
    urlBecomes("partId=part-2");
    rerender({ selectedPartId: "part-2" });

    expect(onOpen).not.toHaveBeenCalled();
  });

  /** Otherwise clicking the same link again would not change the URL. */
  it("clears a spent link when the user moves to another part from the list", () => {
    const { rerender } = mount("partId=part-2");
    rerender({ selectedPartId: "part-2" });
    expect(replaceState).not.toHaveBeenCalled();

    rerender({ selectedPartId: "part-5" });
    expect(replaceState).toHaveBeenCalledWith(null, "", "/parts");
  });

  it("clears the link when the part cannot be opened", async () => {
    mount("partId=gone", false);
    await act(async () => {});
    expect(replaceState).toHaveBeenCalledWith(null, "", "/parts");
  });

  it("keeps the link when a newer read overtook this one", async () => {
    mount("partId=part-2", undefined);
    await act(async () => {});
    expect(replaceState).not.toHaveBeenCalled();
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
