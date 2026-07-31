/**
 * The act contract.
 *
 * The page is one continuous camera move. An act is a self-contained visual
 * world that knows nothing about its neighbours: it is handed a full-viewport
 * layer and a local progress value, and it draws. Everything between acts --
 * layering, letter portals, the wordmark, grain, the scroll clock -- belongs to
 * the engine. That seam is what lets seven wildly different worlds be built
 * independently and still cut together as one shot.
 */

/** Wordmark treatment an act imposes while it holds the camera. */
export interface MarkStyle {
  /** Screen position of the wordmark's optical centre, as viewport fractions. */
  x: number;
  y: number;
  /** Cap height as a fraction of the viewport's smaller side. */
  size: number;
  /** Anybody's weight axis, 100..900. */
  weight: number;
  /** Anybody's width axis, 50..150. */
  width: number;
  /** Tracking in em. */
  tracking: number;
  /** Ink colour. Any CSS colour. */
  color: string;
  /** Optional glow/shadow, applied as a text-shadow. */
  shadow?: string;
  /** Blend mode against the act beneath. */
  blend?: string;
  /** 0..1 opacity. */
  opacity: number;
  /** Extra CSS class for act-specific flourishes (etching, chromatic split). */
  variant?: string;
}

/** Everything an act is told about the current frame. */
export interface Frame {
  /**
   * Local progress. 0 at the act's first frame, 1 at its last. Runs slightly
   * outside that range during the overlap with neighbours, so acts can pre-roll
   * and settle rather than snapping into existence.
   */
  p: number;
  /** Seconds since the page started. Use for idle motion that must not freeze. */
  time: number;
  /** Seconds since the previous frame, clamped. */
  dt: number;
  /** Signed scroll velocity in viewport heights per second. Drives shake, drift, smear. */
  velocity: number;
  /** Device pixel ratio already clamped to the performance budget. */
  dpr: number;
  /** Layer size in CSS pixels. */
  width: number;
  height: number;
  /** True when the visitor asked for reduced motion. Hold a still frame. */
  still: boolean;
}

/** A live act instance. */
export interface ActHandle {
  /** Draw one frame. Called only while the act is inside the live window. */
  render(frame: Frame): void;
  /** Layer entered the live window. Start canvases, timers, expensive work. */
  wake?(): void;
  /** Layer left the live window. Stop everything; the layer is hidden. */
  sleep?(): void;
  /** Viewport changed. Resize buffers. */
  resize?(width: number, height: number, dpr: number): void;
  /** Tear down for good. */
  destroy?(): void;
}

/** What an act needs at construction time. */
export interface ActContext {
  /** The act's own full-viewport layer. Append freely; it is yours. */
  layer: HTMLElement;
  /** Shared <defs> for clip paths, filters, gradients. Namespace your ids. */
  defs: SVGDefsElement;
  /** Deterministic RNG seeded per act, so the world is stable across reloads. */
  random(): number;
  /** Initial layer size. */
  width: number;
  height: number;
  dpr: number;
}

/** An act definition, registered in the score. */
export interface Act {
  id: string;
  /** Human-readable title, used for the section landmark and reduced-motion view. */
  title: string;
  /** One line of voice for this world. Shown in the reduced-motion fallback. */
  caption: string;
  /**
   * Scroll weight. Acts are laid out in score order; an act with weight 2
   * occupies twice the scroll distance of one with weight 1.
   */
  weight: number;
  /** Wordmark treatment while this act holds the camera. */
  mark: MarkStyle;
  /** Background colour behind the act, used for overscroll and first paint. */
  ground: string;
  mount(ctx: ActContext): ActHandle;
}
