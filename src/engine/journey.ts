/**
 * The clock and the cutting room.
 *
 * Everything on the page is a function of one scalar: how far down the document
 * the visitor has travelled. That scalar is laid out as a strip of spans -- an
 * act, a transition, an act, a transition -- and only the spans touching the
 * playhead are alive. Seven worlds exist in the score; at most two are ever
 * mounted, painting, and composited, which is what keeps a page this dense at
 * refresh rate.
 *
 * Transitions are first-class citizens with their own scroll weight, not
 * crossfades bolted onto the ends of acts. That is why a portal can be given
 * three times the travel of the cut that follows it: pacing is authored, and the
 * whole score reads as one edit rather than a queue of sections.
 */
import Lenis from "lenis";
import { clamp, damp, norm, rng, seedOf } from "./ease";
import { createPortal, type Portal, type PortalSpec } from "./aperture";
import { blendMark, NAME, Wordmark } from "./wordmark";
import type { Act, ActContext, ActHandle, Frame, MarkStyle } from "./types";

/** How act `i` hands the camera to act `i+1`. */
export type Transition =
  | ({ kind: "portal"; weight: number } & PortalSpec)
  /**
   * A match cut. Both worlds paint over the same span and the outgoing one
   * dissolves; continuity is the acts' own responsibility, achieved by aiming
   * at a shared anchor rather than by anything the engine does. This is how a
   * locomotive's fire box becomes a green candle without the camera blinking.
   */
  | { kind: "cut"; weight: number; hold?: number }
  /** No optical change at all: the same world, the camera simply keeps moving. */
  | { kind: "through"; weight: number };

export interface Beat {
  act: Act;
  /** Transition that follows this act. Omitted on the last act. */
  out?: Transition;
}

interface Span {
  kind: "act" | "transition";
  index: number;
  start: number;
  end: number;
}

interface Mounted {
  act: Act;
  layer: HTMLElement;
  handle: ActHandle | null;
  awake: boolean;
  /** Where the layer belongs when no portal has claimed it. */
  home: HTMLElement;
}

const REDUCED = "(prefers-reduced-motion: reduce)";

export class Journey {
  private readonly root: HTMLElement;
  private readonly world: HTMLElement;
  private readonly defs: SVGDefsElement;
  private readonly mark: Wordmark;
  private readonly chapter: HTMLElement;
  private readonly beats: Beat[];
  private readonly spans: Span[] = [];
  private readonly mounts: Mounted[] = [];
  private readonly portals = new Map<number, Portal>();

  private lenis: Lenis | null = null;
  private total = 0;
  private playhead = 0;
  private velocity = 0;
  private smoothVelocity = 0;
  private last = 0;
  private started = 0;
  private raf = 0;
  private dpr = 1;
  private w = 0;
  private h = 0;
  private still = false;
  private frameCost = 16;

  constructor(host: HTMLElement, beats: Beat[]) {
    this.beats = beats;
    this.still = window.matchMedia(REDUCED).matches;

    this.root = document.createElement("div");
    this.root.className = "journey";

    this.world = document.createElement("div");
    this.world.className = "world";
    this.root.appendChild(this.world);

    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "defs");
    svg.setAttribute("aria-hidden", "true");
    this.defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    svg.appendChild(this.defs);
    this.root.appendChild(svg);

    const overlay = document.createElement("div");
    overlay.className = "overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `<div class="grain"></div><div class="vignette"></div>`;
    this.root.appendChild(overlay);

    this.chapter = document.createElement("p");
    this.chapter.className = "chapter";
    this.chapter.setAttribute("aria-live", "off");
    this.root.appendChild(this.chapter);

    this.mark = new Wordmark(this.root);

    host.appendChild(this.root);

    // Lay the strip out. Act spans and transition spans alternate, each taking
    // scroll distance in proportion to its authored weight.
    let cursor = 0;
    beats.forEach((beat, i) => {
      this.spans.push({ kind: "act", index: i, start: cursor, end: cursor + beat.act.weight });
      cursor += beat.act.weight;
      if (beat.out) {
        this.spans.push({ kind: "transition", index: i, start: cursor, end: cursor + beat.out.weight });
        cursor += beat.out.weight;
      }
    });
    this.total = cursor;

