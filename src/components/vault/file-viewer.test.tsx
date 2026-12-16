import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

/**
 * The one component that draws a file. What it must get right whoever
 * renders it: the right renderer for the kind, PRELIMINARY on a preliminary
 * version, no way out to the file on a link with downloads off, and one
 * fresh link when a signed URL has expired.
 */

vi.mock("./cad-viewer-lazy", () => ({
  CadViewer: ({ url, fileType }: { url: string; fileType: string }) => (
    <div data-testid="cad" data-url={url} data-type={fileType} />
  ),
}));

import { FileViewer, PRELIMINARY_LABEL } from "./file-viewer";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const textResponse = (body: string, ok = true, status = 200) =>
  Promise.resolve({ ok, status, text: () => Promise.resolve(body) } as Response);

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

  it("offers no way to open the PDF when downloads are off", () => {
    render(
      <FileViewer
        previewType="pdf"
        url="https://s/d.pdf"
        fileType="pdf"
        fileName="d.pdf"
        allowDownload={false}
      />
    );
    expect(screen.queryByRole("link", { name: /open the pdf/i })).not.toBeInTheDocument();
  });

  it("offers it otherwise", () => {
    render(<FileViewer previewType="pdf" url="https://s/d.pdf" fileType="pdf" fileName="d.pdf" />);
    expect(screen.getByRole("link", { name: /open the pdf/i })).toHaveAttribute(
      "href",
      "https://s/d.pdf"
    );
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
