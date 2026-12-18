import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * View on a file listed away from the vault: an ECO's affected items and a
 * release's files. It asks for the version it was given, and says why when
 * there is nothing to show instead of opening an empty window.
 */

const { fetchJson, toast } = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  toast: { info: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/api-client", () => ({
  fetchJson: (...args: unknown[]) => fetchJson(...args),
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("./document-window", () => ({
  DocumentWindow: ({ fileName, url }: { fileName: string; url: string }) => (
    <div role="dialog" aria-label={fileName} data-url={url} />
  ),
}));

import { FileViewButton, mayPreview } from "./file-view-button";

beforeEach(() => {
  fetchJson.mockReset();
  toast.info.mockReset();
  toast.error.mockReset();
});

describe("FileViewButton", () => {
  it("offers View only for files the viewer can show", () => {
    expect(mayPreview("BRK-100.pdf")).toBe(true);
    expect(mayPreview("BRK-100.SLDDRW")).toBe(true);
    expect(mayPreview("BRK-100.step")).toBe(true);
    expect(mayPreview("notes.docx")).toBe(false);

    const { container } = render(<FileViewButton fileId="f1" fileName="notes.docx" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens the version it was given", async () => {
    fetchJson.mockResolvedValue({
      canPreview: true,
      previewType: "pdf",
      fileType: "pdf",
      url: "https://storage/signed",
    });
    render(<FileViewButton fileId="f1" fileName="BRK-100.pdf" version={3} />);

    fireEvent.click(screen.getByRole("button", { name: "View BRK-100.pdf" }));

    expect(await screen.findByRole("dialog", { name: "BRK-100.pdf" })).toHaveAttribute(
      "data-url",
      "https://storage/signed"
    );
    expect(fetchJson).toHaveBeenCalledWith("/api/files/f1/preview?version=3");
  });

  it("says why an older SOLIDWORKS version has no preview", async () => {
    fetchJson.mockResolvedValue({
      canPreview: false,
      fileType: "sldprt",
      reason: "thumbnail-is-current-version",
    });
    render(<FileViewButton fileId="f1" fileName="BRK-100.SLDPRT" version={1} />);

    fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDPRT" }));

    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "No preview for this version: the picture saved in the file shows the current one."
      )
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the server's message when the request fails", async () => {
    fetchJson.mockRejectedValue(new Error("You cannot open this folder."));
    render(<FileViewButton fileId="f1" fileName="BRK-100.pdf" />);

    fireEvent.click(screen.getByRole("button", { name: "View BRK-100.pdf" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("You cannot open this folder."));
    expect(fetchJson).toHaveBeenCalledWith("/api/files/f1/preview");
  });
});
