/**
 * The score.
 *
 * The order of the worlds, how long each holds the camera, and how each one
 * hands it to the next. Everything narrative about this page lives in this file;
 * the acts only know how to paint.
 *
 * The arc is deliberate rather than a shuffle of styles. It runs cold, then hot,
 * then greedy, then punished, then absolved, then remembered, then still:
 *
 *   neon       rain, cyan, a city that never sleeps and never rests
 *   locomotive 1890, iron and soot, something enormous passing very close
 *   market     the fire box becomes one green candle -- the first lie
 *   inferno    the chart's floor gives way and the floor was always molten
 *   meridian   white light, cold air, a body running because it can
 *   plate      an engraved coast, drawn by someone who never came back
 *   rest       the name, finally holding still
 *
 * Transitions alternate between the two grammars this page is built on. A
 * *portal* flies the camera through a letter of the name, so the name is
 * literally the doorway between worlds. A *cut* is a match cut: two acts aim at
 * the same shape on screen and the edit happens on the shape, not on the frame.
 */
import type { Beat } from "./engine/journey";
import { expoInOut, quartInOut, quintOut } from "./engine/ease";

import { neon } from "./acts/neon";
import { locomotive } from "./acts/locomotive";
import { market } from "./acts/market";
import { inferno } from "./acts/inferno";
import { meridian } from "./acts/meridian";
import { plate } from "./acts/plate";
import { rest } from "./acts/rest";

/** Match-cut anchors live in their own module so acts can read them freely. */
export { FIREBOX, PIT } from "./anchors";

export const score: Beat[] = [
  {
    act: neon,
    // Fly through the first `o`. Its counter is the widest doorway in the name.
    out: { kind: "portal", weight: 1.7, char: "o", nth: 0, inside: "next", ease: expoInOut, zoom: [0.74, 1.04], push: [1, 2.35] },
  },
  {
    act: locomotive,
    // The fire box does not dissolve into the candle; it *is* the candle. Hold
    // the dissolve until very late so the eye has already accepted the shape.
    out: { kind: "cut", weight: 1.0, hold: 0.62 },
  },
  {
    act: market,
    // The chart's floor and the pit's mouth are the same aperture.
    out: { kind: "cut", weight: 0.9, hold: 0.5 },
  },
  {
    act: inferno,
    // Out of hell through the *second* `o`, so the visitor is never sent through
    // the same doorway twice. Rolls a few degrees to shed the vertigo.
    out: { kind: "portal", weight: 1.9, char: "o", nth: 1, inside: "next", ease: quartInOut, zoom: [0.68, 1.06], push: [1, 3.1], roll: [0, -6] },
  },
  {
    act: meridian,
    // Reversed: the white world collapses *into* the `d` of `.dev` while the
    // engraved plate is revealed behind it. The only inward-shrinking edit on
    // the page, and it lands where the name's second half begins.
    out: { kind: "portal", weight: 1.7, char: "d", nth: 1, shape: "letter", inside: "prev", ease: quintOut, zoom: [1, 0.86] },
  },
  {
    act: plate,
    // Through the period. Anybody draws it as a rectangle, which makes the last
    // doorway a hard-edged iris -- the most mechanical cut on the page, opening
    // onto the quietest world.
    out: { kind: "portal", weight: 1.5, char: ".", nth: 0, shape: "letter", inside: "next", ease: expoInOut, zoom: [0.6, 1], push: [1, 4.2] },
  },
  { act: rest },
];
