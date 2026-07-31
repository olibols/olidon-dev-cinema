/**
 * Boot.
 *
 * Sets the scroll track from the score's own length, hands the stage to the
 * engine, and wires the two pieces of real interface. Nothing here decides
 * anything narrative -- that is `score.ts` -- and nothing here draws.
 */
import "./styles/base.css";
import { Journey } from "./engine/journey";
import { score } from "./score";
import { NAME } from "./engine/wordmark";

const host = document.getElementById("stage");
const track = document.getElementById("track");
if (!host || !track) throw new Error("stage or track missing from document");

/* A film has to start at the first frame. Left to itself the browser restores
   the previous scroll offset on reload, which would open the page halfway
   through a cut -- mid-portal, with two worlds composited and no context for
   either. Take the wheel before the track exists, so there is nowhere to
   restore to. */
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
scrollTo(0, 0);

const journey = new Journey(host, score);

// The document's height *is* the score's pacing. Reading it from the sum of act
// and transition weights means retiming the film is a one-number edit in the
// score and never a magic value in CSS.
track.style.setProperty("--track-height", `${journey.scrollHeight * 100}vh`);

/* Film grain, generated once rather than shipped as an image. A tiled canvas of
   monochrome noise costs a few kilobytes of nothing and avoids a network
   round-trip for a texture the eye only reads as a suggestion of emulsion. */
function grainPlate(size = 180): string {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return "none";
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 118 + Math.random() * 76;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return `url("${c.toDataURL("image/png")}")`;
}
document.documentElement.style.setProperty("--grain-src", grainPlate());

journey.start();

/* The shell: a hint while the visitor has not moved, and a hairline that says
   how far through the journey they are. Both are instruments for reading a
   camera move, so the contact sheet -- which has no camera and is read like a
   page -- gets neither. */
if (!journey.reduced) {
  const shell = document.createElement("div");
  shell.className = "shell";
  shell.innerHTML = `
    <p class="scroll-hint" aria-hidden="true">scroll</p>
    <div class="progress" role="progressbar" aria-label="Journey progress"
         aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>`;
  document.body.appendChild(shell);

  const hint = shell.querySelector<HTMLElement>(".scroll-hint")!;
  const bar = shell.querySelector<HTMLElement>(".progress")!;

  let moved = false;
  addEventListener(
    "scroll",
    () => {
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      const pct = Math.min(100, (scrollY / max) * 100);
      bar.style.setProperty("--progress", `${pct}%`);
      bar.setAttribute("aria-valuenow", pct.toFixed(0));
      if (!moved && scrollY > innerHeight * 0.12) {
        moved = true;
        hint.dataset.gone = "true";
      }
    },
    { passive: true },
  );
}

document.title = `${NAME}`;
