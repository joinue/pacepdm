"use client";

import { cn } from "@/lib/utils";

/** What a tile needs to know about an attached picture. */
export interface PictureFile {
  id: string;
  fileName: string;
}

/** How many tiles are shown. The rest are one press away, in the viewer. */
const SHOWN = 4;

/**
 * How the tiles are laid out, by how many there are. Every tile has a shape
 * before its picture arrives, so the card is the height it will stay.
 *
 * One picture is shown whole: it is usually the point of the post, and a
 * portrait photo cropped to a landscape strip shows the wrong part of it. The
 * space left beside it is filled with the same picture, blurred, so the tile
 * reads as one thing whatever shape the photo is. Several are tiles, cropped
 * to fill; opening one shows all of it.
 */
const LAYOUT: Record<number, { grid: string; tile: string }> = {
  1: { grid: "grid-cols-1", tile: "aspect-3/2 max-h-80" },
  2: { grid: "grid-cols-2", tile: "aspect-4/3" },
  3: { grid: "grid-cols-3", tile: "aspect-square" },
  4: { grid: "grid-cols-2", tile: "aspect-video" },
};

/**
 * Attached pictures, as tiles, on a post or an issue. Pressing one opens it.
 *
 * Where a tile's picture comes from is the caller's to say (`previewHref`):
 * Updates and Issues each serve their own attachments.
 *
 * A picture that will not load is reported, so the caller can list it as a
 * file instead of leaving an empty tile nobody can open.
 */
export function AttachmentPictures({
  pictures,
  previewHref,
  onOpen,
  onBroken,
}: {
  pictures: readonly PictureFile[];
  /** The address of a picture at the size a tile shows it. */
  previewHref: (attachmentId: string) => string;
  onOpen: (attachmentId: string) => void;
  onBroken: (attachmentId: string) => void;
}) {
  const shown = pictures.slice(0, SHOWN);
  const more = pictures.length - shown.length;
  const { grid, tile } = LAYOUT[shown.length] ?? LAYOUT[4];
  const whole = shown.length === 1;

  return (
    <ul className={cn("grid gap-1 overflow-hidden rounded-control", grid)}>
      {shown.map((file, index) => (
        <li key={file.id} className="min-w-0">
          <button
            type="button"
            title={file.fileName}
            aria-label={
              more > 0 && index === shown.length - 1
                ? `Open ${file.fileName}, and ${more} more`
                : `Open ${file.fileName}`
            }
            onClick={() => onOpen(file.id)}
            className={cn(
              "group/tile relative block w-full cursor-zoom-in overflow-hidden bg-fill outline-none focus-visible:ring-4 focus-visible:ring-focus-ring focus-visible:ring-inset",
              tile
            )}
          >
            {whole && (
              // The same address as the picture in front, so it is one download.
              // eslint-disable-next-line @next/next/no-img-element -- an authenticated route the optimizer cannot fetch
              <img
                src={previewHref(file.id)}
                alt=""
                aria-hidden
                loading="lazy"
                decoding="async"
                draggable={false}
                className="absolute inset-0 size-full scale-125 object-cover opacity-50 blur-2xl"
              />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element -- an authenticated route the optimizer cannot fetch */}
            <img
              src={previewHref(file.id)}
              alt=""
              loading="lazy"
              decoding="async"
              draggable={false}
              onError={() => onBroken(file.id)}
              className={cn(
                "relative size-full transition-opacity group-hover/tile:opacity-90",
                whole ? "object-contain" : "object-cover"
              )}
            />
            {more > 0 && index === shown.length - 1 && (
              <span
                aria-hidden
                className="absolute inset-0 flex items-center justify-center bg-black/50 text-lg font-semibold text-white"
              >
                +{more}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
