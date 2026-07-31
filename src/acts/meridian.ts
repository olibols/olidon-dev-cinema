/**
 * MERIDIAN -- act 5 of 7.
 *
 * The page's tonal release. After inferno's heat, weight and noise, this is
 * cold white air, weightlessness, and clinical speed. A futurist marathon in
 * high-key white, built from long-exposure light trails and Swiss sports timing
 * graphics.
 *
 * Visual principles:
 *   - Near-white, very slightly cool void with subtle luminance gradient.
 *   - Runners are not drawn as human figures -- they are parametric light
 *     trails (tapered dark polylines) and live precision timing data.
 *   - Trail exposure stretches with scroll velocity (`frame.velocity`).
 *   - Cold accent `oklch(0.62 0.19 235)` used ONLY on the leader and pace line crossings.
 *   - Center of frame is kept clean so the dark, wide wordmark reads sharply.
 *   - Consolidates toward center at p > 0.8 for letter 'd' portal collapse.
 */
import { clamp, lerp, lerpExp, norm, smooth, smoother } from "../engine/ease";
import type { Act, ActContext, ActHandle, Frame } from "../engine/types";

/** Precomputed parametric runner state. Laid out once at mount. */
interface Runner {
  lane: number;
  baseYFrac: number;
  speed: number;
  phase: number;
  ampFrac: number;
  freq: number;
  code: string;
  bib: string;
  name: string;
  isLeader: boolean;
}

const ACCENT_COLOR = "oklch(0.62 0.19 235)";
const INK_DARK = "oklch(0.18 0.012 250)";

