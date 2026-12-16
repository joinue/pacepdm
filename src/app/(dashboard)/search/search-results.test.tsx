import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { FileResults, PartResults } from "./search-results";
import type { FileResult, PartResult } from "./search-types";

/**
 * What a result row says about revision and state. Part rows showed no state
 * (the row read a field the API does not send), and file rows showed "v4"
 * with no letter and nothing about a released version behind it.
 */

const part: PartResult = {
  id: "p1",
  partNumber: "RVW-1001",
  name: "Mounting bracket",
  description: null,
  category: "MANUFACTURED",
  revision: "R2",
  lifecycleState: "Released",
  unitCost: null,
  updatedAt: "2026-12-16T00:00:00Z",
};

const file: FileResult = {
  id: "f1",
  name: "RVW-1001-bracket-drawing.pdf",
  partNumber: "RVW-1001",
  description: null,
  category: "DRAWING",
  revision: "Z",
  currentVersion: 4,
  lifecycleState: "WIP",
  releasedVersion: 3,
  releasedRevision: "R2",
  isCheckedOut: false,
  checkedOutBy: null,
  updatedAt: "2026-12-16T00:00:00Z",
  folderId: "fo1",
  folder: { path: "/UX review 1216" },
};

describe("search result rows", () => {
  it("shows a part's revision, state and category in words", () => {
    render(<PartResults parts={[part]} query="RVW" onNavigate={vi.fn()} />);

    expect(screen.getByText("Rev R2")).toBeInTheDocument();
    expect(screen.getByText("Released")).toBeInTheDocument();
    expect(screen.getByText("Manufactured")).toBeInTheDocument();
  });

  it("shows a file's revision and version, its state, and the released revision behind it", () => {
    render(<FileResults files={[file]} query="RVW" onNavigate={vi.fn()} onDownload={vi.fn()} />);

    expect(screen.getByText("Rev Z · v4")).toBeInTheDocument();
    expect(screen.getByText("WIP")).toBeInTheDocument();
    expect(screen.getByText("released Rev R2")).toBeInTheDocument();
  });

  it("says nothing about a released version on a file that is released or never was", () => {
    render(
      <FileResults
        files={[
          { ...file, id: "f2", lifecycleState: "Released", currentVersion: 3, revision: "R2" },
          { ...file, id: "f3", releasedVersion: null, releasedRevision: null },
        ]}
        query="RVW"
        onNavigate={vi.fn()}
        onDownload={vi.fn()}
      />
    );
    expect(screen.queryByText(/^released /)).not.toBeInTheDocument();
  });
});
