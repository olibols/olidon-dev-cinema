# olidon.dev

A single page. One continuous camera move through seven worlds, stitched together
by the letters of a name.

There is nothing for sale here and nothing to click. The name is the subject, the
scroll is the shutter, and the letters are the doors between one world and the
next.

## The journey

| # | Act | What happens |
|---|-----|--------------|
| 1 | **neon** | A wet canyon of signage at night. Rain that never lands. |
| 2 | **locomotive** | 1890. Iron and soot. Something enormous passes very close. |
| 3 | **market** | The fire box becomes one green candle. Then a chart. Then the chart dumps. |
| 4 | **inferno** | The floor gives way, and the floor was always molten. |
| 5 | **meridian** | Cold white light. A body reduced to a light trail and a number. |
| 6 | **plate** | An engraved coast, drawn by someone who did not come back. |
| 7 | **rest** | A dark room, a projector beam, and the name holding still. |

## How the cuts work

Two grammars carry the whole page.

**The letter portal.** The camera flies through the counter of a letter of
`olidon.dev` — the hole in the first `o`, then the second, then the rectangle of
the period — and the next world is already playing on the other side. The
aperture is the *true outline* of the glyph, extracted from the font rather than
approximated, because an almost-round `o` breaks the illusion instantly.

`scripts/glyphs.mjs` pins Anybody's variable axes to two static masters and
extracts both. A heavy cut, `mark`, is the wordmark's drawn weight. A thin wide
cut, `portal`, has counters nearly twice as open. Transitions animate the live
wordmark from one toward the other, so the letter physically **dilates into the
doorway the camera is about to enter**.

The growth itself is a pure `transform` on a fixed-size square carrying an
`objectBoundingBox` clip path, with the world inside counter-transformed to stay
pinned to the screen. The algebra is derived in `src/engine/aperture.ts`. Nothing
re-rasterises; a hole can travel from thirty pixels to eight thousand at refresh
rate.

**The match cut.** Two acts independently place the same shape at the same screen
position and size, and the edit lands on the shape rather than on the frame. A
locomotive's fire box becomes a green candlestick; a collapsing chart's floor
becomes the mouth of a pit. The agreement is declared in `src/anchors.ts`, in
viewport fractions, so it survives any viewport.

## Design notes

**One family, one width axis.** Anybody appears in all seven acts and is the only
thing that does. It was chosen for its width axis (50%–150%): the name can be
squeezed to a neon vertical and stretched to a race-track banner without changing
typeface. The name morphing while remaining the same name is the whole argument.
Martian Mono appears only where a world literally *is* an instrument, and Faustina
only on the engraved plate.

**Seven palettes, one projection.** Each act commits hard to its own colour
strategy — the contrast between them is the drama. What unifies them is a single
grain plate and vignette applied over everything, and one phosphor green that
recurs as a fire box, as a rising market, and as the last thing to leave the
screen.

**Interpolation.** Camera distance, focal length and portal scale interpolate
*geometrically*, never linearly (`lerpExp`); a linear zoom lurches then crawls.
Cuts land on `expo` and `quint` curves, which carry most of their change early and
read as released rather than dragged.

**Only two acts are ever alive.** Acts are mounted on demand and detached — not
merely hidden — when the playhead leaves them, so a hidden world costs nothing to
composite and its canvases stop being painted. The pixel budget also adapts: a
sustained slow frame lowers detail before the visitor reads it as stutter.

**Reduced motion.** A page whose entire substance is camera movement cannot honour
the preference by deleting the movement, because nothing would remain. It becomes
a different artefact instead: seven stills, each painted once at its most
characteristic moment, with the name and one line of copy. A contact sheet rather
than a film.

## Running it

```sh
npm install
npm run dev
npm run build
```

Regenerating the glyph geometry needs Python with `fonttools` (opentype.js cannot
apply `gvar` deltas, so the variable font must be instanced first):

```sh
pip install fonttools brotli
npm run glyphs
```

## Layout

```
src/
  main.ts            boot: scroll track, grain plate, progress
  score.ts           the order of the worlds and how each hands over
  anchors.ts         shared screen anchors for match cuts
  engine/
    journey.ts       the scroll clock, act windowing, the cutting room
    aperture.ts      the letter portal and its transform algebra
    wordmark.ts      the name, and its per-letter screen geometry
    glyphs.ts        extracted outlines and clip-path installation
    ease.ts          interpolation kit
    types.ts         the act contract
  acts/              seven self-contained worlds
scripts/
  glyphs.mjs         extracts glyph outlines from Anybody
  instance.py        pins the variable axes to a static master
```

Fonts are self-hosted, latin-subset, variable. No third-party requests.
