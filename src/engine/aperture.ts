/**
 * The letter portal.
 *
 * One world is placed *inside* a letter-shaped hole; the hole then travels
 * through an enormous scale range while the world inside it stays locked to the
 * screen. Because the clip is defined in object-bounding-box units on a
 * fixed-size square, both halves are pure `transform` -- the compositor does
 * every frame and nothing re-rasterises.
 *
 * The screen-lock is the whole illusion, and it is exact rather than tuned.
 * With the portal square of side `B` scaled by `s` and centred on screen point
 * `(cx, cy)`, its own transform is
 *
 *     translate(cx - sB/2, cy - sB/2) scale(s)      // origin 0 0
 *
 * so a portal-local point `(x, y)` lands at `cx - sB/2 + s·x`. The stage inside
 * must undo that. Asking stage-local `(X, Y)` to land at the screen position it
 * would occupy under a plain zoom `z` about the viewport centre gives
 *
 *     s·k = z                      =>  k  = z / s
 *     cx - sB/2 + s·tx = W(1-z)/2  =>  tx = (W(1-z)/2 - cx + sB/2) / s
 *
 * and the same in y. Two lines of algebra, and the world inside the letter is
 * pinned to the pixel at every scale.
 */
import { clamp, lerpExp, type Ease, quartInOut } from "./ease";
import { innerRadius, installAperture, installGlyphClip } from "./glyphs";

/** Side of the portal square in CSS pixels. Keeps scale factors well-conditioned. */
const BASE = 1000;

export type PortalKind = "counter" | "letter";

export interface PortalSpec {
  /** Which letter of the wordmark the camera travels through. */
  char: string;
  /**
   * Which occurrence, when the name repeats a letter. `olidon.dev` has two
   * `o`s and two `d`s, and the journey deliberately uses different ones so the
   * visitor is never sent through the same doorway twice.
   */
  nth?: number;
  /**
   * `counter` flies through the letter's enclosed hole -- the doorway move.
   * `letter` uses the solid letter shape, for a world collapsing into a glyph.
   */
  shape?: PortalKind;
  /** Which act sits inside the hole. */
  inside: "next" | "prev";
  /** Curve for the travel. Defaults to a symmetric quartic. */
  ease?: Ease;
  /**
   * Zoom applied to the world *inside* the portal across the move. Slightly
   * above 1 at the far end makes the destination feel approached rather than
   * merely uncovered.
   */
  zoom?: [number, number];
  /**
   * Scale of the *outgoing* world across the move. Pushing it past 1 sells the
   * camera flying forward instead of the hole simply opening.
   */
  push?: [number, number];
  /** Rotation in degrees applied to the whole composite across the move. */
  roll?: [number, number];
  /** Hole size in CSS pixels at the closed end. Matched to the wordmark letter. */
  seed?: number;
}

export interface PortalTarget {
  /** Screen centre of the hole, CSS pixels. */
  cx: number;
  cy: number;
  /** Size of the letter's box on screen, CSS pixels. Sets the closed-end scale. */
  box: number;
}

/**
 * A mounted portal. `apply` is called once per frame with the raw 0..1 travel
 * and the current screen anchor; it writes transforms and returns which layers
 * still need painting, so the engine can skip work on a fully hidden act.
 */
export interface Portal {
  /** Element the inside-world's layer must be parented to. */
  readonly hole: HTMLElement;
  /** Element the stage inside the hole lives in; layers go here. */
  readonly stage: HTMLElement;
  apply(t: number, target: PortalTarget, viewport: { w: number; h: number }): PortalState;
  destroy(): void;
}

export interface PortalState {
  /** True once the hole covers the viewport: the outside world is invisible. */
  covered: boolean;
  /** True while the hole is too small to see: the inside world is invisible. */
  closed: boolean;
  /** Scale the outgoing world is being pushed to, for acts that want to react. */
  push: number;
  /** Current hole scale, in units of BASE pixels. */
  scale: number;
}

export function createPortal(
  host: HTMLElement,
  defs: SVGDefsElement,
  spec: PortalSpec,
): Portal {
  const shape = spec.shape ?? "counter";
  const clip =
    shape === "counter"
      ? installAperture(defs, spec.char, "portal").id
      : installGlyphClip(defs, spec.char, "mark").id;

  // How much of the portal square the hole actually fills. An `o` counter is
  // generous; a `d` collapsed to its letter shape is a sliver at the waist.
  const fill = shape === "counter" ? innerRadius(spec.char, "portal") : 0.22;

  const hole = document.createElement("div");
  hole.className = "portal";
  hole.style.width = `${BASE}px`;
  hole.style.height = `${BASE}px`;
  hole.style.clipPath = `url(#${clip})`;

  const stage = document.createElement("div");
  stage.className = "portal-stage";
  hole.appendChild(stage);
  host.appendChild(hole);

  const ease = spec.ease ?? quartInOut;
  const [z0, z1] = spec.zoom ?? [0.82, 1];
  const [r0, r1] = spec.roll ?? [0, 0];

  return {
    hole,
    stage,

    apply(raw, target, viewport) {
      const t = ease(clamp(raw));

      // Closed end: the hole matches the letter the visitor is reading.
      // Open end: the hole's *inscribed* radius clears the viewport diagonal,
      // which is what actually makes the outgoing world disappear.
      const diag = Math.hypot(viewport.w, viewport.h);
      const closed = Math.max(spec.seed ?? target.box * 0.5, 8) / BASE;
      const open = (diag * 1.15) / (BASE * fill * 2);

      // Geometric, not linear: a camera closing half the remaining distance
      // each moment is what reads as steady travel through a doorway.
      const s = lerpExp(closed, Math.max(open, closed * 1.001), t);
      const z = lerpExp(z0 || 0.001, z1 || 0.001, t);

      const half = (s * BASE) / 2;
      hole.style.transform =
        `translate(${target.cx - half}px, ${target.cy - half}px) scale(${s})`;

      const k = z / s;
      const tx = (viewport.w * (1 - z) * 0.5 - target.cx + half) / s;
      const ty = (viewport.h * (1 - z) * 0.5 - target.cy + half) / s;
      stage.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`;

      // Roll rides on the shared world element, so the portal is responsible for
      // taking it back off again -- a stale rotation would tilt every act that
      // follows and expose the unpainted corners of their canvases.
      if (r0 !== r1) host.style.rotate = `${r0 + (r1 - r0) * t}deg`;

      const push = spec.push
        ? lerpExp(spec.push[0] || 0.001, spec.push[1] || 0.001, t)
        : 1;

      return {
        // Inscribed hole radius in screen pixels versus what it takes to cover.
        covered: s * BASE * fill * 2 >= diag,
        closed: s * BASE * fill * 2 < 2,
        push,
        scale: s,
      };
    },

    destroy() {
      hole.remove();
      if (r0 !== r1) host.style.removeProperty("rotate");
    },
  };
}
