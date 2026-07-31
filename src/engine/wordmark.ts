/**
 * The name.
 *
 * There is no product here, so the wordmark is the protagonist rather than a
 * logo parked in a corner. It persists across every act and is restyled by each
 * one -- position, size, weight, width, tracking, colour, blend -- and those
 * properties interpolate across cuts, so the name visibly changes character as
 * the journey moves without ever leaving the screen.
 *
 * It also publishes geometry. A portal has to open on the *actual* counter of
 * the *actual* `o` the visitor is looking at, so each letter is its own element
 * and reports its measured screen box. Measure, never predict: the width axis is
 * animating, so advance widths from the font file would drift.
 */
import { lerp } from "./ease";
import type { MarkStyle } from "./types";

export const NAME = "olidon.dev";

export interface LetterBox {
  char: string;
  /** Screen-space centre of the letter's em box, CSS pixels. */
  cx: number;
  cy: number;
  /** Size of the letter's em box on screen, CSS pixels. */
  box: number;
}

export class Wordmark {
  readonly root: HTMLElement;
  private readonly letters: HTMLElement[] = [];
  private readonly boxes: LetterBox[] = [];
  private dirty = true;

  constructor(host: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "wordmark";
    // The name is real, selectable text with a real accessible role; the
    // per-letter spans exist for geometry and must not fragment it for a
    // screen reader.
    this.root.setAttribute("role", "heading");
    this.root.setAttribute("aria-level", "1");
    this.root.setAttribute("aria-label", NAME);

    for (const ch of NAME) {
      const span = document.createElement("span");
      span.className = "wordmark-letter";
      span.textContent = ch;
      span.setAttribute("aria-hidden", "true");
      this.root.appendChild(span);
      this.letters.push(span);
      this.boxes.push({ char: ch, cx: 0, cy: 0, box: 0 });
    }

    host.appendChild(this.root);
  }

  /** Applies a blended style. Called once per frame with the interpolated cut. */
  style(s: MarkStyle, viewport: { w: number; h: number }): void {
    const r = this.root.style;
    const min = Math.min(viewport.w, viewport.h);
    r.setProperty("--mark-size", `${s.size * min}px`);
    r.setProperty("--mark-wght", `${s.weight}`);
    r.setProperty("--mark-wdth", `${s.width}`);
    r.setProperty("--mark-track", `${s.tracking}em`);
    r.color = s.color;
    r.opacity = `${s.opacity}`;
    r.textShadow = s.shadow ?? "none";
    r.mixBlendMode = s.blend ?? "normal";
    r.transform = `translate(${s.x * viewport.w}px, ${s.y * viewport.h}px) translate(-50%, -50%)`;
    if (this.root.dataset.variant !== (s.variant ?? "")) {
      this.root.dataset.variant = s.variant ?? "";
    }
    this.dirty = true;
  }

  /**
   * Screen geometry of one letter. `nth` disambiguates repeats -- `olidon.dev`
   * has two `o`s and two `d`s, and the journey uses specific ones.
   */
  letter(char: string, nth = 0): LetterBox {
    this.measure();
    let seen = 0;
    for (const b of this.boxes) {
      if (b.char === char && seen++ === nth) return b;
    }
    return this.boxes[0];
  }

  /** Geometry by index into `NAME`. */
  at(index: number): LetterBox {
    this.measure();
    return this.boxes[Math.max(0, Math.min(index, this.boxes.length - 1))];
  }

  /**
   * Hides the name without unmounting it. During a portal the wordmark is often
   * the thing being flown into, and the act inside the hole draws its own.
   */
  set visible(v: boolean) {
    this.root.style.visibility = v ? "visible" : "hidden";
  }

  invalidate(): void {
    this.dirty = true;
  }

  private measure(): void {
    if (!this.dirty) return;
    this.dirty = false;
    // One forced layout read per frame at most, and only when something asked
    // for geometry. Portals ask; most frames do not.
    for (let i = 0; i < this.letters.length; i++) {
      const rect = this.letters[i].getBoundingClientRect();
      const b = this.boxes[i];
      b.cx = rect.left + rect.width / 2;
      b.cy = rect.top + rect.height / 2;
      b.box = Math.max(rect.width, rect.height);
    }
  }
}

/** Blends two act treatments. Colours cross-fade via a layered text-shadow. */
export function blendMark(a: MarkStyle, b: MarkStyle, t: number): MarkStyle {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    size: lerp(a.size, b.size, t),
    weight: lerp(a.weight, b.weight, t),
    width: lerp(a.width, b.width, t),
    tracking: lerp(a.tracking, b.tracking, t),
    opacity: lerp(a.opacity, b.opacity, t),
    // Colour interpolation in a perceptual space, so a cyan-to-ember crossing
    // does not pass through mud. `color-mix` does this in the compositor.
    color: t <= 0 ? a.color : t >= 1 ? b.color
      : `color-mix(in oklab, ${b.color} ${(t * 100).toFixed(2)}%, ${a.color})`,
    shadow: t < 0.5 ? a.shadow : b.shadow,
    blend: t < 0.5 ? a.blend : b.blend,
    variant: t < 0.5 ? a.variant : b.variant,
  };
}
