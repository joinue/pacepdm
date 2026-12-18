import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
}));

/**
 * Move the address bar without going through the spies, so they record only
 * what the hook itself writes.
 */
function setAddress(query: string) {
  History.prototype.replaceState.call(
    window.history,
    null,
    "",
    query ? `/vault?${query}` : "/vault"
  );
}

/** The address bar changing, as the router would report it. */
function urlBecomes(query: string) {
  nav.params = new URLSearchParams(query);
  setAddress(query);
}

vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
}));

// The vault writes the URL with the History API, not the router: a router
// navigation re-renders the dynamic page on the server for nothing.
let replaceState: ReturnType<typeof vi.spyOn>;
let pushState: ReturnType<typeof vi.spyOn>;
let back: ReturnType<typeof vi.spyOn>;

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({
  fetchJson,
  isAbortError: () => false,
  errorMessage: (e: unknown) => String(e),
}));

import { useVaultNavigation, type VaultNavigationOptions } from "./use-vault-navigation";

const ROOT = "root";

function mount(query = "", options?: VaultNavigationOptions) {
  nav.params = new URLSearchParams(query);
  // The address bar the page opened on, as the browser would have it.
  setAddress(query);
  return renderHook(() => useVaultNavigation(ROOT, options));
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchJson.mockResolvedValue({ ancestors: [] });
  vi.restoreAllMocks();
  // jsdom keeps one history for the whole file: start each test on a clean entry.
  setAddress("");
  replaceState = vi.spyOn(window.history, "replaceState");
  pushState = vi.spyOn(window.history, "pushState");
  // jsdom traverses asynchronously and outside the router; what matters is the call.
  back = vi.spyOn(window.history, "back").mockImplementation(() => {});
});

/**
 * The detail panel's unsaved property edits. Every way out of the open file —
 * closing it, a breadcrumb, a flat view — asks the registered guard first.
 */
describe("useVaultNavigation — leaving a file with unsaved edits", () => {
  it("stays on the file when the guard says no", () => {
    const { result } = mount("fileId=f1");
    act(() => result.current.setLeaveGuard(() => false));

    act(() => result.current.selectFile(null));
    act(() => result.current.navigateToFolder({ id: "d1", name: "Docs" }));
    act(() => result.current.enterFlatView("checkouts"));
    act(() => result.current.navigateToBreadcrumb(0));

    expect(result.current.selectedFile).toBe("f1");
    expect(result.current.viewMode).toBe("folder");
    expect(result.current.currentFolderId).toBe(ROOT);
    expect(replaceState).not.toHaveBeenCalled();
    expect(pushState).not.toHaveBeenCalled();
  });

  it("leaves when the guard agrees", () => {
    const { result } = mount("fileId=f1");
    const guard = vi.fn(() => true);
    act(() => result.current.setLeaveGuard(guard));
    act(() => result.current.selectFile(null));
    expect(guard).toHaveBeenCalledTimes(1);
    expect(result.current.selectedFile).toBeNull();
  });

  it("does not ask when there is no guard", () => {
    const { result } = mount("fileId=f1");
    act(() => result.current.selectFile(null));
    expect(result.current.selectedFile).toBeNull();
  });

  it("does not ask when the file was deleted", () => {
    const { result } = mount("fileId=f1");
    const guard = vi.fn(() => false);
    act(() => result.current.setLeaveGuard(guard));
    act(() => result.current.selectFile(null, { force: true }));
    expect(guard).not.toHaveBeenCalled();
    expect(result.current.selectedFile).toBeNull();
  });

  it("does not ask when re-selecting the file already open", () => {
    const { result } = mount("fileId=f1");
    const guard = vi.fn(() => false);
    act(() => result.current.setLeaveGuard(guard));
    act(() => result.current.selectFile("f1"));
    expect(guard).not.toHaveBeenCalled();
  });
});

/**
 * Notification links were built as `/vault?file=<id>`, and the vault read only
 * `fileId`, so every "file released" and "checked in" notification opened the
 * vault root. Those links are already stored in notification rows.
 */
describe("useVaultNavigation — the `file` spelling of `fileId`", () => {
  it("opens the file a `?file=` link names", () => {
    expect(mount("file=f1").result.current.selectedFile).toBe("f1");
  });

  it("prefers fileId when a link somehow carries both", () => {
    expect(mount("fileId=f2&file=f1").result.current.selectedFile).toBe("f2");
  });
});

