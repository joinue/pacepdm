import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, act, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The detail panel re-reads the file whenever the row or its versions change
 * — a teammate's check-out, a transition, the CAD viewer saving a thumbnail it
 * just captured. Each re-read used to reset Part Number, Description, Category
 * and every custom property to the server's values, so whatever the user was
 * typing disappeared.
 *
 * Realtime is mocked at the hook: each test holds the subscription's callback
 * and fires it the way a Postgres change would.
 */

const realtime = vi.hoisted(() => ({ handlers: {} as Record<string, () => void> }));
vi.mock("@/hooks/use-realtime-table", () => ({
  useRealtimeTable: ({ table, onChange }: { table: string; onChange: () => void }) => {
    realtime.handlers[table] = onChange;
  },
}));

const server = vi.hoisted(() => ({
  file: null as Record<string, unknown> | null,
  saves: [] as Array<Record<string, unknown>>,
  failSave: null as string | null,
  revisions: [] as Array<Record<string, unknown>>,
  partSearches: [] as string[],
  lifecycle: null as Record<string, unknown> | null,
}));
vi.mock("@/lib/api-client", () => ({
  fetchJson: vi.fn(async (url: string, init?: { method?: string; body?: unknown }) => {
    if (init?.method === "PUT" && url.endsWith("/metadata")) {
      if (server.failSave) {
        throw new Error(server.failSave);
      }
      server.saves.push(init.body as Record<string, unknown>);
      return { ok: true };
    }
    if (url.endsWith("/where-used")) return { boms: [], representsBoms: [], ecos: [] };
    if (url.endsWith("/revisions")) return structuredClone(server.revisions);
    if (url.startsWith("/api/parts?q=")) {
      server.partSearches.push(url);
      return { parts: [{ id: "p77", partNumber: "PN-77", name: "Mounting bracket" }], total: 1 };
    }
    if (url.endsWith("/parts")) return [];
    if (url.endsWith("/transitions")) return structuredClone(server.lifecycle);
    return structuredClone(server.file);
  }),
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/vault/cad-viewer-lazy", () => ({ CadViewer: () => null }));
vi.mock("@/components/share/share-dialog", () => ({ ShareDialog: () => null }));
vi.mock("@/lib/file-download", () => ({ downloadVaultFile: vi.fn() }));

import { FileDetailPanel } from "./file-detail-panel";

const metadataFields = [
  { id: "material", name: "Material", fieldType: "TEXT", options: null, isRequired: false },
];

function fileRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "f1",
    name: "bracket.sldprt",
    partNumber: "PN-1",
    description: "Bracket",
    fileType: "sldprt",
    category: "PART",
    currentVersion: 1,
    revision: "A",
    isFrozen: false,
    lifecycleState: "WIP",
    isCheckedOut: false,
    checkedOutById: null,
    checkedOutBy: null,
    checkedOutAt: null,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    thumbnailKey: "has-one",
    folder: { name: "Parts", path: "/Parts" },
    versions: [],
    metadata: [
      {
        id: "mv1",
        fieldId: "material",
        value: "AL6061",
        field: { name: "Material", fieldType: "TEXT" },
      },
    ],
    ...overrides,
  };
}

const onDirtyChange = vi.fn();
const onRefresh = vi.fn();

async function renderPanel() {
  render(
    <FileDetailPanel
      fileId="f1"
      metadataFields={metadataFields}
      onClose={vi.fn()}
      onRefresh={onRefresh}
      userId="u1"
      onDirtyChange={onDirtyChange}
    />
  );
  await waitFor(() => expect(screen.getByLabelText("Part Number")).toHaveValue("PN-1"));
}

/** The server row changes and Postgres tells the subscription. */
async function remoteChange(overrides: Record<string, unknown>) {
  server.file = fileRow(overrides);
  await act(async () => {
    realtime.handlers.files();
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  server.file = fileRow();
  server.saves.length = 0;
  server.failSave = null;
  server.revisions = [];
  server.lifecycle = null;
  realtime.handlers = {};
  // FilePreview asks for a preview with plain fetch.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ canPreview: false, fileType: "sldprt" }) }))
  );
});

describe("FileDetailPanel — a refresh does not wipe unsaved property edits", () => {
  it("keeps a half-typed description when the file changes elsewhere — the reported bug", async () => {
    const user = userEvent.setup();
    await renderPanel();
    await user.clear(screen.getByLabelText("Description"));
    await user.type(screen.getByLabelText("Description"), "Bracket, half-typ");

    await remoteChange({ partNumber: "PN-2", lifecycleState: "In Review" });

    // The refresh landed: the untouched field shows the server's new value…
    await waitFor(() => expect(screen.getByLabelText("Part Number")).toHaveValue("PN-2"));
    // …and the field being edited still shows what the user typed.
    expect(screen.getByLabelText("Description")).toHaveValue("Bracket, half-typ");
  });

  it("keeps an in-progress custom property the same way", async () => {
    const user = userEvent.setup();
    await renderPanel();
    await user.clear(screen.getByLabelText("Material"));
    await user.type(screen.getByLabelText("Material"), "SS304");

    await remoteChange({ description: "Renamed elsewhere" });

    await waitFor(() =>
      expect(screen.getByLabelText("Description")).toHaveValue("Renamed elsewhere")
    );
    expect(screen.getByLabelText("Material")).toHaveValue("SS304");
  });

  it("keeps the edit through a version change as well", async () => {
    const user = userEvent.setup();
    await renderPanel();
    await user.type(screen.getByLabelText("Part Number"), "-B");
    server.file = fileRow({ currentVersion: 2, description: "New version" });
    await act(async () => {
      realtime.handlers.file_versions();
    });
    await waitFor(() => expect(screen.getByLabelText("Description")).toHaveValue("New version"));
    expect(screen.getByLabelText("Part Number")).toHaveValue("PN-1-B");
  });

  it("says so when someone else changed the field being edited, and can take their value", async () => {
    const user = userEvent.setup();
    await renderPanel();
    await user.clear(screen.getByLabelText("Description"));
    await user.type(screen.getByLabelText("Description"), "Mine");

    await remoteChange({ description: "Theirs" });

    const notice = await screen.findByRole("status");
    expect(notice).toHaveTextContent(/changed this file/i);
    expect(screen.getByLabelText("Description")).toHaveValue("Mine");

    await user.click(within(notice).getByRole("button", { name: /discard mine/i }));
    expect(screen.getByLabelText("Description")).toHaveValue("Theirs");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("FileDetailPanel — unsaved state", () => {
  it("reports unsaved edits to the page, and clears them on save", async () => {
    const user = userEvent.setup();
    await renderPanel();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    await user.type(screen.getByLabelText("Description"), " v2");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByText("You have unsaved changes.")).toBeInTheDocument();

    server.file = fileRow({ description: "Bracket v2" });
    await user.click(screen.getByRole("button", { name: /save properties/i }));

    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
    expect(server.saves).toEqual([
      {
        partNumber: "PN-1",
        description: "Bracket v2",
        category: "PART",
        // Only properties that changed: Material was not touched.
        metadata: [],
      },
    ]);
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).not.toBeInTheDocument();
    expect(onRefresh).toHaveBeenCalled();
  });

  it("sends a cleared property as empty, so the server removes it", async () => {
    const user = userEvent.setup();
    await renderPanel();

    await user.clear(screen.getByLabelText("Material"));
    await user.click(screen.getByRole("button", { name: /save properties/i }));

    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves[0].metadata).toEqual([{ fieldId: "material", value: "" }]);
  });

  it("shows no Save until there is an edit, and Discard puts the saved values back", async () => {
    const user = userEvent.setup();
    await renderPanel();
    expect(screen.queryByRole("button", { name: /save properties/i })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Description"), " v2");
    await user.click(screen.getByRole("button", { name: "Discard" }));

    expect(screen.getByLabelText("Description")).toHaveValue("Bracket");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).not.toBeInTheDocument();
    expect(server.saves).toEqual([]);
  });

  it("stays unsaved when the save fails, and shows the server's reason", async () => {
    const user = userEvent.setup();
    server.failSave = "File is checked out by Dana";
    await renderPanel();
    await user.type(screen.getByLabelText("Description"), " v2");
    await user.click(screen.getByRole("button", { name: /save properties/i }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("checked out by Dana"))
    );
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByLabelText("Description")).toHaveValue("Bracket v2");
  });

  it("asks before the tab is closed with unsaved edits, and not otherwise", async () => {
    const user = userEvent.setup();
    await renderPanel();

    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    await user.type(screen.getByLabelText("Description"), "!");
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});

describe("FileDetailPanel — record links", () => {
  /** It linked to `/ecos?ecoId=`, which the ECO list page ignored. */
  it("links a version's releasing ECO to the ECO itself", async () => {
    const user = userEvent.setup();
    server.revisions = [
      {
        id: "v1",
        version: 1,
        revision: "A",
        fileSize: 10,
        comment: null,
        createdAt: "2026-09-01T00:00:00Z",
        ecoId: "eco-7",
        uploadedBy: { fullName: "Dana" },
        eco: { id: "eco-7", ecoNumber: "ECO-0007", title: "Thicker wall", status: "IMPLEMENTED" },
      },
    ];
    await renderPanel();
    await user.click(screen.getByRole("tab", { name: "Versions" }));
    const link = await screen.findByRole("link", { name: /released by ECO-0007/i });
    expect(link).toHaveAttribute("href", "/ecos/eco-7");
  });

  /** The version row said which ECO released it, and not why. */
  it("says why the ECO made the change, beside the version it released", async () => {
    const user = userEvent.setup();
    server.revisions = [
      {
        id: "v1",
        version: 1,
        revision: "R2",
        fileSize: 10,
        comment: null,
        createdAt: "2026-09-01T00:00:00Z",
        ecoId: "eco-7",
        uploadedBy: { fullName: "Dana" },
        eco: {
          id: "eco-7",
          ecoNumber: "ECO-0007",
          title: "Thicker wall",
          status: "IMPLEMENTED",
          reason: "DEFECT_FIX",
          description: "Wall cracked\nat 2 mm in the drop test.",
        },
      },
    ];
    await renderPanel();
    await user.click(screen.getByRole("tab", { name: "Versions" }));

    expect(await screen.findByTestId("version-reason")).toHaveTextContent(
      "Defect / Failure Fix: Wall cracked at 2 mm in the drop test."
    );
  });
});

describe("FileDetailPanel — linking a part", () => {
  it("lists the parts the search finds", async () => {
    // GET /api/parts answers { parts, total }. This search read a bare array
    // and treated anything else as no results, so when the shape changed
    // every search came back empty, with no error.
    server.partSearches = [];
    await renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Link a part" }));
    fireEvent.change(screen.getByPlaceholderText("Search parts..."), {
      target: { value: "brac" },
    });
    expect(await screen.findByText("PN-77")).toBeInTheDocument();
    expect(server.partSearches).toEqual(["/api/parts?q=brac&limit=8"]);
  });
});

/**
 * Check-in, change state and rename run in dialogs the page owns, outside the
 * panel. The panel used to hear about them only through realtime, and after
 * "Checked in as version 2" it went on showing version 1 until a reload. The
 * page now moves `refreshSignal` after each of them.
 */
describe("FileDetailPanel — a change made outside the panel", () => {
  function panel(refreshSignal: number) {
    return (
      <FileDetailPanel
        fileId="f1"
        metadataFields={metadataFields}
        onClose={vi.fn()}
        onRefresh={onRefresh}
        refreshSignal={refreshSignal}
        userId="u1"
      />
    );
  }

  it("re-reads the file when the page says it changed, with no realtime event", async () => {
    const { rerender } = render(panel(0));
    await waitFor(() => expect(screen.getByText(/Rev A · v1/)).toBeInTheDocument());

    server.file = fileRow({ currentVersion: 2, lifecycleState: "In Review" });
    rerender(panel(1));

    await waitFor(() => expect(screen.getByText(/Rev A · v2/)).toBeInTheDocument());
    expect(screen.getByText("In Review")).toBeInTheDocument();
  });

  it("does not read the file a second time on mount", async () => {
    const { fetchJson } = await import("@/lib/api-client");
    render(panel(0));
    await waitFor(() => expect(screen.getByText(/Rev A · v1/)).toBeInTheDocument());

    const fileReads = vi.mocked(fetchJson).mock.calls.filter(([url]) => url === "/api/files/f1");
    expect(fileReads).toHaveLength(1);
  });
});

/**
 * "Released" used to be only the current state of the newest check-in. Reopen
 * a released drawing and the panel, its preview and its Download all gave the
 * unapproved work, with nothing pointing back at what was released. The panel
 * now says where the file stands against its released version, and serves it.
 *
 * The letters are R2 and Z on purpose: the released version's letter is read
 * from its own row, never derived from the file's current one.
 */
describe("FileDetailPanel — the released version", () => {
  const reopened = {
    currentVersion: 4,
    revision: "Z",
    lifecycleState: "WIP",
    releasedVersion: 3,
    released: { version: 3, revision: "R2", checkedInAt: "2026-11-02T00:00:00Z" },
  };
  const versionRow = (version: number, revision: string) => ({
    id: `v${version}`,
    version,
    revision,
    fileSize: 10,
    comment: null,
    createdAt: "2026-11-02T00:00:00Z",
    ecoId: null,
    uploadedBy: { fullName: "Dana" },
    eco: null,
  });
  const banner = () => screen.getByTestId("release-standing");

  it("says which version is released while newer work is in progress", async () => {
    server.file = fileRow(reopened);
    await renderPanel();

    expect(banner()).toHaveTextContent("Released: Rev R2 (version 3).");
    expect(banner()).toHaveTextContent("You are looking at work in progress (version 4).");
    // The main Download still gives the newest check-in, and says so.
    expect(
      screen.getByRole("button", { name: "Download work in progress (v4)" })
    ).toBeInTheDocument();
  });

  it("downloads the released version from the banner", async () => {
    const { downloadVaultFile } = await import("@/lib/file-download");
    vi.mocked(downloadVaultFile).mockResolvedValue(undefined);
    const user = userEvent.setup();
    server.file = fileRow(reopened);
    await renderPanel();

    await user.click(within(banner()).getByRole("button", { name: "Download released" }));
    expect(downloadVaultFile).toHaveBeenCalledWith("f1", 3);
  });

  it("opens the released version in the preview, labelled, with a way back", async () => {
    const user = userEvent.setup();
    server.file = fileRow({ ...reopened, name: "bracket-drawing.pdf", fileType: "pdf" });
    await renderPanel();
    const previewRequests = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([url]) => String(url))
        .filter((u) => u.includes("/preview"));
    expect(previewRequests()).toEqual(["/api/files/f1/preview"]);

    await user.click(within(banner()).getByRole("button", { name: "Open released" }));

    expect(
      await screen.findByText("Showing the released version: Rev R2 (version 3)")
    ).toBeInTheDocument();
    await waitFor(() => expect(previewRequests()).toContain("/api/files/f1/preview?version=3"));

    await user.click(screen.getByRole("button", { name: "Back to work in progress (v4)" }));
    expect(screen.queryByText(/Showing the released version/)).not.toBeInTheDocument();
  });

  /** Reopened, nothing checked in: the bytes on screen are still the released ones. */
  it("says the released version still stands when nothing has been checked in since the reopen", async () => {
    server.file = fileRow({ ...reopened, currentVersion: 3 });
    await renderPanel();

    expect(banner()).toHaveTextContent("Reopened for the next revision.");
    expect(banner()).toHaveTextContent("Rev R2 (version 3) is still the released version");
    expect(screen.queryByRole("button", { name: "Open released" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
  });

  it("says Released and the revision while the current version is the released one", async () => {
    server.file = fileRow({
      currentVersion: 3,
      revision: "R2",
      lifecycleState: "Released",
      isFrozen: true,
      releasedVersion: 3,
      released: { version: 3, revision: "R2", checkedInAt: null },
    });
    await renderPanel();

    expect(banner()).toHaveTextContent("Released · Rev R2");
    expect(screen.queryByRole("button", { name: "Download released" })).not.toBeInTheDocument();
  });

  it("warns off an obsolete file and offers no released download", async () => {
    server.file = fileRow({
      ...reopened,
      lifecycleState: "Obsolete",
      isFrozen: true,
    });
    await renderPanel();

    expect(banner()).toHaveTextContent("Obsolete. Do not build from this.");
    expect(screen.queryByRole("button", { name: "Download released" })).not.toBeInTheDocument();
  });

  it("says nothing for a file that has never been released", async () => {
    await renderPanel();
    expect(screen.queryByTestId("release-standing")).not.toBeInTheDocument();
  });

  it("marks the released version in the Versions tab, whichever way it was released", async () => {
    const user = userEvent.setup();
    server.file = fileRow(reopened);
    server.revisions = [versionRow(4, "Z"), versionRow(3, "R2"), versionRow(2, "R1")];
    await renderPanel();
    await user.click(screen.getByRole("tab", { name: "Versions" }));

    const released = await screen.findByText("Released", { selector: "[data-slot='badge']" });
    // On version 3's row, not the current one.
    expect(released.closest("div.rounded-lg")).toHaveTextContent("Rev R2 · v3");
    expect(screen.getAllByText("Released", { selector: "[data-slot='badge']" })).toHaveLength(1);
  });
});

/**
 * A file opened by a link (`/vault?fileId=…`, from an approval, a search or a
 * part) is usually not in the folder the vault is listing. The page used to
 * find the file for these three actions in that listing, so the menu items
 * were there and did nothing. The panel hands over the file it loaded.
 */
describe("FileDetailPanel — actions on a file opened from outside its folder", () => {
  const actions = { onChangeState: vi.fn(), onRename: vi.fn(), onDelete: vi.fn() };

  async function openMenu() {
    server.file = fileRow({ lifecycleId: "lc-1" });
    render(
      <FileDetailPanel
        fileId="f1"
        metadataFields={metadataFields}
        onClose={vi.fn()}
        onRefresh={onRefresh}
        userId="u1"
        {...actions}
      />
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Actions for bracket.sldprt" }));
    return user;
  }

  const theFile = {
    id: "f1",
    name: "bracket.sldprt",
    lifecycleId: "lc-1",
    lifecycleState: "WIP",
  };

  it("hands Change State the file and its lifecycle", async () => {
    const user = await openMenu();
    await user.click(await screen.findByRole("menuitem", { name: /Change State/ }));
    expect(actions.onChangeState).toHaveBeenCalledWith(theFile);
  });

  it("hands Rename the file", async () => {
    const user = await openMenu();
    await user.click(await screen.findByRole("menuitem", { name: /Rename/ }));
    expect(actions.onRename).toHaveBeenCalledWith(theFile);
  });

  it("hands Delete the file", async () => {
    const user = await openMenu();
    await user.click(await screen.findByRole("menuitem", { name: /Delete/ }));
    expect(actions.onDelete).toHaveBeenCalledWith(theFile);
  });
});

/**
 * Releasing a file from its own panel: the moves out of its state are buttons
 * under the header, and a file waiting for approval says on whom.
 */
describe("FileDetailPanel — lifecycle moves", () => {
  const submit = {
    id: "t-submit",
    name: "Submit for Review",
    toState: { name: "In Review" },
    towardRelease: true,
    approval: null,
  };
  const onTransition = vi.fn();

  async function renderWithMoves(lifecycle: Record<string, unknown>) {
    server.file = fileRow({ lifecycleId: "lc-1" });
    server.lifecycle = lifecycle;
    render(
      <FileDetailPanel
        fileId="f1"
        metadataFields={metadataFields}
        onClose={vi.fn()}
        onRefresh={onRefresh}
        userId="u1"
        onTransition={onTransition}
      />
    );
    await waitFor(() => expect(screen.getByLabelText("Part Number")).toHaveValue("PN-1"));
  }

  it("makes a move from a button, with no menu opened", async () => {
    await renderWithMoves({ fromState: "WIP", transitions: [submit], pending: null });

    await userEvent.setup().click(screen.getByRole("button", { name: "Submit for Review" }));
    expect(onTransition).toHaveBeenCalledWith(
      { id: "f1", name: "bracket.sldprt", lifecycleId: "lc-1", lifecycleState: "WIP" },
      submit
    );
  });

  it("says who the file is waiting on once approval has been requested", async () => {
    await renderWithMoves({
      fromState: "In Review",
      transitions: [],
      pending: {
        requestId: "req-1",
        title: "Approve & Release: bracket.sldprt",
        requestedBy: "Carol",
        requestedAt: "2026-12-16T10:00:00Z",
        waitingOn: ["Approvers"],
      },
    });

    expect(screen.getByTestId("approval-pending")).toHaveTextContent(
      "Waiting for approval from Approvers. Requested by Carol"
    );
  });

  it("reads again when a request on the file is decided elsewhere", async () => {
    await renderWithMoves({ fromState: "WIP", transitions: [submit], pending: null });
    expect(screen.queryByTestId("approval-pending")).toBeNull();

    server.lifecycle = {
      fromState: "WIP",
      transitions: [],
      pending: {
        requestId: "req-1",
        title: "x",
        requestedBy: "Carol",
        requestedAt: "2026-12-16T10:00:00Z",
        waitingOn: ["Approvers"],
      },
    };
    await act(async () => {
      realtime.handlers.approval_requests();
    });

    expect(await screen.findByTestId("approval-pending")).toBeInTheDocument();
  });
});

/**
 * A revision is a released step and a version is a check-in. They were shown
 * fused, "B.3" under "Revision", and nothing said which was which.
 */
describe("FileDetailPanel — revision and version are two things", () => {
  it("names each on its own, with the one line that tells them apart", async () => {
    server.file = fileRow({ revision: "R2", currentVersion: 3 });
    await renderPanel();

    expect(screen.getByText(/Rev R2 · v3/)).toBeInTheDocument();
    expect(screen.getByText("Revision").nextElementSibling).toHaveTextContent(/^R2$/);
    expect(screen.getByText("Version").nextElementSibling).toHaveTextContent(/^3$/);
    expect(
      screen.getByText(/A version is every check-in\. A revision is a released step/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/R2\.3/)).toBeNull();
  });
});
