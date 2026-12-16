/**
 * Where the palette opens on a desktop: grown out of the header's search pill.
 * Pure, so the geometry is tested without a layout engine.
 *
 * The panel is centered on the pill and held inside the window's gutters. The
 * header's pill sits at the right, beside the bell, so in practice the panel
 * meets the right gutter and widens leftward from the pill.
 */

/** How wide the palette opens (36rem) and the gutter it keeps from the window's edges. */
export const PALETTE_WIDTH_PX = 576;
export const PALETTE_GUTTER_PX = 16;

/**
 * Where the palette's field sits inside the panel: `Command`'s `p-1.5` plus
 * the input wrapper's `p-1` above and beside it, and the `h-9` input group.
 * The grow starts as exactly this box laid over the pill.
 */
export const FIELD_INSET_PX = 10;
export const FIELD_HEIGHT_PX = 36;

/** The closest the panel comes to the window's top edge. */
export const PALETTE_TOP_MIN_PX = 4;

export interface AnchoredBox {
  top: number;
  left: number;
  width: number;
  /** The panel's starting width and offset: the field box laid over the pill. */
  pillX: number;
  pillWidth: number;
}

export function anchoredBox(
  pill: { top: number; left: number; width: number; height: number },
  viewportWidth: number
): AnchoredBox {
  const pillBox = pill.width + FIELD_INSET_PX * 2;
  // Never narrower than the pill it covers, never wider than the window allows.
  const width = Math.max(
    0,
    Math.min(Math.max(PALETTE_WIDTH_PX, pillBox), viewportWidth - PALETTE_GUTTER_PX * 2)
  );
  const pillWidth = Math.min(pillBox, width);
  const centered = pill.left + pill.width / 2 - width / 2;
  // Whole pixels: a half-pixel edge blurs the field's text.
  const left = Math.round(
    Math.max(PALETTE_GUTTER_PX, Math.min(centered, viewportWidth - PALETTE_GUTTER_PX - width))
  );
  // The field's middle on the pill's middle, but never off the top of the
  // window: a pill high in a short header would put the panel's edge above it.
  const top = Math.max(
    PALETTE_TOP_MIN_PX,
    Math.round(pill.top + pill.height / 2 - FIELD_INSET_PX - FIELD_HEIGHT_PX / 2)
  );
  return {
    top,
    left,
    width,
    pillX: Math.max(0, Math.min(pill.left - FIELD_INSET_PX - left, width - pillWidth)),
    pillWidth,
  };
}
