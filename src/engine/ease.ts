/**
 * Interpolation kit.
 *
 * Two ideas do most of the work here. First, camera travel is *exponential*:
 * doubling distance twice reads as one steady push, so zoom interpolates in log
 * space (`lerpExp`) and never in linear space. Second, cuts should never land on
 * a linear ramp -- `expo` and `quint` carry almost all their change early, which
 * is what makes a reveal feel released rather than dragged.
 */

export const clamp = (v: number, lo = 0, hi = 1): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Fractional position of `v` between `a` and `b`, clamped. */
export const norm = (v: number, a: number, b: number): number =>
  a === b ? 0 : clamp((v - a) / (b - a));

/** Remap `v` from one range to another with optional easing. */
export const remap = (
  v: number,
  inLo: number,
  inHi: number,
  outLo: number,
  outHi: number,
  ease: Ease = (t) => t,
): number => lerp(outLo, outHi, ease(norm(v, inLo, inHi)));

/**
 * Geometric interpolation. Camera distance, focal length and portal scale all
 * change multiplicatively; interpolating them linearly makes the move lurch
 * fast then crawl. Both endpoints must be positive.
 */
export const lerpExp = (a: number, b: number, t: number): number =>
  a * Math.pow(b / a, t);

/** Frame-rate independent exponential approach. `rate` is per second. */
export const damp = (current: number, target: number, rate: number, dt: number): number =>
  target + (current - target) * Math.exp(-rate * dt);

export type Ease = (t: number) => number;

export const linear: Ease = (t) => t;

export const quadOut: Ease = (t) => 1 - (1 - t) * (1 - t);
export const cubicOut: Ease = (t) => 1 - Math.pow(1 - t, 3);
export const quartOut: Ease = (t) => 1 - Math.pow(1 - t, 4);
export const quintOut: Ease = (t) => 1 - Math.pow(1 - t, 5);
export const expoOut: Ease = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

export const quadIn: Ease = (t) => t * t;
export const cubicIn: Ease = (t) => t * t * t;
export const quartIn: Ease = (t) => t * t * t * t;
export const expoIn: Ease = (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10));

export const cubicInOut: Ease = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const quartInOut: Ease = (t) =>
  t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
export const expoInOut: Ease = (t) =>
  t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5
    ? Math.pow(2, 20 * t - 10) / 2
    : (2 - Math.pow(2, -20 * t + 10)) / 2;

/** Smoothstep and its flatter sibling. Good for masks and opacity, never zoom. */
export const smooth: Ease = (t) => t * t * (3 - 2 * t);
export const smoother: Ease = (t) => t * t * t * (t * (6 * t - 15) + 10);

/**
 * Anticipation without bounce: settles from slightly beyond the target once.
 * Overshoot is capped low on purpose -- this is a camera, not a spring toy.
 */
export const settle = (overshoot = 1.06): Ease => (t) => {
  const s = overshoot;
  const u = 1 - t;
  return 1 - u * u * (1 + (s - 1) * 3 * t);
};

/** Ease that holds still, then moves. Used to stagger without a timer. */
export const delay = (start: number, ease: Ease = quartOut): Ease => (t) =>
  ease(norm(t, start, 1));

/** Runs `ease` over the first `portion` of the window, then holds at 1. */
export const front = (portion: number, ease: Ease = quartOut): Ease => (t) =>
  ease(norm(t, 0, portion));

/** A ramp up and back down: 0 at both ends, 1 in the middle. */
export const arc = (ease: Ease = smooth): Ease => (t) =>
  ease(1 - Math.abs(t * 2 - 1));

/**
 * Deterministic value noise in 1D, continuous and smooth. Cheap idle motion
 * (flicker, sway, handheld camera drift) without allocating a generator.
 */
export const noise1 = (x: number, seed = 0): number => {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number): number => {
    let k = (n * 374761393 + seed * 668265263) | 0;
    k = (k ^ (k >>> 13)) * 1274126177;
    return ((k ^ (k >>> 16)) & 0xffff) / 0x8000 - 1;
  };
  return lerp(h(i), h(i + 1), smooth(f));
};

/** Sum of octaves of `noise1`. `oct` above 4 is rarely worth the cost. */
export const fbm1 = (x: number, oct = 3, seed = 0): number => {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm_ = 0;
  for (let i = 0; i < oct; i++) {
    sum += noise1(x * freq, seed + i * 97) * amp;
    norm_ += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm_;
};

/** Mulberry32. Seeded, fast, good enough for scene layout. */
export const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Hash a string to a stable 32-bit seed, so act ids seed their own worlds. */
export const seedOf = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};
