import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The list a person reads on a file, part, ECO or BOM. The sentences are made
 * on the server (record-history-text.test.ts); this is how they are shown, and
 * how an older page is fetched.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
  ApiError: class ApiError extends Error {},
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/components/ui/formatted-date", () => ({
  FormattedDate: ({ date }: { date: string }) => <time>{date}</time>,
}));

import { RecordHistory } from "./record-history";

const event = (id: string, text: string, over: Record<string, unknown> = {}) => ({
  id,
  at: "2026-12-16T16:26:36",
  action: "file.transition.approved",
  actor: "Ben Okafor",
  text,
  detail: null,
  link: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("RecordHistory", () => {
  it("shows each event with who did it, its comment, and a link to what was involved", async () => {
    api.fetchJson.mockResolvedValue({
      events: [
        event("e2", "Released as Rev B by ECO-0011.", {
          link: { href: "/ecos/eco-1", label: "ECO-0011" },
        }),
        event("e1", "Checked in version 2.", { actor: null, detail: "Hole 6.0 -> 6.5 mm" }),
      ],
      nextBefore: null,
    });
    render(<RecordHistory url="/api/files/f1/history" />);

    // The ECO the sentence names is the link, where it stands: not repeated after it.
    const link = await screen.findByRole("link", { name: /ECO-0011/ });
    expect(link).toHaveAttribute("href", "/ecos/eco-1");
    expect(link.closest("p")).toHaveTextContent("Released as Rev B by ECO-0011.");
    expect(screen.getAllByText(/ECO-0011/)).toHaveLength(1);
    expect(screen.getByText(/Hole 6\.0 -> 6\.5 mm/)).toBeInTheDocument();
    expect(screen.getByText(/Ben Okafor/)).toBeInTheDocument();
    // A row with no person behind it (a system write) still says who.
    expect(screen.getByText(/System/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show earlier" })).not.toBeInTheDocument();
  });

  it("fetches the older page from the cursor and appends it", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockImplementation(async (url: string) =>
      url.includes("before=")
        ? { events: [event("e1", "Uploaded as version 1.")], nextBefore: null }
        : { events: [event("e2", "Checked in version 2.")], nextBefore: "2026-12-16T16:24:32|e2" }
    );
    render(<RecordHistory url="/api/files/f1/history" />);

    await user.click(await screen.findByRole("button", { name: "Show earlier" }));

    expect(await screen.findByText("Uploaded as version 1.")).toBeInTheDocument();
    expect(screen.getByText("Checked in version 2.")).toBeInTheDocument();
    expect(api.fetchJson).toHaveBeenLastCalledWith(
      "/api/files/f1/history?before=2026-12-16T16%3A24%3A32%7Ce2"
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Show earlier" })).not.toBeInTheDocument()
    );
  });

  it("puts a link the sentence does not name after it", async () => {
    api.fetchJson.mockResolvedValue({
      events: [
        event("e1", "Implemented. Released 1 part and 1 file.", {
          link: { href: "/releases/rel-1", label: "Release" },
        }),
      ],
      nextBefore: null,
    });
    render(<RecordHistory url="/api/ecos/e1/history" />);

    const link = await screen.findByRole("link", { name: /Release/ });
    expect(link).toHaveAttribute("href", "/releases/rel-1");
    expect(link.closest("p")).toHaveTextContent("Implemented. Released 1 part and 1 file. Release");
  });

  it("says so when nothing has been recorded", async () => {
    api.fetchJson.mockResolvedValue({ events: [], nextBefore: null });
    render(<RecordHistory url="/api/boms/b1/history" />);
    expect(await screen.findByText("Nothing has been recorded yet.")).toBeInTheDocument();
  });

  it("shows the server's message when the history cannot be read", async () => {
    api.fetchJson.mockRejectedValue(new Error("File not found"));
    render(<RecordHistory url="/api/files/gone/history" />);
    expect(await screen.findByText("File not found")).toBeInTheDocument();
  });
});
