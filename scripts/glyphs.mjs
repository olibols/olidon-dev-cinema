/**
 * Extracts real glyph outlines from Anybody for use as CSS clip-path apertures.
 *
 * The journey's signature transition flies the camera *into* a letter of the
 * name until that letter's shape is the whole screen. That only reads as
 * cinema if the aperture is the true outline of the glyph the visitor was
 * just looking at -- an approximated circle instantly breaks the illusion.
 *
 * woff2 is a compressed container opentype.js cannot parse, and opentype.js
 * ignores gvar deltas, so we decompress *and* pin the variable axes to a real
 * static master first. Two cuts get sampled: a heavy one for the wordmark's
 * drawn outline, and an open one whose dilated counters make generous portals.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import opentype from "opentype.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const cache = resolve(root, "node_modules/.fontcache");

/** Glyphs the journey uses as portals, plus every glyph in the wordmark. */
const WANTED = "olidn.ev";

/**
 * `mark` is the wordmark's drawn weight. `portal` is deliberately lighter and
 * wider: the camera flies through a counter, and a thin wide cut opens the
 * widest hole. The transition animates the live text from `mark` toward
 * `portal` as the push-in begins, so the letter dilates into its own doorway.
 */
const CUTS = {
  mark: { wght: 750, wdth: 105 },
  portal: { wght: 260, wdth: 132 },
};

function instanced({ wght, wdth }) {
  if (!existsSync(cache)) mkdirSync(cache, { recursive: true });
  const sfnt = resolve(cache, "anybody-var.ttf");
  if (!existsSync(sfnt)) {
    execFileSync(process.execPath, [
      resolve(here, "decompress.mjs"),
      resolve(root, "public/fonts/anybody.woff2"),
      sfnt,
    ], { stdio: "inherit" });
  }
  const out = resolve(cache, `anybody-${wght}-${wdth}.ttf`);
  if (!existsSync(out)) {
    execFileSync("python", [resolve(here, "instance.py"), sfnt, out, String(wght), String(wdth)], {
      stdio: "inherit",
    });
  }
  return opentype.parse(readFileSync(out).buffer.slice(0));
}

const fonts = Object.fromEntries(
  Object.entries(CUTS).map(([name, axes]) => [name, instanced(axes)]),
);
let font = fonts.mark;

/**
 * Splits a glyph into subpaths and returns both the full outline and the
 * *aperture*: the counter (enclosed hole) the camera actually flies through.
 * Each is emitted normalised to its own bounding box, plus where that box sits
 * inside the glyph, so the engine can anchor a portal on the exact hole the
 * visitor is looking at.
 */
