import { describe, it, expect } from "vitest";
import sharp, { type Sharp } from "sharp";
import { renderAvatar, renderWorkspaceLogo } from "./avatar-image";
import { AVATAR_PIXELS } from "./avatars";

/**
 * Run against real sharp, not a mock: what matters is what comes out. The
 * route that serves pictures says "image/webp" without looking, and a page of
 * faces is only cheap, if every stored picture is the small opaque square
 * these tests describe.
 */

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ) as ArrayBuffer;
}

async function picture(
  width: number,
  height: number,
  encode: (image: Sharp) => Sharp,
  channels: 3 | 4 = 3
): Promise<ArrayBuffer> {
  const background = channels === 4 ? { r: 200, g: 40, b: 40, alpha: 0 } : { r: 40, g: 90, b: 200 };
  return toArrayBuffer(
    await encode(sharp({ create: { width, height, channels, background } })).toBuffer()
  );
}

describe("renderAvatar", () => {
  it("makes a square WebP of the stored size from a wide photo", async () => {
    const out = await renderAvatar(await picture(1200, 800, (i) => i.jpeg()));
    const meta = await sharp(out).metadata();

    expect(meta.format).toBe("webp");
    expect(meta.width).toBe(AVATAR_PIXELS);
    expect(meta.height).toBe(AVATAR_PIXELS);
  });

  it("makes the same square from a tall one", async () => {
    const meta = await sharp(
      await renderAvatar(await picture(600, 1400, (i) => i.png()))
    ).metadata();

    expect([meta.width, meta.height]).toEqual([AVATAR_PIXELS, AVATAR_PIXELS]);
  });

  it("puts a transparent image on white, so it reads the same in either theme", async () => {
    const out = await renderAvatar(await picture(300, 300, (i) => i.png(), 4));
    const meta = await sharp(out).metadata();
    const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });

    expect(meta.hasAlpha).toBe(false);
    // The source was fully transparent, so every pixel is the backing white.
    expect([data[0], data[1], data[2]]).toEqual([255, 255, 255]);
  });

  it("carries no metadata out, whatever came in", async () => {
    const withExif = await picture(400, 400, (i) =>
      i.jpeg().withExif({ IFD0: { Copyright: "Somebody", ImageDescription: "taken at home" } })
    );
    // The fixture really does carry it, or the assertion below proves nothing.
    expect((await sharp(Buffer.from(withExif)).metadata()).exif).toBeDefined();

    const meta = await sharp(await renderAvatar(withExif)).metadata();
    expect(meta.exif).toBeUndefined();
  });

  it("stores a large photo as a few kilobytes", async () => {
    const out = await renderAvatar(await picture(4000, 3000, (i) => i.jpeg({ quality: 95 })));
    expect(out.byteLength).toBeLessThan(50 * 1024);
  });

  it("refuses bytes that are not an image", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.7 not a picture at all");
    await expect(renderAvatar(toArrayBuffer(Buffer.from(pdf)))).rejects.toThrow();
  });
});

describe("renderWorkspaceLogo", () => {
  it("fits a wide logo whole inside a white square, without cropping it", async () => {
    const wide = await sharp({
      create: { width: 600, height: 150, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const out = await renderWorkspaceLogo(new Uint8Array(wide).buffer);
    const { width, height, format } = await sharp(out).metadata();
    expect([width, height, format]).toEqual([256, 256, "webp"]);

    // The corners are margin (white); the middle is the logo (black).
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => data[(y * info.width + x) * info.channels];
    expect(px(2, 2)).toBeGreaterThan(240);
    expect(px(128, 128)).toBeLessThan(15);
    // Wider than tall: the band reaches near both sides.
    expect(px(30, 128)).toBeLessThan(15);
  });
});
