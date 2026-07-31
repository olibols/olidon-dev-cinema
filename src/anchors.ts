/**
 * Shared screen anchors for match cuts.
 *
 * A match cut only works if both worlds independently put their shape in the
 * same place at the same size. Rather than have the engine nudge anything, the
 * two acts agree here, in viewport fractions, with `size` relative to the
 * viewport's smaller side. The edit lands because the geometry was authored to
 * land -- which is also why it survives any viewport.
 *
 * This lives apart from `score.ts` so acts can read it without importing the
 * score that imports them.
 */
export interface Anchor {
  /** Centre, as a fraction of viewport width / height. */
  x: number;
  y: number;
  /** Size of the shape, as a fraction of the viewport's smaller side. */
  size: number;
}

/**
 * The locomotive's fire box as it draws level with the camera, and the first
 * green candle of the market. One object becomes the other.
 */
export const FIREBOX: Anchor = { x: 0.5, y: 0.545, size: 0.062 };

/**
 * The floor the collapsing chart lands on, and the mouth of the pit it turns out
 * to be. The chart's last candle terminates here; the inferno's crater opens
 * from here.
 */
export const PIT: Anchor = { x: 0.5, y: 0.72, size: 0.4 };

/** Resolves an anchor to CSS pixels for a given layer size. */
export function resolve(
  a: Anchor,
  width: number,
  height: number,
): { cx: number; cy: number; size: number } {
  return {
    cx: a.x * width,
    cy: a.y * height,
    size: a.size * Math.min(width, height),
  };
}
