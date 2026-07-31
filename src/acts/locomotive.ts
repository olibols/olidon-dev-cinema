/**
 * LOCOMOTIVE -- Act 2 of 7.
 *
 * 1890s. Iron, soot, brass, gaslight.
 * A heavy Victorian locomotive passes the camera low near the rails from left
 * to right, filling and emptying the frame.
 *
 * Key mechanics:
 *   1. Depth of field: background soot yard with gaslight pools; midground train;
 *      foreground backlit steam and floating embers.
 *   2. Stacked rectangular volumes with cylindrical roll gradients and rim light.
 *   3. Motion blur scaling with scroll velocity.
 *   4. Heavy global strobe locked to carriage gap pitch as the train passes.
 *   5. The hand-off: as p > 0.75, everything clears/darkens while the fire box
 *      converges to the exact FIREBOX match-cut anchor and shifts hue from
 *      ember orange to market phosphor green (oklch(0.82 0.21 152)).
 */
import type { Act, ActContext, ActHandle, Frame } from "../engine/types";
import { clamp, lerp, norm, smooth, noise1 } from "../engine/ease";
import { FIREBOX, resolve } from "../anchors";

interface SteamPuff {
  x: number;      // relative offset from train engine
  y: number;      // height offset
  r: number;      // base radius
  phase: number;
  rate: number;
}

interface Cinder {
  x: number;
  y: number;
  z: number;      // depth scaling
  vx: number;
  vy: number;
  phase: number;
  size: number;
}

