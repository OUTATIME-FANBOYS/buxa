import { BRAND_MARK_PATHS, BRAND_MARK_SIZE, BRAND_TILE, BRAND_TILE_COLOUR } from '@buxa/shared/brand/mark';

/** The Buxa mark: a white camp tent on the teal tile. The drawing is in @buxa/shared/brand/mark, shared with the holding page. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${BRAND_MARK_SIZE} ${BRAND_MARK_SIZE}`}
      aria-hidden="true"
      focusable="false"
      className="brand-mark"
    >
      <rect
        className="brand-mark-tile"
        width={BRAND_TILE.width}
        height={BRAND_TILE.height}
        rx={BRAND_TILE.rx}
        fill={BRAND_TILE_COLOUR}
      />
      {BRAND_MARK_PATHS.map(path => (
        <path
          key={path.d}
          d={path.d}
          fill={path.fill}
          stroke={path.stroke}
          strokeWidth={path.strokeWidth}
          className={path.className}
        />
      ))}
    </svg>
  );
}
