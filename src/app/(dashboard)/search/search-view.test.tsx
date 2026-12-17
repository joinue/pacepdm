import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The search page keeps `?q=` in the address bar so a search can be shared and
 * reloaded. It used to do that with `router.replace`, and it also re-runs the
 * search whenever `?q=` changes, so that a search from the header lands here.
 * Put together, the page's own URL write looked like an arrival from outside:
 * every search ran twice, and the second run knew nothing about the filters.
 */

/**
 * The address bar, as Next reports it: `useSearchParams` follows both a router
 * navigation and `history.replaceState`.
 */
const nav = vi.hoisted(() => {
  let params = new URLSearchParams();
  const listeners = new Set<() => void>();
  const becomes = (href: string) => {
    params = new URLSearchParams(href.split("?")[1] ?? "");
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => params,
    becomes,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    replace: vi.fn((href: string) => becomes(href)),
    push: vi.fn(),
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useSearchParams: () => useSyncExternalStore(nav.subscribe, nav.get),
    useRouter: () => ({ replace: nav.replace, push: nav.push }),
  };
});

const fetchJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({
  fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
  ApiError: class ApiError extends Error {},
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import { SearchView } from "./search-view";
import { initialSearchRequests } from "./initial-requests";

const savedSearch = {
  id: "saved-1",
  name: "Released brackets",
  filters: { q: "bracket", category: "PART", state: "Released" },
  isShared: false,
  userId: "user-1",
};

/** Every `/api/search` request made so far, as its query string. */
function searches(): URLSearchParams[] {
  return fetchJson.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith("/api/search?"))
    .map((url) => new URLSearchParams(url.split("?")[1]));
}

/** Let the URL change re-render the page and any effect it triggers run. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  nav.becomes("/search");
  fetchJson.mockImplementation((url: string) =>
    Promise.resolve(url === "/api/saved-searches" ? [savedSearch] : {})
  );
  replaceState = vi
    .spyOn(window.history, "replaceState")
    .mockImplementation((_state, _unused, href) => nav.becomes(String(href)));
});

afterEach(() => replaceState.mockRestore());

describe("search page — the address bar", () => {
  it("searches once when the page opens on a link with a query", async () => {
    nav.becomes("/search?q=bracket&type=parts");
    render(<SearchView />);

    await waitFor(() => expect(searches()).toHaveLength(1));
    expect(searches()[0].get("q")).toBe("bracket");
    expect(searches()[0].get("type")).toBe("parts");
  });

  /**
   * The server page preloads exactly these. If the view asked for anything
   * spelled differently, the browser would fetch it twice and nothing would
   * fail.
   */
  it("fetches on mount exactly what the page preloads", async () => {
    nav.becomes("/search?q=m6 bolt&type=parts");
    render(<SearchView />);
    await waitFor(() => expect(searches()).toHaveLength(1));

    const fetched = fetchJson.mock.calls.map(([url]) => String(url)).sort();
    expect(fetched).toEqual(initialSearchRequests("m6 bolt", "parts").sort());
  });

  it("searches once per pause in typing, not twice", async () => {
    render(<SearchView />);
    await userEvent.type(screen.getByPlaceholderText(/search by name/i), "bracket");

    await waitFor(() => expect(searches()).toHaveLength(1), { timeout: 2000 });
    await settle();

    expect(searches()).toHaveLength(1);
    expect(searches()[0].get("q")).toBe("bracket");
  });

  it("writes the query to the address bar without a router navigation", async () => {
    render(<SearchView />);
    await userEvent.type(screen.getByPlaceholderText(/search by name/i), "bracket");

    await waitFor(() => expect(nav.get().get("q")).toBe("bracket"), { timeout: 2000 });
    // A router navigation to the same dynamic page re-renders it on the server
    // for props that did not change. On this page that was every keystroke.
    expect(nav.replace).not.toHaveBeenCalled();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/search?q=bracket");
  });

  /**
   * The second, URL-triggered run carried only the query. It started later,
   * so it usually landed last, and the results on screen ignored the saved
   * search's category and state while the filter controls showed them set.
   */
  it("keeps a saved search's filters instead of re-running it without them", async () => {
    render(<SearchView />);
    await userEvent.click(await screen.findByRole("button", { name: "Released brackets" }));
    await settle();

    expect(searches()).toHaveLength(1);
    expect(Object.fromEntries(searches()[0])).toEqual({
      q: "bracket",
      category: "PART",
      state: "Released",
    });
  });

  it("still searches when a new query arrives from outside, such as the header search", async () => {
    render(<SearchView />);
    await userEvent.type(screen.getByPlaceholderText(/search by name/i), "bracket");
    await waitFor(() => expect(searches()).toHaveLength(1), { timeout: 2000 });

    await act(async () => nav.becomes("/search?q=housing"));
    await waitFor(() => expect(searches()).toHaveLength(2));

    expect(searches()[1].get("q")).toBe("housing");
    expect(screen.getByPlaceholderText(/search by name/i)).toHaveValue("housing");
  });

  /** After an arrival from outside, an old own-write must not mask a new one. */
  it("searches again when the header search repeats a query this page once typed", async () => {
    render(<SearchView />);
    await userEvent.type(screen.getByPlaceholderText(/search by name/i), "bracket");
    await waitFor(() => expect(searches()).toHaveLength(1), { timeout: 2000 });

    await act(async () => nav.becomes("/search?q=housing"));
    await waitFor(() => expect(searches()).toHaveLength(2));
    await act(async () => nav.becomes("/search?q=bracket"));
    await waitFor(() => expect(searches()).toHaveLength(3));

    expect(searches()[2].get("q")).toBe("bracket");
  });
});

describe("search page — the All tab", () => {
  it("puts the kind with the best match first, as the palette does, and names the field an issue matched on", async () => {
    fetchJson.mockImplementation((url: string) => {
      if (url === "/api/saved-searches") return Promise.resolve([]);
      if (url.startsWith("/api/search?"))
        return Promise.resolve({
          parts: [
            {
              id: "p-1",
              partNumber: "PN-7",
              name: "Fan",
              description: "Fits SN-0042",
              category: "MANUFACTURED",
              revision: "A",
              lifecycleState: "WIP",
              unitCost: null,
              updatedAt: "2026-12-01T00:00:00Z",
              searchScore: 15,
            },
          ],
          issues: [
            {
              id: "i-1",
              number: 9,
              title: "Fan rattles",
              customer: null,
              status: "OPEN",
              display: "OPEN",
              createdAt: "2026-12-01T00:00:00Z",
              matchedField: { label: "Serial number", value: "SN-0042" },
              searchScore: 97,
            },
          ],
        });
      return Promise.resolve({});
    });
    nav.becomes("/search?q=SN-0042");
    render(<SearchView />);

    const issues = await screen.findByText("Issues", { selector: "span" });
    const parts = screen.getByText("Parts", { selector: "span" });
    // Issues' heading comes before Parts' in the document.
    expect(issues.compareDocumentPosition(parts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/Serial number:/)).toBeInTheDocument();
  });
});