    for (const beat of beats) {
      const layer = document.createElement("div");
      layer.className = "layer";
      layer.dataset.act = beat.act.id;
      layer.style.setProperty("--ground", beat.act.ground);
      this.mounts.push({ act: beat.act, layer, handle: null, awake: false, home: this.world });
    }
  }

  /** True when the journey has become a contact sheet rather than a film. */
  get reduced(): boolean {
    return this.still;
  }

  /**
   * Scroll distance the score needs, in viewport heights. The contact sheet
   * needs none of it: its height is its own stacked content, and carrying the
   * film's track would leave the visitor scrolling through thousands of empty
   * pixels after the last still.
   */
  get scrollHeight(): number {
    return this.still ? 0 : this.total;
  }

  start(): void {
    this.measure();
    window.addEventListener("resize", this.onResize, { passive: true });
    window.matchMedia(REDUCED).addEventListener("change", (e) => {
      this.still = e.matches;
      this.root.classList.toggle("is-still", this.still);
    });
    this.root.classList.toggle("is-still", this.still);

    if (this.still) {
      // A page built entirely from camera moves cannot honour a motion
      // preference by simply removing the motion; there would be nothing left.
      // Instead every act is mounted at its most characteristic moment and laid
      // out as a plain stack the visitor reads at their own pace.
      this.mountStill();
      return;
    }

    this.lenis = new Lenis({
      // Long, heavy smoothing: this is a dolly on rails, not a scroll wheel.
      duration: 1.15,
      easing: (t) => 1 - Math.pow(1 - t, 4),
      wheelMultiplier: 0.9,
      touchMultiplier: 1.6,
      syncTouch: true,
    });

    this.started = performance.now();
    this.last = this.started;
    this.raf = requestAnimationFrame(this.tick);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    this.lenis?.destroy();
    for (const m of this.mounts) m.handle?.destroy?.();
    for (const p of this.portals.values()) p.destroy();
    this.root.remove();
  }

  private onResize = (): void => {
    this.measure();
    this.mark.invalidate();
    for (const m of this.mounts) {
      if (m.handle) m.handle.resize?.(this.w, this.h, this.dpr);
    }
  };

  private measure(): void {
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    // Detail is capped by pixel budget rather than by device claim: a 3x phone
    // painting fire and rain at native density is a slideshow.
    const budget = this.w * this.h > 2_200_000 ? 1.5 : 2;
    this.dpr = Math.min(window.devicePixelRatio || 1, budget);
  }

  private tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min((now - this.last) / 1000, 1 / 20);
    this.last = now;
    this.lenis?.raf(now);

    // Adaptive detail: sustained slow frames pull the pixel budget down before
    // the visitor perceives it as stutter rather than as softness.
    this.frameCost = damp(this.frameCost, (now - this.started) > 500 ? dt * 1000 : 16, 4, dt);
    if (this.frameCost > 26 && this.dpr > 1) {
      this.dpr = Math.max(1, this.dpr - 0.25);
      for (const m of this.mounts) m.handle?.resize?.(this.w, this.h, this.dpr);
    }

    const max = Math.max(1, document.documentElement.scrollHeight - this.h);
    const progress = clamp((this.lenis?.scroll ?? window.scrollY) / max);
    const next = progress * this.total;
    this.velocity = dt > 0 ? (next - this.playhead) / dt : 0;
    this.smoothVelocity = damp(this.smoothVelocity, this.velocity, 9, dt);
    this.playhead = next;

    this.frame(now, dt);
  };

  private frame(now: number, dt: number): void {
    const span = this.spanAt(this.playhead);
    const time = (now - this.started) / 1000;
    const base: Omit<Frame, "p"> = {
      time,
      dt,
      velocity: this.smoothVelocity,
      dpr: this.dpr,
      width: this.w,
      height: this.h,
      still: false,
    };

    if (span.kind === "act") {
      this.playAct(span, base);
    } else {
      this.playTransition(span, base);
    }
  }

  /** A single world holds the camera. Neighbours are asleep and hidden. */
  private playAct(span: Span, base: Omit<Frame, "p">): void {
    const i = span.index;
    // No portal may survive into an act span: a portal that outlived its
    // transition would still hold a layer inside its clip and keep the world
    // parented in the wrong place.
    this.releasePortals(-1);
    this.setLive([i]);

    const p = norm(this.playhead, span.start, span.end);
    const mine = this.mounts[i];
    mine.layer.style.opacity = "1";
    mine.layer.style.removeProperty("transform");
    mine.layer.style.removeProperty("z-index");
    this.wake(i).render({ ...base, p });

    this.mark.visible = true;
    this.mark.style(this.beats[i].act.mark, { w: this.w, h: this.h });
    this.setChapter(i, p);
    this.root.style.setProperty("--ground", this.beats[i].act.ground);
  }

  /** Two worlds are on screen and the edit happens. */
  private playTransition(span: Span, base: Omit<Frame, "p">): void {
    const i = span.index;
    const j = Math.min(i + 1, this.mounts.length - 1);
    const trans = this.beats[i].out!;
    const t = norm(this.playhead, span.start, span.end);

    this.setLive([i, j]);
    // Acts keep drawing past their own window so a world is already in motion
    // when it is uncovered, and still settling when it is left behind.
    const from = this.wake(i);
    const to = this.wake(j);

    const a = this.mounts[i];
    const b = this.mounts[j];

    if (trans.kind === "portal") {
      // A discontinuous jump -- scroll restoration on reload, the End key, a
      // fling that skips frames -- can land on one boundary straight from
      // another without an act in between, which is the only place that would
      // otherwise have swept the previous portal up. Drop every sibling first
      // or its frozen, screen-filling hole stays parked over the journey.
      this.releasePortals(i);
      const portal = this.portal(i, trans);
      const insideIsNext = trans.inside === "next";
      const insideMount = insideIsNext ? b : a;
      const outsideMount = insideIsNext ? a : b;

      // Reparent once per boundary, not per frame.
      if (insideMount.layer.parentElement !== portal.stage) {
        portal.stage.appendChild(insideMount.layer);
      }
      if (outsideMount.layer.parentElement !== this.world) {
        this.world.appendChild(outsideMount.layer);
      }
      // The outgoing world must sit above the hole for the hole to cut through it.
      outsideMount.layer.style.zIndex = "1";

      // The name dilates into the doorway it is about to become: as the camera
      // commits, the wordmark's weight thins and its width opens toward the
      // `portal` cut the aperture was extracted from, so the counter the camera
      // enters is the counter the visitor watched widen. This must be written
      // *before* the anchor is measured, or the hole registers a frame behind
      // the glyph it belongs to.
      const open = Math.min(1, t * 1.6);
      const dilating: MarkStyle = {
        ...blendMark(this.beats[i].act.mark, this.beats[j].act.mark, t),
        weight: 750 - 490 * open,
        width: 105 + 27 * open,
        opacity: (1 - Math.pow(t, 1.4)) * this.beats[i].act.mark.opacity,
      };
      this.mark.visible = true;
      this.mark.style(dilating, { w: this.w, h: this.h });

      // Reading the letter's measured box rather than predicting it from advance
      // widths keeps the hole registered on the glyph even mid-animation.
      const anchor = this.mark.letter(trans.char, trans.nth ?? 0);
      const travel = insideIsNext ? t : 1 - t;
      const state = portal.apply(travel, anchor, { w: this.w, h: this.h });

      outsideMount.layer.style.opacity = state.covered ? "0" : "1";
      insideMount.layer.style.opacity = state.closed ? "0" : "1";
      outsideMount.layer.style.transform = trans.push ? `scale(${state.push})` : "";

      from.render({ ...base, p: 1 + t * 0.12 });
      to.render({ ...base, p: -0.12 + t * 0.12 });
    } else {
      this.releasePortals(-1);
      a.layer.style.zIndex = "1";
      b.layer.style.zIndex = "0";
      const hold = trans.kind === "cut" ? (trans.hold ?? 0.35) : 1;
      // A match cut dissolves late and fast: the eye is following a shape, and
      // a slow crossfade lets it notice the shape is two different objects.
      const fade = trans.kind === "cut" ? 1 - norm(t, hold, 1) : 1 - t;
      a.layer.style.opacity = `${fade}`;
      b.layer.style.opacity = "1";
      a.layer.style.removeProperty("transform");
      b.layer.style.removeProperty("transform");

      from.render({ ...base, p: 1 + t * 0.35 });
      to.render({ ...base, p: -0.35 + t * 0.35 });

      this.mark.visible = true;
      this.mark.style(
        blendMark(this.beats[i].act.mark, this.beats[j].act.mark, t),
        { w: this.w, h: this.h },
      );
    }

    this.setChapter(t < 0.5 ? i : j, t < 0.5 ? 1 : 0);
    this.root.style.setProperty(
      "--ground",
      t < 0.5 ? this.beats[i].act.ground : this.beats[j].act.ground,
    );
  }

  private setChapter(i: number, p: number): void {
    const act = this.beats[i].act;
    if (this.chapter.dataset.act !== act.id) {
      this.chapter.dataset.act = act.id;
      this.chapter.textContent = act.caption;
    }
    // Present at the head of an act, gone by the time the world has spoken.
    const show = Math.min(norm(p, 0.04, 0.16), 1 - norm(p, 0.34, 0.52));
    this.chapter.style.opacity = `${clamp(show)}`;
  }

  private spanAt(head: number): Span {
    const clamped = clamp(head, 0, this.total - 1e-6);
    for (const s of this.spans) {
      if (clamped >= s.start && clamped < s.end) return s;
    }
    return this.spans[this.spans.length - 1];
  }

  /** Mount on demand; a world is never built until the camera needs it. */
  private wake(i: number): ActHandle {
    const m = this.mounts[i];
    if (!m.handle) {
      const ctx: ActContext = {
        layer: m.layer,
        defs: this.defs,
        random: rng(seedOf(m.act.id)),
        width: this.w,
        height: this.h,
        dpr: this.dpr,
      };
      m.handle = m.act.mount(ctx);
    }
    if (!m.awake) {
      m.awake = true;
      m.handle.wake?.();
    }
    return m.handle;
  }

  private setLive(indices: number[]): void {
    for (let i = 0; i < this.mounts.length; i++) {
      const m = this.mounts[i];
      const live = indices.includes(i);
      if (live === m.layer.isConnected && live === m.awake) continue;
      if (live) {
        if (!m.layer.isConnected) m.home.appendChild(m.layer);
        m.layer.removeAttribute("hidden");
      } else {
        if (m.awake) {
          m.awake = false;
          m.handle?.sleep?.();
        }
        // Detached rather than merely transparent: a hidden layer must cost
        // nothing to composite, and its canvases must stop being painted.
        if (m.layer.isConnected) m.layer.remove();
      }
    }
  }

  private portal(i: number, spec: PortalSpec): Portal {
    let p = this.portals.get(i);
    if (!p) {
      p = createPortal(this.world, this.defs, spec);
      this.portals.set(i, p);
    }
    return p;
  }

  /** Drops every portal except `keep`, returning its layers to the flat stack. */
  private releasePortals(keep: number): void {
    for (const [i, p] of this.portals) {
      if (i === keep) continue;
      for (const m of this.mounts) {
        if (m.layer.parentElement === p.stage) {
          m.layer.style.removeProperty("z-index");
          m.layer.style.removeProperty("opacity");
          m.layer.style.removeProperty("transform");
          this.world.appendChild(m.layer);
        }
      }
      p.destroy();
      this.portals.delete(i);
    }
    // The roll lives on `.world`, which is also what portals are parented to.
    if (!this.portals.size) this.world.style.removeProperty("rotate");
  }

  /**
   * Reduced-motion build. Each act paints one still frame into its own section
   * and never paints again; the captions carry the narrative that the camera
   * would otherwise have told.
   */
  private mountStill(): void {
    this.root.classList.add("is-still");
    // The animated wordmark is a creature of the camera -- it is positioned per
    // act and interpolated between cuts, neither of which means anything on a
    // page. It goes, and a plain masthead takes its job, because a page about a
    // name that never states the name is not a smaller version of this site.
    this.mark.visible = false;
    this.chapter.remove();

    const head = document.createElement("header");
    head.className = "still-head";
    const h1 = document.createElement("h1");
    h1.textContent = NAME;
    const sub = document.createElement("p");
    sub.textContent =
      "Seven worlds, one continuous camera move, cut together through the " +
      "letters of a name. Shown here as stills.";
    head.append(h1, sub);
    this.world.appendChild(head);

    for (let i = 0; i < this.mounts.length; i++) {
      const m = this.mounts[i];
      const section = document.createElement("section");
      section.className = "still-act";
      section.style.setProperty("--ground", m.act.ground);

      const frame = document.createElement("div");
      frame.className = "still-frame";
      frame.appendChild(m.layer);
      section.appendChild(frame);

      const cap = document.createElement("div");
      cap.className = "still-copy";
      const h = document.createElement("h2");
      h.textContent = m.act.title;
      const p = document.createElement("p");
      p.textContent = m.act.caption;
      cap.append(h, p);
      section.appendChild(cap);

      this.world.appendChild(section);

      // The still is composed into a 16:9 box, not the viewport, so the act must
      // be told the box's real size or every scene would be laid out for the
      // wrong aspect and then stretched by CSS.
      const fw = Math.max(1, Math.round(frame.clientWidth));
      const fh = Math.max(1, Math.round(frame.clientHeight || fw * (9 / 16)));

      const handle = this.wake(i);
      handle.resize?.(fw, fh, this.dpr);
      // One frame, at the act's most characteristic moment, then never again.
      handle.render({
        p: 0.5,
        time: 0,
        dt: 0,
        velocity: 0,
        dpr: this.dpr,
        width: fw,
        height: fh,
        still: true,
      });
      handle.sleep?.();
      m.awake = false;
    }
  }
}