function mount(ctx: ActContext): ActHandle {
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d", { alpha: false });
  if (!g) throw new Error("2d context unavailable");
  ctx.layer.appendChild(canvas);

  let w = ctx.width;
  let h = ctx.height;
  let dpr = ctx.dpr;

  // Pre-seed layout using ctx.random for stable placement across reloads
  const rng = ctx.random;

  // Background gaslight positions (fractions of viewport)
  const gaslights = [
    { x: 0.18, y: 0.38, r: 0.28 },
    { x: 0.48, y: 0.32, r: 0.35 },
    { x: 0.78, y: 0.40, r: 0.30 },
  ];

  // Steam puffs emerging from stack and undercarriage
  const steamPuffs: SteamPuff[] = Array.from({ length: 42 }, () => ({
    x: (rng() - 0.2) * 1.4,
    y: (rng() - 0.8) * 0.4,
    r: 0.04 + rng() * 0.07,
    phase: rng() * Math.PI * 2,
    rate: 0.6 + rng() * 0.8,
  }));

  // Foreground embers / cinders
  const cinders: Cinder[] = Array.from({ length: 110 }, () => ({
    x: rng(),
    y: rng(),
    z: 0.3 + rng() * 0.7,
    vx: (rng() - 0.5) * 0.15,
    vy: -0.1 - rng() * 0.2,
    phase: rng() * Math.PI * 2,
    size: 1 + rng() * 2.5,
  }));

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
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      const minDim = Math.min(w, h);
      const time = f.still ? 0 : f.time;

      // -----------------------------------------------------------------------
      // Progress & Hand-off Phasing
      // -----------------------------------------------------------------------
      // Train progress across frame: 0 = far left, 0.5 = drawn level, 1 = cleared right
      // Retimed so train draws level (centered) at p ≈ 0.5 and clears right edge by p ≈ 0.85
      const rawP = f.still ? 0.5 : norm(f.p, -0.05, 0.85);
      const moveProgress = smooth(clamp(rawP));

      // Train horizontal position (centre of engine cylinder relative to viewport w)
      // Enters left (-1.3w) -> center (~0.52w at p=0.5) -> clears right (+1.45w by p=0.85)
      const trainX = lerp(-w * 1.3, w * 1.45, moveProgress);

      // Hand-off transition phase (p = 0.75 -> 0.95):
      // Darkens yard and converges firebox onto anchor. From p >= 0.95 it is pinned exactly to anchor.
      const handoff = f.still ? 0 : smooth(norm(f.p, 0.75, 0.95));

      // Firebox anchor position in screen pixels
      const anchor = resolve(FIREBOX, w, h);

      // Firebox active position:
      // Follows train for p < 0.75, then blends position and size toward resolve(FIREBOX, w, h)
      // across p = 0.75 -> 0.95. From p >= 0.95 it is pinned exactly to anchor regardless of train position.
      const pTrack = Math.min(f.p, 0.75);
      const moveProgressTrack = smooth(clamp(norm(pTrack, -0.05, 0.85)));
      const trainXTrack = lerp(-w * 1.3, w * 1.45, moveProgressTrack);

      const trainFireboxX = trainXTrack - minDim * 0.08;
      const trainFireboxY = h * 0.62;
      const fbX = lerp(trainFireboxX, anchor.cx, handoff);
      const fbY = lerp(trainFireboxY, anchor.cy, handoff);
      const fbSize = lerp(minDim * 0.11, anchor.size, handoff);

      // Arithmetic check at p = 1 with width = 1440, height = 900:
      // resolve(FIREBOX, 1440, 900) yields:
      //   cx = 0.5 * 1440 = 720
      //   cy = 0.545 * 900 = 490.5
      //   size = 0.062 * min(1440, 900) = 0.062 * 900 = 55.8px
      // At p >= 0.95 (including p = 1.0), handoff = 1.0, so fbX = 720, fbY = 490.5, fbSize = 55.8px.

      // -----------------------------------------------------------------------
      // Background & Gaslight Yard
      // -----------------------------------------------------------------------
      // Background darkens completely during hand-off
      const bgOpacity = 1 - handoff;

      g.fillStyle = "#0c0907";
      g.fillRect(0, 0, w, h);

      if (bgOpacity > 0.001) {
        // Gaslight pools in background
        for (const lamp of gaslights) {
          const lx = lamp.x * w;
          const ly = lamp.y * h;
          const lr = lamp.r * minDim;
          const flicker = f.still ? 1 : 0.92 + 0.08 * noise1(time * 3 + lx, 12);

          const grad = g.createRadialGradient(lx, ly, 0, lx, ly, lr);
          grad.addColorStop(0, `rgba(235, 175, 90, ${0.16 * bgOpacity * flicker})`);
          grad.addColorStop(0.4, `rgba(180, 110, 45, ${0.07 * bgOpacity * flicker})`);
          grad.addColorStop(1, "rgba(12, 9, 7, 0)");

          g.fillStyle = grad;
          g.beginPath();
          g.arc(lx, ly, lr, 0, Math.PI * 2);
          g.fill();
        }

        // Low ground mist / yard soot shadow
        const groundGrad = g.createLinearGradient(0, h * 0.65, 0, h);
        groundGrad.addColorStop(0, "rgba(12, 9, 7, 0)");
        groundGrad.addColorStop(1, `rgba(6, 4, 3, ${0.85 * bgOpacity})`);
        g.fillStyle = groundGrad;
        g.fillRect(0, h * 0.65, w, h * 0.35);

        // Low steel rails
        g.strokeStyle = `rgba(140, 125, 110, ${0.25 * bgOpacity})`;
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(0, h * 0.78);
        g.lineTo(w, h * 0.78);
        g.moveTo(0, h * 0.81);
        g.lineTo(w, h * 0.81);
        g.stroke();
      }

      // -----------------------------------------------------------------------
      // Carriage Pitch Strobe
      // -----------------------------------------------------------------------
      // As train passes, gaps between carriages modulate global light pitch-tightly
      const carriagePitch = minDim * 0.65;
      const strobePhase = Math.sin((trainX / carriagePitch) * Math.PI * 2);
      const isOverlappingCenter = clamp(1 - Math.abs(trainX - w * 0.5) / (w * 1.1));
      const strobeIntensity = Math.pow(Math.max(0, strobePhase), 4) * isOverlappingCenter * (1 - handoff);

      if (strobeIntensity > 0.01) {
        const strobeGrad = g.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, minDim * 0.8);
        strobeGrad.addColorStop(0, `rgba(240, 190, 120, ${0.22 * strobeIntensity})`);
        strobeGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
        g.fillStyle = strobeGrad;
        g.fillRect(0, 0, w, h);
      }
      // Midground: The Locomotive Slabs & Motion Blur
      // -----------------------------------------------------------------------
      const trainOpacity = 1 - handoff;

      if (trainOpacity > 0.001) {
        // Calculate smear / motion blur steps based on velocity & intrinsic move
        const velMod = clamp(Math.abs(f.velocity), 0, 3);
        const smearDist = (15 + velMod * 25) * (f.still ? 0 : 1);
        const smearPasses = f.still ? 1 : 4;

        g.save();
        g.globalAlpha = trainOpacity;

        for (let pass = smearPasses - 1; pass >= 0; pass--) {
          const passAlpha = pass === 0 ? 1 : 0.18 / pass;
          const offsetX = (pass / smearPasses) * smearDist * -Math.sign(f.velocity || 1);

          g.save();
          g.translate(trainX + offsetX, 0);
          g.globalAlpha = trainOpacity * passAlpha;

          // Scaled proportions based on viewport height/width
          const scale = minDim * 0.0012;

          // Volume definitions relative to locomotive center:
          // [x, y, width, height, type]
          // Types: "boiler", "cab", "tender", "carriage", "wheels"
          const volumes = [
            // Engine Cowcatcher / Under-chassis
            { x: -350 * scale, y: h * 0.70, w: 750 * scale, h: 55 * scale, type: "chassis" },
            // Wheels base bar
            { x: -320 * scale, y: h * 0.68, w: 700 * scale, h: 30 * scale, type: "wheels" },
            // Boiler cylinder
            { x: -220 * scale, y: h * 0.44, w: 420 * scale, h: 160 * scale, type: "boiler" },
            // Funnel / Smokestack
            { x: -170 * scale, y: h * 0.32, w: 45 * scale, h: 75 * scale, type: "stack" },
            // Cab
            { x: 200 * scale, y: h * 0.36, w: 220 * scale, h: 240 * scale, type: "cab" },
            // Tender (coal car)
            { x: 440 * scale, y: h * 0.46, w: 280 * scale, h: 140 * scale, type: "tender" },
            // Carriage 1
            { x: 740 * scale, y: h * 0.38, w: 480 * scale, h: 220 * scale, type: "carriage" },
            // Carriage 2
            { x: 1240 * scale, y: h * 0.38, w: 480 * scale, h: 220 * scale, type: "carriage" },
          ];

          for (const vol of volumes) {
            const vx = vol.x;
            const vy = vol.y;
            const vw = vol.w;
            const vh = vol.h;

            // Base soot-dark cylinder/slab gradient
            const slabGrad = g.createLinearGradient(vx, vy, vx, vy + vh);
            if (vol.type === "boiler") {
              // Strong vertical cylindrical roll specular highlight
              slabGrad.addColorStop(0, "#1d1713");
              slabGrad.addColorStop(0.2, "#4a3c30");
              slabGrad.addColorStop(0.45, "#251d17");
              slabGrad.addColorStop(1, "#0a0705");
            } else if (vol.type === "cab" || vol.type === "carriage") {
              slabGrad.addColorStop(0, "#28201a");
              slabGrad.addColorStop(0.15, "#3b2e25");
              slabGrad.addColorStop(0.8, "#18120e");
              slabGrad.addColorStop(1, "#080604");
            } else {
              slabGrad.addColorStop(0, "#1c1511");
              slabGrad.addColorStop(1, "#080504");
            }

            g.fillStyle = slabGrad;
            g.fillRect(vx, vy, vw, vh);

            // Rim light along top edge (oxidised brass / gaslight reflection)
            g.fillStyle = "rgba(235, 195, 135, 0.45)";
            g.fillRect(vx, vy, vw, Math.max(1.5, 2 * dpr));

            // Undercarriage dark rim
            g.fillStyle = "rgba(4, 3, 2, 0.9)";
            g.fillRect(vx, vy + vh - 3, vw, 3);

            // Cab window cutouts & internal glow
            if (vol.type === "cab") {
              const winW = vw * 0.22;
              const winH = vh * 0.25;
              const winX = vx + vw * 0.2;
              const winY = vy + vh * 0.2;

              g.fillStyle = "#0a0705";
              g.fillRect(winX, winY, winW, winH);

              // Gaslight glow through window
              const winGlow = g.createRadialGradient(
                winX + winW * 0.5, winY + winH * 0.5, 0,
                winX + winW * 0.5, winY + winH * 0.5, winW * 1.2
              );
              winGlow.addColorStop(0, "rgba(255, 185, 90, 0.85)");
              winGlow.addColorStop(0.6, "rgba(200, 110, 30, 0.4)");
              winGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
              g.fillStyle = winGlow;
              g.fillRect(winX - 5, winY - 5, winW + 10, winH + 10);
            }

            // Carriage windows rhythm
            if (vol.type === "carriage") {
              const numWindows = 4;
              const cWinW = vw * 0.14;
              const cWinH = vh * 0.28;
              const cWinY = vy + vh * 0.22;

              for (let i = 0; i < numWindows; i++) {
                const cWinX = vx + vw * 0.1 + i * (cWinW + vw * 0.08);
                g.fillStyle = "rgba(240, 175, 80, 0.65)";
                g.fillRect(cWinX, cWinY, cWinW, cWinH);
              }
            }
          }

          g.restore();
        }

        g.restore();
      }

      // -----------------------------------------------------------------------
      // The Fire Box Glow & Match Cut Hand-off
      // -----------------------------------------------------------------------
      // Hue transitions from Ember Orange (oklch(0.70 0.22 45)) to Market Green (oklch(0.82 0.21 152))
      // across p > 0.8 (p = 0.78 -> 0.95), interpolated in OKLCH so it does not pass through grey.
      const colorT = f.still ? 0 : smooth(norm(f.p, 0.78, 0.95));
      const lVal = lerp(0.70, 0.82, colorT);
      const cVal = lerp(0.22, 0.21, colorT);
      const hVal = lerp(45, 152, colorT);

      const fbColorCore = `oklch(${lVal.toFixed(3)} ${cVal.toFixed(3)} ${hVal.toFixed(1)})`;
      const fbColorOuter = `oklch(${lVal.toFixed(3)} ${cVal.toFixed(3)} ${hVal.toFixed(1)} / 0)`;

      // Draw the glowing body of the firebox
      g.save();
      g.globalCompositeOperation = "lighter";

      // Outer radial glow halo
      const haloRadius = fbSize * lerp(2.8, 2.0, handoff);
      const fbHalo = g.createRadialGradient(fbX, fbY, 0, fbX, fbY, haloRadius);
      const haloAlpha1 = lerp(0.85, 0.95, handoff).toFixed(3);
      const haloAlpha2 = lerp(0.4, 0.5, handoff).toFixed(3);

      fbHalo.addColorStop(0, `oklch(${lVal.toFixed(3)} ${cVal.toFixed(3)} ${hVal.toFixed(1)} / ${haloAlpha1})`);
      fbHalo.addColorStop(0.35, `oklch(${lVal.toFixed(3)} ${cVal.toFixed(3)} ${hVal.toFixed(1)} / ${haloAlpha2})`);
      fbHalo.addColorStop(1, fbColorOuter);

      g.fillStyle = fbHalo;
      g.beginPath();
      g.arc(fbX, fbY, haloRadius, 0, Math.PI * 2);
      g.fill();

      // Core rectangular / capsule firebox body (exact match for candlestick shape anchor)
      const coreW = fbSize * 0.45;
      const coreH = fbSize * 1.1;

      g.fillStyle = fbColorCore;
      g.fillRect(fbX - coreW * 0.5, fbY - coreH * 0.5, coreW, coreH);

      g.restore();
      const fgOpacity = (1 - handoff) * (1 - smooth(norm(f.p, 0.72, 0.85)));

      if (fgOpacity > 0.005) {
        g.save();

        // 1. Steam plumes (low alpha, lighter blend mode for backlit steam)
        g.globalCompositeOperation = "lighter";
        for (const s of steamPuffs) {
          const cycle = f.still ? 0.4 : ((time * s.rate + s.phase) % 1);
          const expansion = 1 + cycle * 2.2;
          const px = trainX + s.x * minDim + cycle * minDim * 0.2;
          const py = h * 0.5 + s.y * minDim - cycle * minDim * 0.35;
          const pr = s.r * minDim * expansion;

          if (px < -pr || px > w + pr) continue;

          const alpha = Math.sin(cycle * Math.PI) * 0.065 * fgOpacity;
          const steamGrad = g.createRadialGradient(px, py, 0, px, py, pr);
          steamGrad.addColorStop(0, `rgba(230, 210, 185, ${alpha})`);
          steamGrad.addColorStop(0.6, `rgba(180, 150, 120, ${alpha * 0.4})`);
          steamGrad.addColorStop(1, "rgba(0, 0, 0, 0)");

          g.fillStyle = steamGrad;
          g.beginPath();
          g.arc(px, py, pr, 0, Math.PI * 2);
          g.fill();
        }

        // 2. Bright embers / cinders with gravity and drift
        g.globalCompositeOperation = "source-over";
        for (const c of cinders) {
          const cx = f.still
            ? (c.x * w)
            : ((c.x * w + time * c.vx * w * 0.5 + Math.sin(time * 2 + c.phase) * 20) % (w * 1.2)) - w * 0.1;
          const cy = f.still
            ? (c.y * h)
            : ((c.y * h + time * c.vy * h * 0.3) % (h * 1.2));

          const actualY = cy < 0 ? cy + h * 1.2 : cy;
          const cSize = c.size * c.z * dpr;

          const cinderAlpha = (0.6 + 0.4 * Math.sin(time * 4 + c.phase)) * fgOpacity * c.z;

          g.fillStyle = `rgba(255, 140, 45, ${cinderAlpha})`;
          g.beginPath();
          g.arc(cx, actualY, cSize, 0, Math.PI * 2);
          g.fill();
        }

        g.restore();
      }
    },
  };
}

export const locomotive: Act = {
  id: "locomotive",
  title: "Locomotive",
  caption: "Iron and soot passing very close, where the dark breathes fire.",
  weight: 2.6,
  ground: "oklch(0.13 0.02 55)",
  mark: {
    x: 0.5,
    y: 0.44,
    size: 0.1,
    weight: 860,
    width: 118,
    tracking: -0.012,
    color: "oklch(0.88 0.07 78)",
    shadow: "0 0.06em 0.5em oklch(0.05 0.02 40 / 0.85)",
    variant: "stamped",
    opacity: 1,
  },
  mount,
};
