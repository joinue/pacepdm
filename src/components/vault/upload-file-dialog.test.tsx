import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * The dialog used to ask for a part number twice: a free-text "Part Number
 * (optional)" stored on the file, and then, once "Link this file to a part"
 * was ticked and "New Part" chosen, a second, required one, even in a
 * workspace that numbers parts automatically. Linked, the part's number is
 * the file's, and a new part needs a number only when the workspace numbers
 * by hand.
 */

const upload = vi.hoisted(() => ({
  uploadNewFile: vi.fn(),
  uploadNewVersion: vi.fn(),
}));
vi.mock("@/lib/vault-upload-client", () => ({
  ...upload,
  duplicateOf: () => null,
  formatBytes: (n: number) => `${n} B`,
}));

const api = vi.hoisted(() => ({ fetchJson: vi.fn(), partNumberMode: "AUTO" }));
vi.mock("@/lib/api-client", () => ({
  fetchJson: api.fetchJson,
  errorMessage: (err: unknown) => (err instanceof Error ? err.message : String(err)),
  isAbortError: () => false,
}));
vi.mock("@/hooks/use-fetch", () => ({
  useFetch: (url: string | null) => ({
    data: url ? { settings: { partNumberMode: api.partNumberMode } } : null,
  }),
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/providers/tenant-provider", () => ({
  useTenantUser: () => ({ id: "u1", permissions: ["file.upload"] }),
}));
vi.mock("./upload-queue", () => ({ UploadQueue: () => null }));

import { UploadFileDialog } from "./upload-file-dialog";

const drawing = new File(["%PDF-1.7"], "spacer-drawing.pdf", { type: "application/pdf" });
const onUploaded = vi.fn();

async function renderWithFile() {
  render(
    <UploadFileDialog
      open
      onOpenChange={vi.fn()}
      folderId="folder-1"
      onUploaded={onUploaded}
      initialItems={[{ file: drawing, dir: [] }]}
    />
  );
  await screen.findByText("spacer-drawing.pdf");
}

/** Requests made through fetchJson, as [method, url, body]. */
function requests() {
  return api.fetchJson.mock.calls.map(([url, init]) => [
    (init as { method?: string } | undefined)?.method ?? "GET",
    url,
    (init as { body?: unknown } | undefined)?.body,
  ]);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.partNumberMode = "AUTO";
  upload.uploadNewFile.mockResolvedValue({ id: "file-1" });
  api.fetchJson.mockImplementation(async (url: string, init?: { method?: string }) => {
    if (url === "/api/parts" && init?.method === "POST") {
      return { id: "part-1", partNumber: "PRT-00042", name: "Spacer" };
    }
    return {};
  });
});

describe("UploadFileDialog — one part number, or none", () => {
  it("asks for a free-text part number only while the file is not linked to a part", async () => {
    const user = userEvent.setup();
    await renderWithFile();
    expect(screen.getByLabelText("Part Number (optional)")).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox"));
    expect(screen.queryByLabelText("Part Number (optional)")).not.toBeInTheDocument();
  });

  it("lets a new part be numbered automatically, then puts that number on the file", async () => {
    const user = userEvent.setup();
    await renderWithFile();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "New Part" }));

    const number = screen.getByLabelText(/^Part Number/);
    expect(number).not.toBeRequired();
    expect(number).toHaveAttribute("placeholder", "Auto-generated");

    await user.type(screen.getByLabelText("Part Name"), "Spacer");
    await user.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(onUploaded).toHaveBeenCalled());

    // The file is recorded before the part has a number.
    expect(upload.uploadNewFile.mock.calls[0][2]).toMatchObject({ partNumber: undefined });
    expect(requests()).toEqual([
      ["POST", "/api/parts", { name: "Spacer" }],
      ["PUT", "/api/files/file-1/metadata", { partNumber: "PRT-00042" }],
      ["POST", "/api/parts/part-1/files", { fileId: "file-1", role: "DRAWING", isPrimary: true }],
    ]);
    expect(toast.success).toHaveBeenCalledWith("File uploaded, part PRT-00042 created and linked");
  });

  it("uses a typed number for the part and the file alike", async () => {
    const user = userEvent.setup();
    await renderWithFile();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "New Part" }));
    await user.type(screen.getByLabelText(/^Part Number/), "SPC-14");
    await user.type(screen.getByLabelText("Part Name"), "Spacer");
    await user.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(onUploaded).toHaveBeenCalled());

    expect(upload.uploadNewFile.mock.calls[0][2]).toMatchObject({ partNumber: "SPC-14" });
    expect(requests()).toEqual([
      ["POST", "/api/parts", { partNumber: "SPC-14", name: "Spacer" }],
      ["POST", "/api/parts/part-1/files", { fileId: "file-1", role: "DRAWING", isPrimary: true }],
    ]);
  });

  it("requires the number where the workspace numbers parts by hand", async () => {
    api.partNumberMode = "MANUAL";
    const user = userEvent.setup();
    await renderWithFile();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "New Part" }));

    expect(screen.getByLabelText(/^Part Number/)).toBeRequired();
  });
});
