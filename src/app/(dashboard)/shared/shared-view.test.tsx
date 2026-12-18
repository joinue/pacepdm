import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The Shared page. What matters: a link names what it points at and who made
 * it, revoking asks first, then takes it off the list at once and puts it back
 * if the server refuses, the view asks for exactly the URL the page preloads,
 * and the links that need a look can be told apart and listed on their own.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  ApiError: class extends Error {},
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/formatted-date", () => ({
  FormattedDate: ({ date }: { date: string }) => <time>{date.slice(0, 10)}</time>,
}));

import { SharedView } from "./shared-view";
import { initialSharedRequests, type SharedLocation } from "./initial-requests";
import { toast } from "sonner";

const link = (over: Record<string, unknown>) => ({
  url: `https://app.test/share/${over.id}`,
  resourceType: "file",
  resourceName: "bracket.pdf",
  resourceHref: "/vault?fileId=file-1",
  label: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  createdByName: "Grace Hopper",
  expiresAt: null,
  revokedAt: null,
  status: "active",
  accessCount: 0,
  lastAccessedAt: null,
  allowDownload: true,
  hasPassword: false,
  includeWip: false,
  ...over,
});

const rows = () => screen.queryAllByTestId("share-link-row");

const MINE: SharedLocation = { who: "mine", view: "active" };
const ShareLinksView = ({
  initial = MINE,
  canSeeEveryone = false,
}: {
  initial?: SharedLocation;
  canSeeEveryone?: boolean;
}) => <SharedView initial={initial} canSeeEveryone={canSeeEveryone} />;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ShareLinksView", () => {
  it("fetches on mount exactly what the page preloads", async () => {
    api.fetchJson.mockResolvedValue({ links: [], nextBefore: null });
    render(<ShareLinksView />);
    await screen.findByText("No active share links");
    expect(api.fetchJson.mock.calls.map(([url]) => String(url))).toEqual(
      initialSharedRequests(MINE)
    );
  });

  it("names what a link points at, who made it, and whether it was opened", async () => {
    api.fetchJson.mockResolvedValue({
      links: [link({ id: "l-1", accessCount: 2, lastAccessedAt: "2026-12-05T00:00:00.000Z" })],
      nextBefore: null,
    });
    render(<ShareLinksView />);
    const row = (await screen.findAllByTestId("share-link-row"))[0];
    expect(within(row).getByRole("link", { name: "bracket.pdf" })).toHaveAttribute(
      "href",
      "/vault?fileId=file-1"
    );
    expect(within(row).getByText("Grace Hopper")).toBeInTheDocument();
    expect(within(row).getByText(/2 times/)).toBeInTheDocument();
  });

  it("says so when the record a link pointed at is gone", async () => {
    api.fetchJson.mockResolvedValue({
      links: [link({ id: "l-1", resourceName: null, resourceHref: null })],
      nextBefore: null,
    });
    render(<ShareLinksView />);
    expect(await screen.findByText("No longer in the workspace")).toBeInTheDocument();
  });

  it("takes a revoked link off the list at once", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockResolvedValueOnce({
      links: [link({ id: "l-1" }), link({ id: "l-2", resourceName: "frame.pdf" })],
      nextBefore: null,
    });
    let finish: () => void = () => {};
    api.fetchJson.mockImplementationOnce(() => new Promise<void>((r) => (finish = () => r())));
    render(<ShareLinksView />);
    await waitFor(() => expect(rows()).toHaveLength(2));

    await user.click(within(rows()[0]).getByRole("button", { name: "Revoke link" }));
    // It asks first: a revoked link cannot be turned back on.
    expect(rows()).toHaveLength(2);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke link" })
    );
    // Gone before the server has answered.
    expect(rows()).toHaveLength(1);
    expect(api.fetchJson).toHaveBeenLastCalledWith("/api/share-tokens/l-1", { method: "DELETE" });
    finish();
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
  });

  it("puts the link back, in its place, when the server refuses", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockResolvedValueOnce({
      links: [link({ id: "l-1" }), link({ id: "l-2", resourceName: "frame.pdf" })],
      nextBefore: null,
    });
    api.fetchJson.mockRejectedValueOnce(new Error("You do not have permission to do that."));
    render(<ShareLinksView />);
    await waitFor(() => expect(rows()).toHaveLength(2));

    await user.click(within(rows()[0]).getByRole("button", { name: "Revoke link" }));
    // It asks first: a revoked link cannot be turned back on.
    expect(rows()).toHaveLength(2);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Revoke link" })
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("You do not have permission to do that.")
    );
    expect(rows()).toHaveLength(2);
    expect(within(rows()[0]).getByText("bracket.pdf")).toBeInTheDocument();
  });

  it("lists the expired and revoked links on their own, with nothing to copy", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockResolvedValueOnce({ links: [], nextBefore: null });
    api.fetchJson.mockResolvedValueOnce({
      links: [link({ id: "old", status: "expired", expiresAt: "2020-01-01T00:00:00.000Z" })],
      nextBefore: null,
    });
    render(<ShareLinksView />);
    await screen.findByText("No active share links");

    await user.click(screen.getByRole("tab", { name: "Expired or revoked" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(api.fetchJson).toHaveBeenLastCalledWith(
      "/api/share-tokens/mine?state=ended",
      expect.anything()
    );
    expect(within(rows()[0]).queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
  });

  it("says why a link needs a look, and lists those on their own", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockResolvedValue({
      links: [
        link({ id: "l-1", attention: ["revised", "expiring"] }),
        link({ id: "l-2", resourceName: "frame.pdf", attention: [] }),
      ],
      nextBefore: null,
    });
    render(<ShareLinksView />);
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(within(rows()[0]).getByTestId("share-link-attention")).toHaveTextContent(
      "Revised since last opened · Expires soon"
    );
    expect(within(rows()[1]).queryByTestId("share-link-attention")).not.toBeInTheDocument();

    const tab = screen.getByRole("tab", { name: /Needs attention/ });
    expect(tab).toHaveTextContent("1");
    await user.click(tab);
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0]).getByText("bracket.pdf")).toBeInTheDocument();
    // The address says where you are, without asking the server again.
    expect(window.location.search).toBe("?view=attention");
    expect(api.fetchJson).toHaveBeenCalledTimes(1);
  });

  it("offers everyone's links only to someone who may see them", async () => {
    api.fetchJson.mockResolvedValue({ links: [], nextBefore: null });
    const { unmount } = render(<ShareLinksView />);
    await screen.findByText("No active share links");
    expect(screen.queryByRole("tab", { name: "Everyone's" })).not.toBeInTheDocument();
    unmount();

    const user = userEvent.setup();
    render(<ShareLinksView canSeeEveryone />);
    await user.click(await screen.findByRole("tab", { name: "Everyone's" }));
    expect(api.fetchJson).toHaveBeenLastCalledWith("/api/share-tokens/all", expect.anything());
    // The workspace's links come a page at a time: no attention filter there.
    expect(screen.queryByRole("tab", { name: /Needs attention/ })).not.toBeInTheDocument();
  });

  it("names the supplier a link was sent to, and lists only theirs on a click", async () => {
    const user = userEvent.setup();
    const V = "44444444-4444-4444-8444-444444444444";
    api.fetchJson.mockResolvedValue({
      links: [link({ id: "l-1", vendorId: V, vendorName: "Acme Machining" })],
      nextBefore: null,
    });
    render(<ShareLinksView />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    await user.click(within(rows()[0]).getByRole("button", { name: "Acme Machining" }));
    expect(api.fetchJson).toHaveBeenLastCalledWith(
      `/api/share-tokens/mine?vendorId=${V}`,
      expect.anything()
    );
    expect(window.location.search).toBe(`?vendor=${V}`);
    await user.click(await screen.findByRole("button", { name: "Show every supplier" }));
    expect(window.location.search).toBe("");
  });

  it("lists the packages, and opens one to see what is in it", async () => {
    const user = userEvent.setup();
    api.fetchJson.mockImplementation(async (url: string) => {
      if (url === "/api/share-packages") {
        return [
          {
            id: "pk1",
            name: "Bracket RFQ",
            note: null,
            createdAt: "2026-12-01T00:00:00.000Z",
            createdByName: "Grace Hopper",
            itemCount: 2,
            activeLinkCount: 1,
          },
        ];
      }
      if (url === "/api/share-packages/pk1") {
        return {
          id: "pk1",
          name: "Bracket RFQ",
          note: null,
          items: [
            {
              id: "i1",
              itemType: "part",
              itemId: "p1",
              name: "RVW-1001 Bracket",
              revision: "C",
              href: "/parts?partId=p1",
            },
          ],
          hiddenCount: 1,
        };
      }
      return { links: [], nextBefore: null };
    });
    render(<ShareLinksView />);
    await screen.findByText("No active share links");
    await user.click(screen.getByRole("tab", { name: "Packages" }));
    expect(await screen.findByTestId("package-row")).toHaveTextContent("Bracket RFQ");
    expect(window.location.search).toBe("?view=packages");

    await user.click(screen.getByRole("button", { name: "Bracket RFQ" }));
    expect(window.location.search).toBe("?package=pk1");
    expect(await screen.findByTestId("package-item")).toHaveTextContent("RVW-1001 Bracket");
    // A file the reader cannot open is counted, never named.
    expect(screen.getByText(/And 1 file in folders you cannot open/)).toBeInTheDocument();
  });
});
