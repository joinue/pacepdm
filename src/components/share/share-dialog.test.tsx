import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * What the person about to send a link can tell from the dialog: which links
 * still work, who made each one, and what a BOM link will show.
 *
 * An expired link sat under "Active share links", a row named nobody, and a
 * BOM link came with no explanation at all.
 */

const api = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (e: unknown) => String(e),
}));
vi.mock("@/hooks/use-fetch", () => ({ useFetch: () => ({ data: null }) }));
vi.mock("@/components/ui/formatted-date", () => ({
  FormattedDate: ({ date }: { date: string }) => <time>{date.slice(0, 10)}</time>,
}));
vi.mock("./share-activity-panel", () => ({ ShareActivityPanel: () => null }));

import { ShareDialog } from "./share-dialog";

const link = (over: Record<string, unknown>) => ({
  token: "t",
  url: `https://app.test/share/${over.id}`,
  createdAt: "2026-12-01T00:00:00.000Z",
  createdByName: "Ada Lovelace",
  expiresAt: null,
  revokedAt: null,
  allowDownload: true,
  hasPassword: false,
  label: null,
  accessCount: 0,
  lastAccessedAt: null,
  includeWip: false,
  ...over,
});

const open = (resourceType: "file" | "bom" | "release" | "part" = "file") =>
  render(
    <ShareDialog
      open
      onOpenChange={vi.fn()}
      resourceType={resourceType}
      resourceId="r-1"
      resourceName="Gearbox"
    />
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchJson.mockResolvedValue([]);
});

describe("ShareDialog", () => {
  it("lists an expired link apart from the ones that still work", async () => {
    api.fetchJson.mockResolvedValue([
      link({ id: "live" }),
      link({ id: "old", expiresAt: "2020-01-01T00:00:00.000Z" }),
    ]);
    open();

    const expired = (await screen.findByText("Expired, no longer open to anyone")).parentElement!;
    expect(within(expired).getByText("https://app.test/share/old")).toBeInTheDocument();
    expect(within(expired).queryByText("https://app.test/share/live")).not.toBeInTheDocument();
    // Nothing to copy or open once it is dead; it can still be removed.
    expect(within(expired).queryByTitle("Copy link")).not.toBeInTheDocument();
    expect(within(expired).getByTitle("Remove from this list")).toBeInTheDocument();
  });

  it("says who made a link, and when", async () => {
    api.fetchJson.mockResolvedValue([link({ id: "live" })]);
    open();
    const created = await screen.findByTestId("share-link-created");
    expect(created).toHaveTextContent("Created 2026-12-01 by Ada Lovelace");
  });

  it("explains what a BOM link shows, and offers the work-in-progress opt-in", async () => {
    open("bom");
    expect(await screen.findByText(/revision of this BOM/)).toBeInTheDocument();
    expect(screen.getByText(/Cost is never shown/)).toBeInTheDocument();
    expect(screen.getByText("Include work in progress")).toBeInTheDocument();
  });

  it("offers no work-in-progress opt-in on a release, which has none", async () => {
    open("release");
    await screen.findByText("No active share links yet.");
    expect(screen.queryByText("Include work in progress")).not.toBeInTheDocument();
  });
});
