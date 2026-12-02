/*
 * The Buxa mark: a white camp tent on the teal tile. It is drawn in three places, and all of them read this file:
 *   - BrandMark (apps/web/components/elements/BrandMark.tsx), the React drawing in the app;
 *   - the holding page (apps/web/config/holdingPage.ts), which is static HTML with no app styles or scripts;
 *   - the favicon (apps/web/app/icon.svg), a static file that must be kept equal to this drawing by hand.
 */

/** The side of the square drawing, in its own units (the viewBox is 0 0 32 32). */
export const BRAND_MARK_SIZE = 32;

export const BRAND_TILE_COLOUR = '#0f7173';
export const BRAND_PAPER_COLOUR = '#ffffff';

/** The rounded teal tile behind the mark. */
export const BRAND_TILE = { width: BRAND_MARK_SIZE, height: BRAND_MARK_SIZE, rx: 8 } as const;

export interface BrandMarkPath {
  d: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  /** A class the app's CSS uses to tint this part (shell.css); the holding page has no such styles. */
  className?: string;
}

/** The parts of the tent and its pennant, drawn in order over the tile. */
export const BRAND_MARK_PATHS: readonly BrandMarkPath[] = [
  { d: 'M6 27 L16 10 L26 27 Z', fill: BRAND_PAPER_COLOUR },
  { d: 'M16 19 L11.5 27 L20.5 27 Z', fill: BRAND_TILE_COLOUR, className: 'brand-mark-cut' },
  { d: 'M16 10 V5', stroke: BRAND_PAPER_COLOUR, strokeWidth: 1.2, fill: 'none' },
  { d: 'M16 5 L21 6.5 L16 8 Z', fill: BRAND_PAPER_COLOUR },
];

/** The mark as an SVG string, for a page that is served as plain HTML. */
export function brandMarkSvg(size: number = BRAND_MARK_SIZE): string {
  const tile = `<rect class="brand-mark-tile" width="${BRAND_TILE.width}" height="${BRAND_TILE.height}" rx="${BRAND_TILE.rx}" fill="${BRAND_TILE_COLOUR}"/>`;
  const parts = BRAND_MARK_PATHS.map(path => {
    const attributes = [
      path.className ? `class="${path.className}"` : '',
      `d="${path.d}"`,
      path.fill ? `fill="${path.fill}"` : '',
      path.stroke ? `stroke="${path.stroke}"` : '',
      path.strokeWidth !== undefined ? `stroke-width="${path.strokeWidth}"` : '',
    ]
      .filter(Boolean)
      .join(' ');

    return `<path ${attributes}/>`;
  });

  return `<svg width="${size}" height="${size}" viewBox="0 0 ${BRAND_MARK_SIZE} ${BRAND_MARK_SIZE}" aria-hidden="true" focusable="false">${tile}${parts.join('')}</svg>`;
}
