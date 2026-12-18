import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * The one component that draws a file. What it must get right whoever
 * renders it: the right renderer for the kind, PRELIMINARY on a preliminary
 * version, no way out to the file on a link with downloads off, and one
 * fresh link when a signed URL has expired.
 */

const env = vi.hoisted(() => ({ touch: false, pdfFails: false }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => env.touch }));
// pdf.js and WebGL do not run in jsdom; what is tested is which one is chosen.
vi.mock("./pdf-viewer-lazy", async () => {
  const { useEffect } = await import("react");
  function PdfDocument(p: {
    allowDownload?: boolean;
    onExpand?: () => void;
    onFailed?: () => void;
  }) {
    useEffect(() => {
      if (env.pdfFails) p.onFailed?.();
    }, [p]);
    return (
      <div data-testid="pdf-document" data-download={String(p.allowDownload)}>
        <button onClick={p.onExpand}>Open full window</button>
      </div>
    );
  }
  return {
    PdfDocument,
    PdfFirstPage: (p: { onOpen: () => void }) => (
      <button data-testid="pdf-first-page" onClick={p.onOpen}>
        Tap to read
      </button>
    ),
    PdfWindow: (p: { isPreliminary?: boolean }) => (
      <div role="dialog" data-testid="pdf-window" data-preliminary={String(p.isPreliminary)} />
    ),
  };
});
vi.mock("@/components/ui/image-viewer", () => ({
  ImageViewer: (p: {
    activeId: string | null;
    images: { name: string; downloadHref?: string }[];
  }) =>
    p.activeId ? (
      <div role="dialog" data-download={p.images[0].downloadHref ?? ""}>
        {p.images[0].name}
      </div>
    ) : null,
}));
vi.mock("./cad-viewer-lazy", () => ({
  CadViewer: ({ url, fileType }: { url: string; fileType: string }) => (
    <div data-testid="cad" data-url={url} data-type={fileType} />
  ),
  CadWindow: (p: { isPreliminary?: boolean; autoCaptureThumbnail?: boolean }) => (
    <div
      role="dialog"
      data-testid="cad-window"
      data-preliminary={String(p.isPreliminary)}
      data-capture={String(p.autoCaptureThumbnail)}
    />
  ),
}));

import { FileViewer, PRELIMINARY_LABEL, TEXT_PREVIEW_BYTES } from "./file-viewer";