function pathFor(char) {
  const glyph = font.charToGlyph(char);
  const em = font.unitsPerEm;
  const raw = glyph.getPath(0, 0, em);

  // Break the command stream into subpaths at each moveto.
  const subs = [];
  for (const c of raw.commands) {
    if (c.type === "M") subs.push([c]);
    else if (subs.length) subs[subs.length - 1].push(c);
  }

  const measure = (cmds) => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity, area = 0;
    let px = 0, py = 0, sx = 0, sy = 0;
    const pt = (x, y) => {
      x1 = Math.min(x1, x); y1 = Math.min(y1, y);
      x2 = Math.max(x2, x); y2 = Math.max(y2, y);
    };
    for (const c of cmds) {
      if (c.type === "M") { px = sx = c.x; py = sy = c.y; pt(c.x, c.y); continue; }
      if (c.type === "Z") { area += px * sy - sx * py; px = sx; py = sy; continue; }
      if (c.type === "C") { pt(c.x1, c.y1); pt(c.x2, c.y2); }
      if (c.type === "Q") pt(c.x1, c.y1);
      pt(c.x, c.y);
      area += px * c.y - c.x * py;
      px = c.x; py = c.y;
    }
    return { x1, y1, x2, y2, area: area / 2 };
  };

  const fmt = (n) => Number(n.toFixed(5));

  /** Emit `cmds` normalised so `box` maps to a 0..1 square (aspect preserved). */
  const emit = (cmds, box) => {
    const w = box.x2 - box.x1;
    const h = box.y2 - box.y1;
    const s = Math.max(w, h);
    const out = [];
    const tx = (x) => fmt((x - box.x1) / s);
    // getPath already emits y-down screen space (baseline 0, glyph body
    // negative), so it needs translating into the box, never flipping.
    const ty = (y) => fmt((y - box.y1) / s);
    for (const c of cmds) {
      if (c.type === "M") out.push(`M${tx(c.x)} ${ty(c.y)}`);
      else if (c.type === "L") out.push(`L${tx(c.x)} ${ty(c.y)}`);
      else if (c.type === "C")
        out.push(`C${tx(c.x1)} ${ty(c.y1)} ${tx(c.x2)} ${ty(c.y2)} ${tx(c.x)} ${ty(c.y)}`);
      else if (c.type === "Q") out.push(`Q${tx(c.x1)} ${ty(c.y1)} ${tx(c.x)} ${ty(c.y)}`);
      else if (c.type === "Z") out.push("Z");
    }
    return { d: out.join(""), width: fmt(w / s), height: fmt(h / s) };
  };

  const measured = subs.map((cmds) => ({ cmds, box: measure(cmds) }));
  const glyphBox = measured.reduce(
    (a, m) => ({
      x1: Math.min(a.x1, m.box.x1), y1: Math.min(a.y1, m.box.y1),
      x2: Math.max(a.x2, m.box.x2), y2: Math.max(a.y2, m.box.y2),
    }),
    { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity },
  );

  // Winding sign is unreliable across this font's contours, so detect counters
  // geometrically: a subpath whose box sits strictly inside the largest one.
  const bySize = [...measured].sort(
    (a, b) => (b.box.x2 - b.box.x1) * (b.box.y2 - b.box.y1)
            - (a.box.x2 - a.box.x1) * (a.box.y2 - a.box.y1),
  );
  const shell = bySize[0];
  // Edge-touching counters are legitimate (an `e`'s eye reaches the cap line),
  // so require containment within a tolerance plus a real size reduction.
  const tol = (shell.box.x2 - shell.box.x1) * 0.02;
  const inside = (m) =>
    m !== shell
    && m.box.x1 >= shell.box.x1 - tol && m.box.x2 <= shell.box.x2 + tol
    && m.box.y1 >= shell.box.y1 - tol && m.box.y2 <= shell.box.y2 + tol
    && (m.box.x2 - m.box.x1) < (shell.box.x2 - shell.box.x1) * 0.9;
  const counter = bySize.find(inside);

  const gw = glyphBox.x2 - glyphBox.x1;
  const gh = glyphBox.y2 - glyphBox.y1;
  const gs = Math.max(gw, gh);

  // A glyph with a counter offers a true doorway: the camera flies through the
  // hole. One without (a stem-and-bowl `d`, a period) is its own portal, and the
  // whole letter -- every contour -- becomes the shape the world collapses into.
  const portalCmds = counter ? counter.cmds : measured.flatMap((m) => m.cmds);
  const portalBox = counter ? counter.box : glyphBox;

  return {
    /** Every contour, normalised to the glyph box. Draws the letter. */
    glyph: emit(measured.flatMap((m) => m.cmds), glyphBox),
    aperture: {
      ...emit(portalCmds, portalBox),
      /** Portal centre as a fraction of the glyph box, origin top-left. */
      cx: fmt(((portalBox.x1 + portalBox.x2) / 2 - glyphBox.x1) / gs),
      cy: fmt(((portalBox.y1 + portalBox.y2) / 2 - glyphBox.y1) / gs),
      /** Portal's larger dimension relative to the glyph box. */
      scale: fmt(Math.max(portalBox.x2 - portalBox.x1, portalBox.y2 - portalBox.y1) / gs),
      hollow: Boolean(counter),
    },
    box: { width: fmt(gw / gs), height: fmt(gh / gs) },
    advance: fmt(glyph.advanceWidth / em),
  };
}

const out = { cuts: CUTS, mark: {}, portal: {} };
for (const cut of Object.keys(CUTS)) {
  font = fonts[cut];
  for (const ch of WANTED) {
    if (out[cut][ch]) continue;
    out[cut][ch] = pathFor(ch);
  }
}

const dest = resolve(root, "src/engine/glyphs.json");
writeFileSync(dest, `${JSON.stringify(out, null, 2)}\n`);
console.log(
  `wrote ${Object.keys(out.mark).length} glyphs x ${Object.keys(CUTS).length} cuts -> ${dest}`,
);
