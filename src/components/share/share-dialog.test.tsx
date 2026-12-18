import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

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
// What the dialog reads on its own: the pre-send check, by address.
const fetched = vi.hoisted(() => ({
  check: null as { findings: unknown[] } | null,
  recheck: vi.fn(),
}));
vi.mock("@/hooks/use-fetch", () => ({
  useFetch: (url: string | null) =>
    url?.startsWith("/api/share-tokens/check")
      ? { data: fetched.check, loading: false, refetch: fetched.recheck }
      : { data: null },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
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
  fetched.check = null;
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

  it("names the supplier a link was sent to", async () => {
    api.fetchJson.mockResolvedValue([link({ id: "live", vendorName: "Acme Machining" })]);
    open();
    expect(await screen.findByText("Sent to Acme Machining")).toBeInTheDocument();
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

/**
 * Before the link is made: the sender is told what is wrong with what they
 * are about to send, and has to say they saw it. After it is sent is too late.
 */
describe("ShareDialog warnings", () => {
  const approved = {
    key: "change:e-1:APPROVED",
    code: "change-approved",
    level: "confirm",
    message: "ECO-0001 is approved and waiting to be released.",
  };
  const draft = {
    key: "change:e-2:DRAFT",
    code: "change-drafted",
    level: "note",
    message: "ECO-0002 is a draft change order that lists this part.",
  };
  const created = () =>
    api.fetchJson.mock.calls.find(([url, init]) => url === "/api/share-tokens" && init)?.[1].body;

  it("holds Create link until a warning is ticked, then sends which warning it was", async () => {
    fetched.check = { findings: [approved, draft] };
    open("part");
    const create = await screen.findByRole("button", { name: "Create link" });
    expect(screen.getByText(approved.message)).toBeInTheDocument();
    expect(screen.getByText(draft.message)).toBeInTheDocument();
    expect(create).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox", { name: /I have read this warning/ }));
    expect(create).toBeEnabled();

    api.fetchJson.mockResolvedValue(link({ id: "new" }));
    await userEvent.click(create);
    expect(created()).toMatchObject({ acknowledged: ["change:e-1:APPROVED"] });
  });

  it("asks for no tick when there is only something to note", async () => {
    fetched.check = { findings: [draft] };
    open("part");
    expect(await screen.findByRole("button", { name: "Create link" })).toBeEnabled();
    expect(screen.getByText(draft.message)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /I have read/ })).not.toBeInTheDocument();
  });

  /** A tick covers the warnings it was given for, and no others. */
  it("drops the tick when the warnings change", async () => {
    fetched.check = { findings: [approved] };
    const view = open("part");
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /I have read this warning/ })
    );
    expect(screen.getByRole("button", { name: "Create link" })).toBeEnabled();

    fetched.check = {
      findings: [approved, { ...approved, key: "stale-copy:f-1", message: "Bracket.pdf is old." }],
    };
    view.rerender(
      <ShareDialog
        open
        onOpenChange={vi.fn()}
        resourceType="part"
        resourceId="r-1"
        resourceName="Gearbox"
      />
    );
    expect(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /I have read these warnings/ })).not.toBeChecked();
  });

  /** The server found a warning the dialog had not shown: read the list again. */
  it("reads the warnings again when the server refuses the link over one", async () => {
    open("part");
    const create = await screen.findByRole("button", { name: "Create link" });
    api.fetchJson.mockRejectedValue(Object.assign(new Error("warnings"), { status: 409 }));
    await userEvent.click(create);
    expect(fetched.recheck).toHaveBeenCalled();
  });

  it("has nothing to check on a release", async () => {
    fetched.check = { findings: [approved] };
    open("release");
    expect(await screen.findByRole("button", { name: "Create link" })).toBeEnabled();
    expect(screen.queryByTestId("share-findings")).not.toBeInTheDocument();
  });
});
