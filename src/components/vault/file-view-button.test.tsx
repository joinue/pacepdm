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
  DocumentWindow: ({
    fileName,
    url,
    notice,
    actions,
  }: {
    fileName: string;
    url: string;
    notice?: React.ReactNode;
    actions?: React.ReactNode;
  }) => (
    <div role="dialog" aria-label={fileName} data-url={url}>
      {notice}
      {actions}
    </div>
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

  describe("a SOLIDWORKS drawing", () => {
    const pdfCopy = {
      id: "copy1",
      name: "BRK-100.PDF",
      previewType: "pdf",
      revision: "B",
      folderPath: null,
      place: "folder",
      stale: false,
    };

    /** Answers by URL, as the routes would. */
    function serve(routes: Record<string, unknown>) {
      fetchJson.mockImplementation(async (url: string) => {
        if (!(url in routes)) throw new Error(`unexpected ${url}`);
        return routes[url];
      });
    }

    it("opens its exported PDF and says which file it is showing", async () => {
      serve({
        "/api/files/d1/preview": {
          canPreview: true,
          previewType: "image",
          fileType: "slddrw",
          url: "https://storage/picture",
        },
        "/api/files/d1/copies": { copies: [pdfCopy], showFirst: true },
        "/api/files/copy1/preview": {
          canPreview: true,
          previewType: "pdf",
          fileType: "pdf",
          url: "https://storage/pdf",
        },
      });
      render(<FileViewButton fileId="d1" fileName="BRK-100.SLDDRW" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDDRW" }));

      const window = await screen.findByRole("dialog", { name: "BRK-100.PDF" });
      expect(window).toHaveAttribute("data-url", "https://storage/pdf");
      expect(window).toHaveTextContent("The exported copy of BRK-100.SLDDRW, rev B.");
      expect(window).not.toHaveTextContent(/before the latest change/);
    });

    it("warns when the PDF is older than the drawing's latest change", async () => {
      serve({
        "/api/files/d1/preview": { canPreview: false, fileType: "slddrw" },
        "/api/files/d1/copies": { copies: [{ ...pdfCopy, stale: true }], showFirst: true },
        "/api/files/copy1/preview": {
          canPreview: true,
          previewType: "pdf",
          fileType: "pdf",
          url: "https://storage/pdf",
        },
      });
      render(<FileViewButton fileId="d1" fileName="BRK-100.SLDDRW" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDDRW" }));

      expect(await screen.findByRole("dialog", { name: "BRK-100.PDF" })).toHaveTextContent(
        "This copy was checked in before the latest change to the drawing."
      );
    });

    it("keeps its own picture when the vault would not swap in a copy", async () => {
      serve({
        "/api/files/d1/preview": {
          canPreview: true,
          previewType: "image",
          fileType: "slddrw",
          url: "https://storage/picture",
        },
        "/api/files/d1/copies": { copies: [pdfCopy], showFirst: false },
      });
      render(<FileViewButton fileId="d1" fileName="BRK-100.SLDDRW" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDDRW" }));

      expect(await screen.findByRole("dialog", { name: "BRK-100.SLDDRW" })).toHaveAttribute(
        "data-url",
        "https://storage/picture"
      );
    });

    it("does not stand today's PDF in for an older version", async () => {
      serve({
        "/api/files/d1/preview?version=1": {
          canPreview: false,
          fileType: "slddrw",
          reason: "thumbnail-is-current-version",
        },
        "/api/files/d1/copies": { copies: [pdfCopy], showFirst: true },
      });
      render(<FileViewButton fileId="d1" fileName="BRK-100.SLDDRW" version={1} />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDDRW" }));

      await waitFor(() => expect(toast.info).toHaveBeenCalled());
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(fetchJson).not.toHaveBeenCalledWith("/api/files/copy1/preview");
    });

    it("says when there is neither a picture nor a copy", async () => {
      serve({
        "/api/files/d1/preview": { canPreview: false, fileType: "slddrw" },
        "/api/files/d1/copies": { copies: [], showFirst: false },
      });
      render(<FileViewButton fileId="d1" fileName="BRK-100.SLDDRW" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDDRW" }));

      await waitFor(() =>
        expect(toast.info).toHaveBeenCalledWith(
          "No preview: no picture is saved in this file, and no exported copy was found."
        )
      );
    });
  });

  describe("a SOLIDWORKS part", () => {
    const stepCopy = {
      id: "step1",
      name: "BRK-100.STEP",
      previewType: "cad",
      revision: "C",
      folderPath: "/Exports",
      place: "workspace",
      stale: false,
    };
    const picture = {
      canPreview: true,
      previewType: "image",
      fileType: "sldprt",
      url: "https://storage/picture",
    };
    const stepPreview = {
      canPreview: true,
      previewType: "cad",
      fileType: "step",
      url: "https://storage/step",
    };

    function serve(routes: Record<string, unknown>) {
      fetchJson.mockImplementation(async (url: string) => {
        if (!(url in routes)) throw new Error(`unexpected ${url}`);
        return routes[url];
      });
    }

    it("opens its picture, with Open 3D model loading the STEP only when pressed", async () => {
      serve({
        "/api/files/p1/preview": picture,
        "/api/files/p1/copies": { copies: [stepCopy], showFirst: false },
        "/api/files/step1/preview": stepPreview,
      });
      render(<FileViewButton fileId="p1" fileName="BRK-100.SLDPRT" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDPRT" }));
      await screen.findByRole("dialog", { name: "BRK-100.SLDPRT" });
      expect(fetchJson).not.toHaveBeenCalledWith("/api/files/step1/preview");

      fireEvent.click(screen.getByRole("button", { name: "Open 3D model" }));

      const window = await screen.findByRole("dialog", { name: "BRK-100.STEP" });
      expect(window).toHaveAttribute("data-url", "https://storage/step");
      expect(window).toHaveTextContent(
        "The exported copy of BRK-100.SLDPRT, rev C, from /Exports."
      );
    });

    it("warns when the STEP is older than the model's latest change", async () => {
      serve({
        "/api/files/p1/preview": picture,
        "/api/files/p1/copies": { copies: [{ ...stepCopy, stale: true }], showFirst: false },
        "/api/files/step1/preview": stepPreview,
      });
      render(<FileViewButton fileId="p1" fileName="BRK-100.SLDPRT" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDPRT" }));
      fireEvent.click(await screen.findByRole("button", { name: "Open 3D model" }));

      expect(await screen.findByRole("dialog", { name: "BRK-100.STEP" })).toHaveTextContent(
        "This copy was checked in before the latest change to the model."
      );
    });

    it("names each copy when there are several", async () => {
      serve({
        "/api/files/p1/preview": picture,
        "/api/files/p1/copies": {
          copies: [stepCopy, { ...stepCopy, id: "step2", name: "BRK-100.STL" }],
          showFirst: false,
        },
      });
      render(<FileViewButton fileId="p1" fileName="BRK-100.SLDPRT" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDPRT" }));

      expect(
        await screen.findByRole("button", { name: "Open 3D model BRK-100.STEP" })
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Open 3D model BRK-100.STL" })).toBeInTheDocument();
    });

    it("offers no 3D model beside an older version", async () => {
      serve({
        "/api/files/p1/preview?version=1": {
          canPreview: false,
          fileType: "sldprt",
          reason: "thumbnail-is-current-version",
        },
        "/api/files/p1/copies": { copies: [stepCopy], showFirst: false },
      });
      render(<FileViewButton fileId="p1" fileName="BRK-100.SLDPRT" version={1} />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDPRT" }));

      await waitFor(() => expect(toast.info).toHaveBeenCalled());
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(fetchJson).not.toHaveBeenCalledWith("/api/files/step1/preview");
    });

    it("opens its one copy when no picture is saved in it", async () => {
      serve({
        "/api/files/p1/preview": { canPreview: false, fileType: "sldprt" },
        "/api/files/p1/copies": { copies: [stepCopy], showFirst: false },
        "/api/files/step1/preview": stepPreview,
      });
      render(<FileViewButton fileId="p1" fileName="BRK-100.SLDPRT" />);

      fireEvent.click(screen.getByRole("button", { name: "View BRK-100.SLDPRT" }));

      expect(await screen.findByRole("dialog", { name: "BRK-100.STEP" })).toHaveTextContent(
        "The exported copy of BRK-100.SLDPRT"
      );
    });
  });
});
