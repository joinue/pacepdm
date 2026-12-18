import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { PackageContent } from "./share-types";

/**
 * What a supplier sees on a package link: every item, labelled as its own
 * link would label it, one "Download all" for the package and none per part,
 * and nothing that shows a BOM with nothing released as an error page.
 */

vi.mock("./document-view-button", () => ({ DocumentViewButton: () => <button>View</button> }));

import { PackageContentView } from "./package-content-view";

const content: PackageContent = {
  kind: "package",
  name: "Bracket RFQ",
  note: "Quote by Friday, please.",
  containsPreliminary: true,
  allowDownload: true,
  items: [
    {
      kind: "part",
      partNumber: "RVW-1001",
      name: "Bracket",
      description: null,
      revision: "C",
      lifecycleState: "Released",
      category: null,
      material: null,
      unit: null,
      weight: null,
      weightUnit: null,
      files: [
        {
          fileId: "d1",
          fileName: "bracket.pdf",
          fileType: "pdf",
          role: "DRAWING",
          isPrimary: true,
          revision: "C",
          version: 4,
          isPreliminary: false,
          downloadUrl: "/d1",
        },
      ],
      boms: [],
      containsPreliminary: false,
      allowDownload: true,
    },
    {
      kind: "file",
      fileId: "f1",
      fileName: "spec.pdf",
      fileType: "pdf",
      revision: "B",
      version: 2,
      isPreliminary: true,
      releasedAt: null,
      downloadUrl: "/f1",
      revisedSinceLastOpen: true,
    },
    {
      kind: "bom",
      bomName: "Frame",
      revision: null,
      items: [],
      allowDownload: true,
      notReleased: true,
    },
  ],
};

describe("PackageContentView", () => {
  it("shows every item, with the package's note, warning and one Download all", () => {
    render(<PackageContentView content={content} token="tok" />);
    expect(screen.getByRole("heading", { level: 1, name: "Bracket RFQ" })).toBeInTheDocument();
    expect(screen.getByText("Quote by Friday, please.")).toBeInTheDocument();
    expect(screen.getByText("This package contains preliminary documents")).toBeInTheDocument();
    const all = screen.getAllByRole("link", { name: /Download all/ });
    expect(all).toHaveLength(1);
    expect(all[0]).toHaveAttribute("href", "/api/public/share/tok/zip");

    // The part, a level under the package.
    expect(screen.getByRole("heading", { level: 2, name: "RVW-1001" })).toBeInTheDocument();
    // The loose file, labelled.
    const row = screen.getByText("spec.pdf").closest("tr")!;
    expect(within(row).getByText("Revised")).toBeInTheDocument();
    expect(within(row).getByText("PRELIMINARY: NOT FOR PRODUCTION")).toBeInTheDocument();
    // A BOM with nothing released is a line, not a page.
    expect(screen.getByText("BOM Frame")).toBeInTheDocument();
    expect(screen.getByText(/Not released yet/)).toBeInTheDocument();
  });

  it("offers no download on a view-only link", () => {
    render(<PackageContentView content={{ ...content, allowDownload: false }} token="tok" />);
    expect(screen.queryByRole("link", { name: /Download all/ })).not.toBeInTheDocument();
  });
});
