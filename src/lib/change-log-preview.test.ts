import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { hasPreview, previewKey, renderPreview } from "./change-log-preview";

/** A real image of the given size, as an upload would arrive. */
async function image(width: number, height: number, format: "png" | "jpeg" = "png") {
  const made = sharp({
    create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  });
  const bytes = await (format === "png" ? made.png() : made.jpeg()).toBuffer();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

describe("renderPreview", () => {
  it("brings a large picture down to the size the feed shows, as WebP", async () => {
    const meta = await sharp(await renderPreview(await image(3000, 1500), "thumb")).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 960, height: 480 });
  });

  it("keeps more of it for the opened view", async () => {
    const meta = await sharp(await renderPreview(await image(3000, 1500), "full")).metadata();
    expect(meta).toMatchObject({ width: 2048, height: 1024 });
  });

  it("does not enlarge a small screenshot", async () => {
    const meta = await sharp(await renderPreview(await image(320, 200), "full")).metadata();
    expect(meta).toMatchObject({ width: 320, height: 200 });
  });

  it("puts a transparent drawing on white, so it reads in the dark theme", async () => {
    const out = sharp(await renderPreview(await image(40, 40), "thumb"));
    expect((await out.metadata()).hasAlpha).toBe(false);
    const { data } = await out.raw().toBuffer({ resolveWithObject: true });
    expect([data[0], data[1], data[2]]).toEqual([255, 255, 255]);
  });

  it("refuses bytes that are not an image", async () => {
    await expect(
      renderPreview(new TextEncoder().encode("<html>").buffer, "thumb")
    ).rejects.toThrow();
  });
});

describe("previewKey", () => {
  it("sits beside the upload, under the same id", () => {
    expect(previewKey("change-log/t1/p1/a1.png", "thumb")).toBe("change-log/t1/p1/a1.thumb.webp");
    expect(previewKey("change-log/t1/p1/a1.JPG", "full")).toBe("change-log/t1/p1/a1.full.webp");
  });
});

describe("hasPreview", () => {
  it("leaves a GIF alone, because it may move", () => {
    expect(hasPreview("image/png")).toBe(true);
    expect(hasPreview("image/jpeg")).toBe(true);
    expect(hasPreview("image/gif")).toBe(false);
    expect(hasPreview("application/pdf")).toBe(false);
    expect(hasPreview(null)).toBe(false);
  });
});
