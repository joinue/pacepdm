import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PartDocument } from "../parts-types";

/**
 * Clicking a part's drawing is how someone building the part gets it. The
 * dialog was titled "File preview" and its Download gave the newest check-in:
 * for a drawing under revision, the unapproved work. It opens the released
 * version now, says which version is on screen, and keeps the in-work one a
 * click away.
 */

const download = vi.hoisted(() => ({ downloadVaultFile: vi.fn() }));
vi.mock("@/lib/file-download", () => download);
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { FilePreviewDialog } from "./file-preview-dialog";

// Released as version 3 under R2, reopened (the letter moved to Z), version 4
// checked in.
const reopened: PartDocument = {
  id: "f1",
  name: "bracket-drawing.pdf",
  partNumber: "RVW-1001",
  fileType: "pdf",
  revision: "Z",
  lifecycleState: "WIP",
  currentVersion: 4,
  releasedVersion: 3,
  releasedRevision: "R2",
};

const previewRequests = () =>
  vi
    .mocked(fetch)
    .mock.calls.map(([url]) => String(url))
    .filter((u) => u.includes("/preview"));
const showing = () => screen.getByTestId("document-version");

beforeEach(() => {
  vi.clearAllMocks();
  download.downloadVaultFile.mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ canPreview: false, fileType: "pdf" }) }))
  );
});

describe("FilePreviewDialog — a drawing under revision", () => {
  it("opens the released version and says so", async () => {
    render(<FilePreviewDialog file={reopened} onClose={vi.fn()} />);

    expect(showing()).toHaveTextContent("Released · Rev R2 (version 3)");
    await waitFor(() => expect(previewRequests()).toEqual(["/api/files/f1/preview?version=3"]));
  });

  it("downloads the released version", async () => {
    const user = userEvent.setup();
    render(<FilePreviewDialog file={reopened} onClose={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Download released (Rev R2)" }));
    expect(download.downloadVaultFile).toHaveBeenCalledWith("f1", 3);
  });

  it("reaches the in-work version in one click, labelled as work in progress", async () => {
    const user = userEvent.setup();
    render(<FilePreviewDialog file={reopened} onClose={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Work in progress (v4)" }));

    expect(showing()).toHaveTextContent(
      "Work in progress · Rev Z (version 4) · WIP. Not released."
    );
    await waitFor(() => expect(previewRequests()).toContain("/api/files/f1/preview"));

    await user.click(screen.getByRole("button", { name: "Download work in progress (v4)" }));
    expect(download.downloadVaultFile).toHaveBeenLastCalledWith("f1", undefined);
  });

  it("starts on the released version again for the next document opened", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<FilePreviewDialog file={reopened} onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Work in progress (v4)" }));

    rerender(<FilePreviewDialog file={{ ...reopened, id: "f2" }} onClose={vi.fn()} />);
    expect(showing()).toHaveTextContent("Released · Rev R2 (version 3)");
  });
});

describe("FilePreviewDialog — the other standings", () => {
  it("shows a released document as released, with no switch", () => {
    render(
      <FilePreviewDialog
        file={{ ...reopened, revision: "R2", lifecycleState: "Released", currentVersion: 3 }}
        onClose={vi.fn()}
      />
    );
    expect(showing()).toHaveTextContent("Released · Rev R2 (version 3)");
    expect(screen.queryByRole("group", { name: "Version shown" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
  });

  it("says a never-released document is not released", () => {
    render(
      <FilePreviewDialog
        file={{
          ...reopened,
          revision: "A",
          currentVersion: 1,
          releasedVersion: null,
          releasedRevision: null,
        }}
        onClose={vi.fn()}
      />
    );
    expect(showing()).toHaveTextContent(
      "Work in progress · Rev A (version 1) · WIP. Not released."
    );
  });

  it("warns off an obsolete document", () => {
    render(
      <FilePreviewDialog file={{ ...reopened, lifecycleState: "Obsolete" }} onClose={vi.fn()} />
    );
    expect(showing()).toHaveTextContent("Obsolete. Do not build from this.");
    expect(screen.queryByRole("group", { name: "Version shown" })).not.toBeInTheDocument();
  });
});
