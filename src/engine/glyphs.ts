/**
 * Typed access to the extracted Anybody outlines, and the clip paths the
 * portals are cut from.
 *
 * `scripts/glyphs.mjs` writes `glyphs.json` at two cuts. `mark` is the
 * wordmark's drawn weight; `portal` is a thin wide cut whose counters are far
 * more open -- flying through a Thin `o` gives a doorway nearly twice the width
 * of the same letter at Bold. Transitions animate the live wordmark's variation
 * settings from one cut toward the other as the push-in starts, so the letter
 * physically dilates into the hole the camera is about to enter.
 */
import data from "./glyphs.json";

export interface GlyphPath {
  d: string;
  /** Extent within its own 0..1 box, aspect preserved on the larger axis. */
  width: number;
  height: number;
}

export interface Aperture extends GlyphPath {
  /** Portal centre within the glyph box, origin top-left, 0..1. */
  cx: number;
  cy: number;
  /** Portal's larger dimension relative to the glyph box. */
  scale: number;
  /** True when the portal is a real counter -- a hole to fly through. */
  hollow: boolean;
}

export interface GlyphData {
  glyph: GlyphPath;
  aperture: Aperture;
  box: { width: number; height: number };
  advance: number;
}

export type Cut = "mark" | "portal";

const cuts = data as unknown as {
  cuts: Record<Cut, { wght: number; wdth: number }>;
  mark: Record<string, GlyphData>;
  portal: Record<string, GlyphData>;
};

export const AXES = cuts.cuts;

export function glyph(ch: string, cut: Cut = "mark"): GlyphData {
  const g = cuts[cut][ch];
  if (!g) throw new Error(`no outline extracted for "${ch}" at cut "${cut}"`);
  return g;
}

/**
 * Installs an aperture as an `objectBoundingBox` clip path and returns its
 * selector.
 *
 * Object-bounding-box units are the whole trick: the stored path is already
 * normalised to 0..1, so the clip is defined once and then scales with whatever
 * element carries it. Growing a portal is therefore a pure `transform` on a
 * fixed-size square -- no re-rasterising a mask every frame, no layout, and the
 * compositor keeps it at refresh rate.
 */
export function installAperture(
  defs: SVGDefsElement,
  ch: string,
  cut: Cut = "portal",
): { id: string; aperture: Aperture } {
  const id = `ap-${cut}-${ch.charCodeAt(0).toString(16)}`;
  const aperture = glyph(ch, cut).aperture;
  if (!defs.querySelector(`#${id}`)) {
    const NS = "http://www.w3.org/2000/svg";
    const clip = document.createElementNS(NS, "clipPath");
    clip.setAttribute("id", id);
    clip.setAttribute("clipPathUnits", "objectBoundingBox");
    const path = document.createElementNS(NS, "path");
    // The path fills its own box on the larger axis; letterbox the shorter one
    // so the clip stays centred and keeps the glyph's true proportions.
    const ox = (1 - aperture.width) / 2;
    const oy = (1 - aperture.height) / 2;
    path.setAttribute("d", aperture.d);
    path.setAttribute("transform", `translate(${ox} ${oy})`);
    clip.appendChild(path);
    defs.appendChild(clip);
  }
  return { id, aperture };
}

/** Installs the full letter shape, for transitions that collapse into a glyph. */
export function installGlyphClip(
  defs: SVGDefsElement,
  ch: string,
  cut: Cut = "mark",
): { id: string; shape: GlyphPath } {
  const id = `gl-${cut}-${ch.charCodeAt(0).toString(16)}`;
  const shape = glyph(ch, cut).glyph;
  if (!defs.querySelector(`#${id}`)) {
    const NS = "http://www.w3.org/2000/svg";
    const clip = document.createElementNS(NS, "clipPath");
    clip.setAttribute("id", id);
    clip.setAttribute("clipPathUnits", "objectBoundingBox");
    const path = document.createElementNS(NS, "path");
    const ox = (1 - shape.width) / 2;
    const oy = (1 - shape.height) / 2;
    path.setAttribute("d", shape.d);
    path.setAttribute("transform", `translate(${ox} ${oy})`);
    clip.appendChild(path);
    defs.appendChild(clip);
  }
  return { id, shape };
}

/**
 * Largest inscribed radius of an aperture, as a fraction of its box.
 *
 * A portal has finished its job when its *hole* covers the viewport, not when
 * its bounding box does -- an `o`'s counter must grow well past the screen
 * diagonal before the outgoing world is truly gone. Measured by sampling the
 * path, cached per shape.
 */
const radii = new Map<string, number>();

export function innerRadius(ch: string, cut: Cut = "portal"): number {
  const key = `${cut}:${ch}`;
  const hit = radii.get(key);
  if (hit !== undefined) return hit;

  const ap = glyph(ch, cut).aperture;
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", ap.d);
  svg.appendChild(path);
  document.body.appendChild(svg);

  // Walk rays out from the shape's centre and keep the shortest exit distance.
  const cx = ap.width / 2;
  const cy = ap.height / 2;
  let min = Infinity;
  const STEPS = 48;
  for (let i = 0; i < STEPS; i++) {
    const a = (i / STEPS) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2;
      const pt = svg.createSVGPoint();
      pt.x = cx + dx * mid;
      pt.y = cy + dy * mid;
      if (path.isPointInFill(pt)) lo = mid;
      else hi = mid;
    }
    min = Math.min(min, lo);
  }
  svg.remove();

  const r = Number.isFinite(min) && min > 0.02 ? min : 0.35;
  radii.set(key, r);
  return r;
}