/**
 * State was initialised from the URL once. A navigation that changed only the
 * query string — Cmd-K to a file or folder while already in the vault, a
 * notification, the back button — changed the address bar and nothing else.
 */
describe("useVaultNavigation — following the URL", () => {
  it("opens a file picked from search while in another folder", async () => {
    const { result, rerender } = mount("folderId=A");
    fetchJson.mockResolvedValue({
      ancestors: [
        { id: ROOT, name: "Vault" },
        { id: "B", name: "Brackets" },
      ],
    });

    urlBecomes("folderId=B&fileId=f9");
    rerender();

    await waitFor(() => expect(result.current.selectedFile).toBe("f9"));
    expect(result.current.currentFolderId).toBe("B");
    await waitFor(() => expect(result.current.breadcrumbs.map((b) => b.id)).toEqual([ROOT, "B"]));
    expect(fetchJson).toHaveBeenCalledWith("/api/folders/B", expect.anything());
  });

  it("opens a file from a `?file=` link followed while in the vault", async () => {
    const { result, rerender } = mount();
    urlBecomes("file=f3");
    rerender();
    await waitFor(() => expect(result.current.selectedFile).toBe("f3"));
  });

  it("goes back to the root when the query string is cleared", async () => {
    const { result, rerender } = mount("folderId=A&fileId=f1");
    urlBecomes("");
    rerender();
    await waitFor(() => expect(result.current.currentFolderId).toBe(ROOT));
    expect(result.current.selectedFile).toBeNull();
    expect(result.current.breadcrumbs).toEqual([{ id: ROOT, name: "Vault" }]);
  });

  it("enters a flat view from the URL and keeps the folder to return to", async () => {
    const { result, rerender } = mount("folderId=A");
    urlBecomes("view=checkouts");
    rerender();
    await waitFor(() => expect(result.current.viewMode).toBe("checkouts"));
    expect(result.current.currentFolderId).toBe("A");
  });

  it("does not fight its own navigation, even when an earlier write arrives late", async () => {
    const { result, rerender } = mount();

    act(() => result.current.navigateToFolder({ id: "A", name: "A" }));
    act(() => result.current.navigateToFolder({ id: "B", name: "B" }));
    expect(pushState).toHaveBeenLastCalledWith({ vaultPrev: "folder|A|" }, "", "/vault?folderId=B");

    // The router reports the first write after the second was made.
    urlBecomes("folderId=A");
    rerender();
    await act(async () => {});
    expect(result.current.currentFolderId).toBe("B");

    urlBecomes("folderId=B");
    rerender();
    await act(async () => {});
    expect(result.current.currentFolderId).toBe("B");
    expect(result.current.breadcrumbs.map((b) => b.id)).toEqual([ROOT, "A", "B"]);
    // Its own navigation needs no breadcrumb lookup.
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it("asks before a URL navigation leaves unsaved edits, and puts the URL back if told to stay", async () => {
    const { result, rerender } = mount("fileId=f1");
    const guard = vi.fn(() => false);
    act(() => result.current.setLeaveGuard(guard));

    urlBecomes("fileId=f2");
    rerender();
    await act(async () => {});

    expect(guard).toHaveBeenCalledTimes(1);
    expect(result.current.selectedFile).toBe("f1");
    expect(pushState).toHaveBeenLastCalledWith(expect.anything(), "", "/vault?fileId=f1");

    // The restored URL coming back is recognised, not treated as a new navigation.
    urlBecomes("fileId=f1");
    rerender();
    await act(async () => {});
    expect(guard).toHaveBeenCalledTimes(1);
    expect(result.current.selectedFile).toBe("f1");
  });

  it("follows the URL when the guard agrees to leave", async () => {
    const { result, rerender } = mount("fileId=f1");
    act(() => result.current.setLeaveGuard(() => true));
    urlBecomes("fileId=f2");
    rerender();
    await waitFor(() => expect(result.current.selectedFile).toBe("f2"));
  });
});

/**
 * The page resolves a deep link's trail on the server, so the heading renders
 * with the page rather than as "Vault" and then the real path a round trip
 * later. The trail is only trusted when it is for the folder the URL names.
 */
describe("useVaultNavigation — the trail the page resolved", () => {
  const trailToB = [
    { id: ROOT, name: "Vault" },
    { id: "A", name: "Assemblies" },
    { id: "B", name: "Brackets" },
  ];

  it("starts from it and does not fetch it again", () => {
    const { result } = mount("folderId=B", { initialBreadcrumbs: trailToB });
    expect(result.current.breadcrumbs).toEqual(trailToB);

    act(() => {
      result.current.hydrateBreadcrumbsFromDeepLink();
    });
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it("ignores a trail for a different folder and fetches the right one", () => {
    const { result } = mount("folderId=C", { initialBreadcrumbs: trailToB });
    expect(result.current.breadcrumbs).toEqual([{ id: ROOT, name: "Vault" }]);

    act(() => {
      result.current.hydrateBreadcrumbsFromDeepLink();
    });
    expect(fetchJson).toHaveBeenCalledWith("/api/folders/C", expect.anything());
  });

  it("ignores a trail behind a flat view", () => {
    const { result } = mount("view=checkouts", { initialBreadcrumbs: trailToB });
    expect(result.current.breadcrumbs).toEqual([{ id: ROOT, name: "Vault" }]);
  });

  it("navigates up it like any other trail", () => {
    const { result } = mount("folderId=B", { initialBreadcrumbs: trailToB });
    act(() => result.current.navigateToBreadcrumb(1));
    expect(result.current.currentFolderId).toBe("A");
    expect(result.current.breadcrumbs.map((b) => b.id)).toEqual([ROOT, "A"]);
    expect(replaceState).toHaveBeenLastCalledWith(null, "", "/vault?folderId=A");
  });
});

/**
 * Every write used to replace the entry, so the back gesture on a phone (or the
 * back button anywhere) from three folders down or from an open file left the
 * vault entirely. Going deeper now adds an entry and coming out pops it.
 */
describe("useVaultNavigation — the back gesture walks the vault", () => {
  it("adds an entry for each folder opened and for the file opened", () => {
    const { result } = mount();
    act(() => result.current.navigateToFolder({ id: "A", name: "A" }));
    act(() => result.current.selectFile("f1"));

    expect(pushState).toHaveBeenNthCalledWith(
      1,
      { vaultPrev: "folder|root|" },
      "",
      "/vault?folderId=A"
    );
    expect(pushState).toHaveBeenNthCalledWith(
      2,
      { vaultPrev: "folder|A|" },
      "",
      "/vault?folderId=A&fileId=f1"
    );
  });

  it("closing a file it opened steps back instead of adding another entry", () => {
    const { result } = mount("folderId=A");
    act(() => result.current.selectFile("f1"));
    pushState.mockClear();

    act(() => result.current.selectFile(null));

    expect(back).toHaveBeenCalledTimes(1);
    expect(pushState).not.toHaveBeenCalled();
    expect(result.current.selectedFile).toBeNull();
  });

  it("the phone's back button to the folder just left steps back", () => {
    const { result } = mount("folderId=A", {
      initialBreadcrumbs: [
        { id: ROOT, name: "Vault" },
        { id: "A", name: "A" },
      ],
    });
    act(() => result.current.navigateToFolder({ id: "B", name: "B" }));
    act(() => result.current.navigateToBreadcrumb(1));

    expect(back).toHaveBeenCalledTimes(1);
    expect(result.current.currentFolderId).toBe("A");
  });

  it("going up past where the vault was entered replaces rather than stepping out", () => {
    const { result } = mount("folderId=B", {
      initialBreadcrumbs: [
        { id: ROOT, name: "Vault" },
        { id: "A", name: "A" },
        { id: "B", name: "B" },
      ],
    });
    act(() => result.current.navigateToBreadcrumb(0));

    expect(back).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenLastCalledWith(null, "", "/vault");
  });

  it("closing a deep-linked file replaces rather than stepping out of the vault", () => {
    const { result } = mount("folderId=A&fileId=f1");
    act(() => result.current.selectFile(null));

    expect(back).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenLastCalledWith(null, "", "/vault?folderId=A");
  });

  it("switching from one open file to another stays level and keeps the way back", () => {
    const { result } = mount("folderId=A");
    act(() => result.current.selectFile("f1"));
    pushState.mockClear();

    act(() => result.current.selectFile("f2"));

    expect(pushState).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenLastCalledWith(
      { vaultPrev: "folder|A|" },
      "",
      "/vault?folderId=A&fileId=f2"
    );
  });

  it("a flat view is a step in, and leaving it a step out", () => {
    const { result } = mount("folderId=A");
    act(() => result.current.enterFlatView("checkouts"));
    expect(pushState).toHaveBeenLastCalledWith(
      { vaultPrev: "folder|A|" },
      "",
      "/vault?view=checkouts"
    );

    act(() => result.current.exitFlatView());
    expect(back).toHaveBeenCalledTimes(1);
  });
});