const fetchMock = vi.fn();
beforeEach(() => {
  env.touch = false;
  env.pdfFails = false;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const textResponse = (body: string, ok = true, status = 200) =>
  Promise.resolve({
    ok,
    status,
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(body).buffer),
  } as Response);

describe("FileViewer", () => {
  it("draws a picture as an image", () => {
    render(
      <FileViewer previewType="image" url="https://s/a.png" fileType="png" fileName="a.png" />
    );
    expect(screen.getByRole("img", { name: "a.png" })).toHaveAttribute("src", "https://s/a.png");
  });

  it("hands a model to the 3D viewer with its type", () => {
    render(
      <FileViewer previewType="cad" url="https://s/m.step" fileType="step" fileName="m.step" />
    );
    expect(screen.getByTestId("cad")).toHaveAttribute("data-type", "step");
  });

  it("shows a model's picture on a phone, and opens the model in a window when asked", () => {
    env.touch = true;
    render(
      <FileViewer
        previewType="cad"
        url="https://s/m.step"
        fileType="step"
        fileName="m.step"
        posterUrl="https://s/m.png"
        isPreliminary
        autoCaptureThumbnail
        fileId="f1"
      />
    );
    expect(screen.queryByTestId("cad")).toBeNull();
    expect(screen.getByRole("img", { name: "m.step" })).toHaveAttribute("src", "https://s/m.png");
    fireEvent.click(screen.getByRole("button", { name: "View in 3D" }));
    const window = screen.getByTestId("cad-window");
    expect(window).toHaveAttribute("data-preliminary", "true");
    // The model is first drawn in the window, so that is where its picture is taken.
    expect(window).toHaveAttribute("data-capture", "true");
  });

  it("shows the start of a text file", async () => {
    fetchMock.mockReturnValue(textResponse("hello"));
    render(<FileViewer previewType="text" url="https://s/a.txt" fileType="txt" fileName="a.txt" />);
    expect(await screen.findByText("hello")).toBeInTheDocument();
  });

  it("labels a preliminary version inside the viewer", () => {
    render(
      <FileViewer
        previewType="image"
        url="https://s/a.png"
        fileType="png"
        fileName="a.png"
        isPreliminary
      />
    );
    expect(screen.getByText(PRELIMINARY_LABEL)).toBeInTheDocument();
  });

  it("does not label a released one", () => {
    render(
      <FileViewer previewType="image" url="https://s/a.png" fileType="png" fileName="a.png" />
    );
    expect(screen.queryByText(PRELIMINARY_LABEL)).not.toBeInTheDocument();
  });

  it("draws a PDF with pdf.js at a desk, and opens it full window", () => {
    render(<FileViewer previewType="pdf" url="https://s/d.pdf" fileType="pdf" fileName="d.pdf" />);
    expect(screen.getByTestId("pdf-document")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Open full window"));
    expect(screen.getByTestId("pdf-window")).toBeInTheDocument();
  });

  it("shows page 1 as a picture on a touch screen, and a tap opens the window", () => {
    env.touch = true;
    render(
      <FileViewer
        previewType="pdf"
        url="https://s/d.pdf"
        fileType="pdf"
        fileName="d.pdf"
        isPreliminary
      />
    );
    expect(screen.queryByTestId("pdf-document")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pdf-first-page"));
    expect(screen.getByTestId("pdf-window")).toHaveAttribute("data-preliminary", "true");
  });

  it("falls back to the browser's viewer when pdf.js cannot open the file", async () => {
    env.pdfFails = true;
    const { container } = render(
      <FileViewer previewType="pdf" url="https://s/d.pdf" fileType="pdf" fileName="d.pdf" />
    );
    await waitFor(() => expect(container.querySelector("object")).not.toBeNull());
    expect(screen.getByRole("link", { name: /open the pdf/i })).toHaveAttribute(
      "href",
      "https://s/d.pdf"
    );
  });

  it("offers no way to open the PDF when downloads are off", async () => {
    env.pdfFails = true;
    const { container } = render(
      <FileViewer
        previewType="pdf"
        url="https://s/d.pdf"
        fileType="pdf"
        fileName="d.pdf"
        allowDownload={false}
      />
    );
    await waitFor(() => expect(container.querySelector("object")).not.toBeNull());
    expect(screen.queryByRole("link", { name: /open the pdf/i })).not.toBeInTheDocument();
  });

  it("opens a picture in the zoom viewer, labelled when preliminary, without a download when off", () => {
    render(
      <FileViewer
        previewType="image"
        url="https://s/a.png"
        fileType="png"
        fileName="a.png"
        isPreliminary
        allowDownload={false}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /zoom into a.png/i }));
    const viewer = screen.getByRole("dialog");
    expect(viewer).toHaveTextContent(PRELIMINARY_LABEL);
    expect(viewer).toHaveAttribute("data-download", "");
  });

  it("asks for only the start of a text file, and says when it is cut", async () => {
    fetchMock.mockReturnValue(textResponse("the start", true, 206));
    render(
      <FileViewer
        previewType="text"
        url="https://s/a.txt"
        fileType="txt"
        fileName="a.txt"
        fileSize={3 * 1024 * 1024}
      />
    );
    expect(await screen.findByText("the start")).toBeInTheDocument();
    expect(fetchMock.mock.calls[0][1].headers.Range).toBe(`bytes=0-${TEXT_PREVIEW_BYTES - 1}`);
    expect(screen.getByText(/first 256 KB of 3.0 MB/)).toBeInTheDocument();
  });

  it("does not say a whole short file is cut", async () => {
    fetchMock.mockReturnValue(textResponse("short", true, 206));
    render(
      <FileViewer
        previewType="text"
        url="https://s/a.txt"
        fileType="txt"
        fileName="a.txt"
        fileSize={5}
      />
    );
    expect(await screen.findByText("short")).toBeInTheDocument();
    expect(screen.queryByText(/first 256 KB/)).not.toBeInTheDocument();
  });

  it("asks once for a fresh link when a text file's link has expired", async () => {
    fetchMock.mockImplementation((url: string) =>
      url === "https://s/old" ? textResponse("", false, 400) : textResponse("fresh text")
    );
    const onLinkExpired = vi.fn().mockResolvedValue("https://s/new");
    render(
      <FileViewer
        previewType="text"
        url="https://s/old"
        fileType="txt"
        fileName="a.txt"
        onLinkExpired={onLinkExpired}
      />
    );
    expect(await screen.findByText("fresh text")).toBeInTheDocument();
    expect(onLinkExpired).toHaveBeenCalledTimes(1);
  });

  it("gives up after one fresh link, rather than looping", async () => {
    fetchMock.mockReturnValue(textResponse("", false, 400));
    const onLinkExpired = vi.fn().mockResolvedValue("https://s/new");
    render(
      <FileViewer
        previewType="text"
        url="https://s/old"
        fileType="txt"
        fileName="a.txt"
        onLinkExpired={onLinkExpired}
      />
    );
    expect(await screen.findByText("This file could not be loaded.")).toBeInTheDocument();
    expect(onLinkExpired).toHaveBeenCalledTimes(1);
  });

  it("retries a broken picture with a fresh link, then reports it broken", async () => {
    const onLinkExpired = vi.fn().mockResolvedValue("https://s/new.png");
    const onImageBroken = vi.fn();
    render(
      <FileViewer
        previewType="image"
        url="https://s/old.png"
        fileType="png"
        fileName="a.png"
        onLinkExpired={onLinkExpired}
        onImageBroken={onImageBroken}
      />
    );
    fireEvent.error(screen.getByRole("img"));
    await waitFor(() =>
      expect(screen.getByRole("img")).toHaveAttribute("src", "https://s/new.png")
    );
    expect(onImageBroken).not.toHaveBeenCalled();

    fireEvent.error(screen.getByRole("img"));
    await waitFor(() => expect(onImageBroken).toHaveBeenCalledTimes(1));
    expect(onLinkExpired).toHaveBeenCalledTimes(1);
  });
});
