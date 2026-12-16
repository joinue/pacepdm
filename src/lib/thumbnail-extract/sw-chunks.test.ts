import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";
import sharp from "sharp";
import {
  decodeChunkName,
  encodeChunkName,
  readPreviewChunks,
  MAX_PREVIEW_BYTES,
} from "./sw-chunks";
import { extractSolidWorksThumbnailWithReport } from "./solidworks";

/**
 * Current SOLIDWORKS files keep their preview picture in a named chunk,
 * compressed with raw DEFLATE. These tests build such files by hand: real
 * customer files cannot go in a public repository.
 */

const MARKER = [0x14, 0x00, 0x06, 0x00, 0x08, 0x00];

/** One chunk as SOLIDWORKS lays it out. */
function chunk(
  name: string,
  payload: Uint8Array,
  opts: { claimUncompressed?: number } = {}
): Uint8Array {
  const data = deflateRawSync(payload);
  const nameBytes = encodeChunkName(name);
  const header = Buffer.alloc(26);
  Buffer.from(MARKER).copy(header, 0);
  header.writeUInt32LE(data.length, 14);
  header.writeUInt32LE(opts.claimUncompressed ?? payload.length, 18);
  header.writeUInt32LE(nameBytes.length, 22);
  return Buffer.concat([header, nameBytes, data]);
}

/** A short entry with the marker and a name but nothing that inflates. */
function stub(name: string): Uint8Array {
  const nameBytes = encodeChunkName(name);
  const header = Buffer.alloc(26);
  Buffer.from(MARKER).copy(header, 0);
  header.writeUInt32LE(500, 14);
  header.writeUInt32LE(1001, 18);
  header.writeUInt32LE(nameBytes.length, 22);
  return Buffer.concat([header, nameBytes, Buffer.from([0xff, 0xff, 0xff, 0xff])]);
}

const file = (...parts: Uint8Array[]) =>
  new Uint8Array(Buffer.concat([Buffer.from([0x1b, 0xd3, 0x21, 0x03]), ...parts]));

async function png(width: number, height: number): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width, height, channels: 3, background: { r: 120, g: 120, b: 120 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe("chunk names", () => {
  it("swaps the two halves of every byte", () => {
    // As seen in a real part file.
    expect(decodeChunkName(Uint8Array.from([0x05, 0x27, 0x56, 0x67, 0x96, 0x56, 0x77]))).toBe(
      "Preview"
    );
    expect(decodeChunkName(encodeChunkName("Images/Sheet_0"))).toBe("Images/Sheet_0");
  });
});

describe("readPreviewChunks", () => {
  it("finds the preview and skips everything else", async () => {
    const picture = await png(64, 48);
    const { chunks } = readPreviewChunks(
      file(
        chunk("Contents/CMgr", new Uint8Array(500).fill(7)),
        stub("PreviewPNG"),
        chunk("PreviewPNG", picture)
      )
    );
    expect(chunks.map((c) => c.name)).toEqual(["PreviewPNG"]);
    expect(Buffer.from(chunks[0].content).equals(Buffer.from(picture))).toBe(true);
  });

  it("puts PreviewPNG ahead of sheet pictures", async () => {
    const { chunks } = readPreviewChunks(
      file(chunk("Images/Sheet_0", await png(200, 100)), chunk("PreviewPNG", await png(64, 48)))
    );
    expect(chunks.map((c) => c.name)).toEqual(["PreviewPNG", "Images/Sheet_0"]);
  });

  it("does not trust a chunk whose sizes do not add up", async () => {
    const picture = await png(64, 48);
    const { chunks } = readPreviewChunks(
      file(chunk("PreviewPNG", picture, { claimUncompressed: picture.length + 10 }))
    );
    expect(chunks).toEqual([]);
  });

  it("refuses to inflate a chunk claiming more than the cap", () => {
    const { chunks } = readPreviewChunks(
      file(chunk("PreviewPNG", new Uint8Array(16), { claimUncompressed: MAX_PREVIEW_BYTES + 1 }))
    );
    expect(chunks).toEqual([]);
  });

  it("survives a file cut off mid-chunk", async () => {
    const whole = file(chunk("PreviewPNG", await png(64, 48)));
    expect(readPreviewChunks(whole.subarray(0, whole.length - 20)).chunks).toEqual([]);
  });

  it("finds nothing in a file without chunks", () => {
    expect(readPreviewChunks(new Uint8Array(4096).fill(3)).chunks).toEqual([]);
  });
});

describe("extracting a current SOLIDWORKS file", () => {
  it("returns the preview picture at its own size", async () => {
    const picture = await png(640, 480);
    const { thumbnail, report } = await extractSolidWorksThumbnailWithReport(
      file(stub("Preview"), chunk("PreviewPNG", picture)).buffer as ArrayBuffer
    );
    expect(report.picked?.name).toBe("PreviewPNG");
    expect(thumbnail?.mimeType).toBe("image/png");
    const meta = await sharp(Buffer.from(thumbnail!.data)).metadata();
    expect([meta.width, meta.height]).toEqual([640, 480]);
  });
});
