import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * A batch of drawings brought in from elsewhere is usually all at one
 * revision. Every file in a multi-file upload used to start at Rev A; only
 * the single-file dialog could say otherwise.
 */

const uploads = vi.hoisted(() => ({ uploadNewFile: vi.fn() }));
vi.mock("@/lib/vault-upload-client", () => ({
  uploadNewFile: uploads.uploadNewFile,
  uploadNewVersion: vi.fn(),
  ensureFolderPath: vi.fn(async (root: string) => root),
  duplicateOf: () => null,
  formatBytes: (n: number) => `${n} B`,
}));
vi.mock("@/components/providers/tenant-provider", () => ({
  useTenantUser: () => ({ id: "u1", permissions: ["*"] }),
}));

import { UploadQueue } from "./upload-queue";

const file = (name: string) => ({ file: new File(["x"], name), dir: [] as string[] });
const open = () =>
  render(
    <UploadQueue
      folderId="folder-1"
      items={[file("a.pdf"), file("b.pdf")] as never}
      onUploaded={vi.fn()}
      onBack={vi.fn()}
      onClose={vi.fn()}
    />
  );
const revision = () => screen.getByLabelText("Starting revision for these files");
const start = () => screen.getByRole("button", { name: "Upload 2 files" });

beforeEach(() => {
  vi.clearAllMocks();
  uploads.uploadNewFile.mockResolvedValue({ id: "f", name: "x" });
});

describe("UploadQueue — a starting revision for the batch", () => {
  it("starts every file in the batch at the revision given", async () => {
    const user = userEvent.setup();
    open();
    await user.clear(revision());
    await user.type(revision(), "R2");
    await user.click(start());

    await waitFor(() => expect(uploads.uploadNewFile).toHaveBeenCalledTimes(2));
    for (const call of uploads.uploadNewFile.mock.calls) {
      expect(call[2]).toEqual({ revision: "R2" });
    }
  });

  it("sends nothing extra when it is left at A", async () => {
    const user = userEvent.setup();
    open();
    await user.click(start());

    await waitFor(() => expect(uploads.uploadNewFile).toHaveBeenCalledTimes(2));
    expect(uploads.uploadNewFile.mock.calls[0][2]).toEqual({});
  });

  it("does not start with a revision the sequence could not continue from", async () => {
    const user = userEvent.setup();
    open();
    await user.clear(revision());
    await user.type(revision(), "Z");

    expect(screen.getByRole("alert")).toHaveTextContent(/uses a letter drawing standards reserve/);
    expect(start()).toBeDisabled();
  });
});
