/**
 * The preview picture inside a current SOLIDWORKS file.
 *
 * Part of thumbnail extraction. Import from "@/lib/thumbnail", which is the
 * public surface and holds the dispatcher; this file is one of its internals.
 *
 * Files saved by current SOLIDWORKS versions are not compound (OLE) files.
 * They are a run of named chunks, each compressed with raw DEFLATE (no zlib
 * header, which is why the zlib scan in raw-scan.ts never found them). The
 * preview is the chunk named `PreviewPNG`: a PNG, 640×480 on the files
 * checked. Drawings also carry `Images/Sheet_N` pictures of each sheet.
 *
 * The layout was worked out from real files, not from documentation
 * (docs/plans/file-viewing.md, Stage 1):
 *
 *   +0   6  marker 14 00 06 00 08 00
 *   +6   8  unknown
 *   +14  4  compressed size, little-endian
 *   +18  4  uncompressed size
 *   +22  4  name length
 *   +26  n  name, the two halves of every byte swapped
 *   +26+n   raw DEFLATE data, `compressed size` bytes
 *
 * Many short entries share the marker and the names but hold no data that
 * inflates. Anything whose sizes do not add up is skipped, not trusted.
 */

import { constants as zlibConstants, inflateRawSync } from "node:zlib";

const MARKER = Buffer.from([0x14, 0x00, 0x06, 0x00, 0x08, 0x00]);
const HEADER_BYTES = 26;
const MAX_NAME_BYTES = 256;

/** A picture bigger than this is not a preview. */
export const MAX_PREVIEW_BYTES = 32 * 1024 * 1024;
/** Stop looking after this many markers; a real file has a few hundred. */
export const MAX_CHUNKS = 100_000;

/** Chunk names that hold a picture, best first. */
const PREVIEW_NAMES = ["PreviewPNG", "Preview"];
const SHEET_PREFIX = "Images/Sheet_";

export interface PreviewChunk {
  name: string;
  /** Where the chunk's marker sits in the file. */
  offset: number;
  content: Uint8Array;
}

/** The chunk name as stored: each byte's two halves swapped. */
export function decodeChunkName(raw: Uint8Array): string {
  let name = "";
  for (const b of raw) name += String.fromCharCode(((b & 0x0f) << 4) | (b >> 4));
  return name;
}

/** The inverse of `decodeChunkName`, for building test files. */
export function encodeChunkName(name: string): Uint8Array {
  return Uint8Array.from(name, (ch) => {
    const b = ch.charCodeAt(0) & 0xff;
    return ((b & 0x0f) << 4) | (b >> 4);
  });
}

/** True when the file starts the way current SOLIDWORKS files do: with a chunk. */
export function looksLikeChunkedFile(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).indexOf(MARKER) !== -1;
}

/**
 * Every preview picture chunk in the file, inflated, best name first and
 * largest first within a name. Empty when the file has none or is not this
 * format. `limit` is set when a cap cut the search short.
 */
export function readPreviewChunks(bytes: Uint8Array): {
  chunks: PreviewChunk[];
  limit: string | null;
} {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PreviewChunk[] = [];
  let limit: string | null = null;
  let seen = 0;

  for (let at = buf.indexOf(MARKER); at !== -1; at = buf.indexOf(MARKER, at + 1)) {
    if (++seen > MAX_CHUNKS) {
      limit = `stopped after ${MAX_CHUNKS} chunks`;
      break;
    }
    if (at + HEADER_BYTES > buf.length) break;

    const compressed = buf.readUInt32LE(at + 14);
    const uncompressed = buf.readUInt32LE(at + 18);
    const nameLength = buf.readUInt32LE(at + 22);
    if (nameLength === 0 || nameLength > MAX_NAME_BYTES) continue;

    const nameEnd = at + HEADER_BYTES + nameLength;
    if (nameEnd > buf.length) continue;
    const name = decodeChunkName(buf.subarray(at + HEADER_BYTES, nameEnd));
    if (!isPreviewName(name)) continue;

    const dataEnd = nameEnd + compressed;
    if (compressed === 0 || dataEnd > buf.length) continue;
    if (uncompressed === 0 || uncompressed > MAX_PREVIEW_BYTES) continue;

    let content: Buffer;
    try {
      content = inflateRawSync(buf.subarray(nameEnd, dataEnd), {
        maxOutputLength: uncompressed,
        finishFlush: zlibConstants.Z_SYNC_FLUSH,
      });
    } catch {
      continue; // one of the short entries that holds no data
    }
    if (content.length !== uncompressed) continue;

    chunks.push({ name, offset: at, content: new Uint8Array(content) });
  }

  chunks.sort((a, b) => rank(a.name) - rank(b.name) || b.content.length - a.content.length);
  return { chunks, limit };
}

function isPreviewName(name: string): boolean {
  return PREVIEW_NAMES.includes(name) || name.startsWith(SHEET_PREFIX);
}

function rank(name: string): number {
  const i = PREVIEW_NAMES.indexOf(name);
  return i === -1 ? PREVIEW_NAMES.length : i;
}
