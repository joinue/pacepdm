import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FileContent } from "./share-types";

/**
 * What a supplier can tell from a file link's page alone. It showed the file
 * name, its type, "Rev B" and Download: not that the drawing was released,
 * when, or what part it was for.
 */

vi.mock("@/components/vault/cad-viewer-lazy", () => ({ CadViewer: () => null }));
vi.mock("@/components/ui/formatted-date", () => ({
  FormattedDate: ({ date }: { date: string }) => <time>{date.slice(0, 10)}</time>,
}));

import { FileContentView } from "./file-content-view";

const released: FileContent = {
  kind: "file",
  fileName: "RVW-1001-bracket-drawing.pdf",
  canPreview: false,
  fileType: "pdf",
  allowDownload: true,
  revision: "R2",
  version: 3,
  isPreliminary: false,
  releasedAt: "2026-11-20T09:00:00",
  partNumbers: ["RVW-1001"],
};

describe("FileContentView", () => {
  it("says the document is released, at which revision, when, and for which part", () => {
    render(<FileContentView content={released} />);

    expect(screen.getByText("Released", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("Rev R2")).toBeInTheDocument();
    expect(screen.getByText("2026-11-20")).toBeInTheDocument();
    expect(screen.getByText("RVW-1001")).toBeInTheDocument();
    expect(
      screen.getByText(/always shows the current released version of this document/)
    ).toBeInTheDocument();
  });

  it("shows no date when none is recorded", () => {
    render(<FileContentView content={{ ...released, releasedAt: null }} />);
    expect(screen.getByText("Released", { exact: true })).toBeInTheDocument();
    expect(screen.queryByRole("time")).not.toBeInTheDocument();
  });

  it("never calls a preliminary version released", () => {
    render(<FileContentView content={{ ...released, isPreliminary: true, releasedAt: null }} />);
    expect(screen.queryByText("Released", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByText("PRELIMINARY — NOT FOR PRODUCTION")).toBeInTheDocument();
  });

  it("tells the guest a withdrawn document is gone and to ask for the current one", () => {
    render(
      <FileContentView
        content={{
          kind: "file",
          fileName: "RVW-1001-bracket-drawing.pdf",
          canPreview: false,
          allowDownload: true,
          withdrawn: true,
        }}
      />
    );
    expect(screen.getByText(/has been withdrawn/)).toBeInTheDocument();
    expect(screen.getByText(/Ask the person who sent you the link/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /download/i })).not.toBeInTheDocument();
  });
});