function mount(ctx: ActContext): ActHandle {
  const canvas = document.createElement("canvas");
  const c2d = canvas.getContext("2d", { alpha: false });
  if (!c2d) throw new Error("2D context unavailable for Meridian act");
  ctx.layer.appendChild(canvas);

  let w = ctx.width;
  let h = ctx.height;
  let dpr = ctx.dpr;

  // 6 runners across upper and lower lanes, leaving center (y ~ 0.42..0.58)
  // clear for the dark wordmark.
  const laneYFracs = [0.13, 0.23, 0.33, 0.67, 0.77, 0.87];
  const runners: Runner[] = [
    {
      lane: 0,
      baseYFrac: laneYFracs[0],
      speed: 0.48,
      phase: 0.12,
      ampFrac: 0.012,
      freq: 3.2,
      code: "L01",
      bib: "104",
      name: "M. SCHMIDT",
      isLeader: true, // Leader has accent trail head
    },
    {
      lane: 1,
      baseYFrac: laneYFracs[1],
      speed: 0.44,
      phase: 0.45,
      ampFrac: 0.016,
      freq: 2.8,
      code: "L02",
      bib: "088",
      name: "A. KIPROTO",
      isLeader: false,
    },
    {
      lane: 2,
      baseYFrac: laneYFracs[2],
      speed: 0.41,
      phase: 0.78,
      ampFrac: 0.014,
      freq: 3.5,
      code: "L03",
      bib: "312",
      name: "E. LINDQVIST",
      isLeader: false,
    },
    {
      lane: 3,
      baseYFrac: laneYFracs[3],
      speed: 0.46,
      phase: 0.28,
      ampFrac: 0.015,
      freq: 3.0,
      code: "L04",
      bib: "042",
      name: "J. NAKAMURA",
      isLeader: false,
    },
    {
      lane: 4,
      baseYFrac: laneYFracs[4],
      speed: 0.43,
      phase: 0.62,
      ampFrac: 0.011,
      freq: 3.8,
      code: "L05",
      bib: "219",
      name: "K. BEKELE",
      isLeader: false,
    },
    {
      lane: 5,
      baseYFrac: laneYFracs[5],
      speed: 0.40,
      phase: 0.91,
      ampFrac: 0.018,
      freq: 2.6,
      code: "L06",
      bib: "175",
      name: "T. WEBER",
      isLeader: false,
    },
  ];

  // Pre-allocated polyline vertex arrays to avoid garbage collection inside render.
  const MAX_TRAIL_PTS = 64;
  const trailX = new Float32Array(MAX_TRAIL_PTS);
  const trailY = new Float32Array(MAX_TRAIL_PTS);

  const resize = (nw: number, nh: number, ndpr: number): void => {
    w = nw;
    h = nh;
    dpr = ndpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };
  resize(w, h, dpr);

  return {
    resize,

    render(f: Frame) {
      const g = c2d;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      const p = f.p;
      const t = f.still ? 4.2 : f.time;
      const minDim = Math.min(w, h);

      // Camera lateral track & subtle push-in across progress
      const camZoom = lerpExp(1.0, 1.07, clamp(p));
      const camX = f.still ? 0.6 : (t * 0.12 + p * 1.4);

      // Field acceleration across p (reaches last-lap tempo near p ~ 0.85)
      const accelProgress = smooth(norm(p, 0.0, 0.85));
      const speedMult = lerp(1.0, 3.4, accelProgress);

      // Consolidation for letter 'd' portal collapse (p > 0.8)
      const collapse = smoother(norm(p, 0.78, 1.0));
      const instOpacity = 1 - smooth(norm(p, 0.68, 0.78));

      // 1. THE VOID: Near-white cool background with soft luminance gradient
      const bgGrad = g.createRadialGradient(
        w * 0.5,
        h * 0.5,
        minDim * 0.1,
        w * 0.5,
        h * 0.5,
        Math.hypot(w, h) * 0.7
      );
      bgGrad.addColorStop(0, "oklch(0.985 0.003 230)");
      bgGrad.addColorStop(1, "oklch(0.952 0.008 230)");
      g.fillStyle = bgGrad;
      g.fillRect(0, 0, w, h);

      // Apply camera transformation for scene elements
      g.save();
      g.translate(w * 0.5, h * 0.5);
      g.scale(camZoom, camZoom);
      g.translate(-w * 0.5, -h * 0.5);

      // 2. BASELINE GRID & TRACK AXES (Swiss timing precision)
      if (instOpacity > 0.01) {
        g.strokeStyle = `rgba(20, 30, 45, ${0.045 * instOpacity})`;
        g.lineWidth = 1;

        // Horizontal lane division hairlines
        for (let i = 0; i < laneYFracs.length; i++) {
          const ly = laneYFracs[i] * h;
          g.beginPath();
          g.moveTo(0, ly);
          g.lineTo(w, ly);
          g.stroke();
        }

        // Center optical boundaries (framing the wordmark area)
        g.strokeStyle = `rgba(20, 30, 45, ${0.08 * instOpacity})`;
        g.beginPath();
        g.moveTo(w * 0.1, h * 0.41);
        g.lineTo(w * 0.9, h * 0.41);
        g.moveTo(w * 0.1, h * 0.59);
        g.lineTo(w * 0.9, h * 0.59);
        g.stroke();

        // Vertical tick grid along baseline
        const gridSpacing = w * 0.08;
        const gridOffset = (camX * w * 0.4) % gridSpacing;
        g.strokeStyle = `rgba(20, 30, 45, ${0.035 * instOpacity})`;
        for (let x = -gridSpacing + gridOffset; x < w + gridSpacing; x += gridSpacing) {
          g.beginPath();
          g.moveTo(x, h * 0.08);
          g.lineTo(x, h * 0.92);
          g.stroke();
        }
      }

      // 3. THE PACE LINE & CROSSING TICKS
      const paceX = lerp(w * 0.68, w * 0.5, collapse);
      g.strokeStyle = `rgba(30, 40, 50, ${lerp(0.3 * instOpacity, 0.7, collapse)})`;
      g.lineWidth = lerp(1, 2, collapse);
      g.beginPath();
      g.moveTo(paceX, h * (0.05 + 0.4 * collapse));
      g.lineTo(paceX, h * (0.95 - 0.4 * collapse));
      g.stroke();

      // Pace line header tag
      if (instOpacity > 0.05) {
        g.fillStyle = INK_DARK;
        g.font = '600 10px "Martian Mono", monospace';
        g.textAlign = "center";
        g.fillText("PACE AXIS // 0.00.00", paceX, h * 0.04);
      }

      // 4. LIGHT TRAILS & RUNNER DATA
      // Scroll velocity stretches exposure length directly
      const velExp = f.still ? 1.6 : 1.0 + clamp(Math.abs(f.velocity), 0, 4) * 0.75;
      const baseTrailLenFrac = 0.28 * velExp * speedMult;

      for (let i = 0; i < runners.length; i++) {
        const r = runners[i];

        // Position math: progress along continuous parametric path
        const runnerTime = t * r.speed * speedMult + r.phase;
        const rawHeadX = (runnerTime % 1.0) * w * 1.3 - w * 0.15;
        // Inward consolidation for collapse
        const headX = lerp(rawHeadX, w * 0.5, collapse * 0.85);

        const targetYFrac = lerp(r.baseYFrac, 0.5, collapse);
        const weaveAmp = (1 - collapse) * r.ampFrac * h;
        const headY = targetYFrac * h + Math.sin(runnerTime * Math.PI * 2 * r.freq) * weaveAmp;

        // Generate tapered polyline vertices backwards from head
        const ptCount = MAX_TRAIL_PTS;
        const trailLenPx = baseTrailLenFrac * w * (1 - collapse * 0.4);

        for (let k = 0; k < ptCount; k++) {
          const frac = k / (ptCount - 1);
          const backPx = frac * trailLenPx;
          const backTime = runnerTime - (backPx / (w * 1.3));

          const px = lerp(headX - backPx, w * 0.5, collapse * 0.85 * frac);
          const py = targetYFrac * h + Math.sin(backTime * Math.PI * 2 * r.freq) * weaveAmp;

          trailX[k] = px;
          trailY[k] = py;
        }

        // Draw tapered trail segment by segment
        g.lineCap = "round";
        g.lineJoin = "round";
        for (let k = 0; k < ptCount - 1; k++) {
          const alphaFrac = Math.pow(1 - k / ptCount, 1.8);
          const segWidth = lerp(3.5, 0.5, k / ptCount) * (1 + collapse * 0.8);

          g.strokeStyle = r.isLeader
            ? `rgba(15, 20, 28, ${alphaFrac * 0.95})`
            : `rgba(25, 32, 42, ${alphaFrac * 0.82})`;
          g.lineWidth = segWidth;

          g.beginPath();
          g.moveTo(trailX[k], trailY[k]);
          g.lineTo(trailX[k + 1], trailY[k + 1]);
          g.stroke();
        }

        // Leader runner accent highlight
        if (r.isLeader) {
          g.fillStyle = ACCENT_COLOR;
          g.beginPath();
          g.arc(headX, headY, lerp(3, 5, collapse), 0, Math.PI * 2);
          g.fill();
        } else {
          g.fillStyle = INK_DARK;
          g.beginPath();
          g.arc(headX, headY, 2.5, 0, Math.PI * 2);
          g.fill();
        }

        // Check crossing with Pace Line
        const isCrossing = Math.abs(headX - paceX) < 18;
        if (isCrossing) {
          g.strokeStyle = ACCENT_COLOR;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(paceX - 12, headY);
          g.lineTo(paceX + 12, headY);
          g.stroke();
        }

        // 5. SWISS TIMING DATA READOUTS (fades out early for collapse)
        if (instOpacity > 0.05) {
          const textX = headX + 14;
          const textY = headY + 4;

          g.fillStyle = `rgba(18, 24, 32, ${instOpacity * 0.9})`;

          // Primary numeral readout in Archivo
          g.font = '600 13px "Archivo", sans-serif';
          const splitSec = ((runnerTime * 12.43) % 60).toFixed(2);
          const splitMin = Math.floor((runnerTime * 0.2) % 10);
          g.textAlign = "left";
          g.fillText(`0${splitMin}:${splitSec.padStart(5, "0")}`, textX, textY);

          // Secondary metadata in Martian Mono
          g.font = '500 9px "Martian Mono", monospace';
          g.fillStyle = `rgba(40, 50, 65, ${instOpacity * 0.75})`;
          g.fillText(`${r.code} #${r.bib} [${r.name}]`, textX, textY + 12);
        }
      }

      // 6. TOP & BOTTOM BROADCAST INSTRUMENTATION BARS
      if (instOpacity > 0.05) {
        g.fillStyle = `rgba(18, 24, 32, ${instOpacity * 0.95})`;

        // Top bar
        g.font = '700 12px "Archivo", sans-serif';
        g.textAlign = "left";
        g.fillText("SWISS TIMING // OLYMPIC MERIDIAN 2026", w * 0.06, 32);

        g.font = '600 11px "Martian Mono", monospace';
        g.textAlign = "right";
        const lapNum = Math.min(10, Math.floor(accelProgress * 9) + 1);
        g.fillText(`LAP ${String(lapNum).padStart(2, "0")} / 10`, w * 0.94, 32);

        // Bottom bar
        g.textAlign = "left";
        g.fillText("VECTOR VELOCITY: " + (speedMult * 32.4).toFixed(1) + " KM/H", w * 0.06, h - 24);

        g.textAlign = "right";
        g.fillText("ACCEL: +" + (accelProgress * 100).toFixed(0) + "%", w * 0.94, h - 24);
      }

      g.restore();
    },
  };
}

export const meridian: Act = {
  id: "meridian",
  title: "Meridian",
  caption: "Cold air and long light, a body reduced to speed and numbers.",
  weight: 2.6,
  ground: "oklch(0.97 0.005 230)",
  mark: {
    x: 0.5,
    y: 0.5,
    size: 0.085,
    weight: 300,
    width: 150,
    tracking: 0.042,
    color: "oklch(0.18 0.012 250)",
    opacity: 1,
  },
  mount,
};
