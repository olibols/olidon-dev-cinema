/**
 * NEON -- Act 1 of 7.
 *
 * The visitor opens their eyes in a wet, vertical canyon of neon signage at night.
 * The visual language is Blade Runner 2049 meets Wong Kar-wai: deep cyan-black
 * atmosphere, electric cyan and magenta emissive slabs, ugly electrical flickers,
 * and vertical rain streaking in response to scroll speed.
 *
 * The camera slowly pushes forward and rises, eventually aligning its vanishing
 * point with viewport centre (0.5, 0.5) and pushing the sign field outward so
 * the engine's portal through the first 'o' opens onto a dark, high-contrast core.
 */
import {
  clamp,
  fbm1,
  lerpExp,
  noise1,
  norm,
  smooth,
} from "../engine/ease";
import type { Act, ActContext, ActHandle, Frame } from "../engine/types";

interface Sign {
  x: number; // 3D offset from canyon center
  y: number; // 3D height in canyon space
  z: number; // 3D depth along the street
  w: number; // 3D width
  h: number; // 3D height
  type: number; // 0: Bordered frame, 1: Vertical stripes, 2: Stacked panels, 3: Dual band
  palette: number; // 0: Cyan, 1: Magenta, 2: Amber, 3: Electric Blue
  flickerType: number; // 0: Steady, 1: Ugly stutter, 2: Dying tube, 3: Rapid buzz
  flickerSeed: number;
  flickerFreq: number;
  seed: number;
}

interface RainDrop {
  x: number; // Viewport fraction 0..1
  y: number; // Viewport fraction 0..1
  z: number; // Depth 0.1..1.0 (drives size, speed, parallax)
  speed: number;
  len: number;
  bucket: number; // 0: Far cyan, 1: Mid magenta/white, 2: Near bright streak
}

// Color palettes for neon signs (emissive core, outer glow halo, deep background shadow)
const PALETTES = [
  {
    // Cyan
    core: "rgba(200, 248, 255, ",
    glow: "rgba(0, 220, 255, ",
    dark: "rgba(0, 70, 110, ",
    rgb: [0, 220, 255],
  },
  {
    // Magenta
    core: "rgba(255, 210, 245, ",
    glow: "rgba(255, 20, 160, ",
    dark: "rgba(110, 0, 70, ",
    rgb: [255, 20, 160],
  },
  {
    // Amber
    core: "rgba(255, 235, 190, ",
    glow: "rgba(255, 160, 30, ",
    dark: "rgba(120, 60, 0, ",
    rgb: [255, 160, 30],
  },
  {
    // Electric Blue
    core: "rgba(210, 230, 255, ",
    glow: "rgba(30, 110, 255, ",
    dark: "rgba(10, 40, 120, ",
    rgb: [30, 110, 255],
  },
];

function mount(ctx: ActContext): ActHandle {
  const canvas = document.createElement("canvas");
  const c2d = canvas.getContext("2d", { alpha: false });
  if (!c2d) throw new Error("2d context unavailable");
  ctx.layer.appendChild(canvas);

  let w = ctx.width;
  let h = ctx.height;
  let dpr = ctx.dpr;

  // Precompute sign slabs across depth z (0.2..4.5).
  // Signs are mounted strictly on left (x < 0) or right (x > 0) canyon walls
  // to keep the central optical pathway clear for the portal transition.
  const signs: Sign[] = Array.from({ length: 52 }, () => {
    const isLeft = ctx.random() < 0.5;
    const sideX = isLeft
      ? -2.1 + ctx.random() * 1.35
      : 0.75 + ctx.random() * 1.35;
    return {
      x: sideX,
      y: -1.7 + ctx.random() * 3.2,
      z: 0.2 + ctx.random() * 4.2,
      w: 0.16 + ctx.random() * 0.28,
      h: 0.35 + ctx.random() * 0.9,
      type: Math.floor(ctx.random() * 4),
      palette: Math.floor(
        ctx.random() < 0.45 ? 0 : ctx.random() < 0.8 ? 1 : ctx.random() < 0.92 ? 3 : 2
      ),
      flickerType: ctx.random() < 0.4 ? 0 : Math.floor(1 + ctx.random() * 3),
      flickerSeed: ctx.random() * 1000,
      flickerFreq: 4 + ctx.random() * 12,
      seed: ctx.random() * 999,
    };
  });

  // Precompute rain drops. Depth z scales length, speed, and opacity together,
  // creating a rich 3D volumetric downpour.
  const rainDrops: RainDrop[] = Array.from({ length: 420 }, () => {
    const z = 0.12 + ctx.random() * 0.88;
    return {
      x: ctx.random(),
      y: ctx.random(),
      z,
      speed: 1.4 + ctx.random() * 1.6,
      len: 14 + ctx.random() * 26,
      bucket: z < 0.4 ? 0 : z < 0.75 ? 1 : 2,
    };
  });

  const resize = (nw: number, nh: number, ndpr: number): void => {
    w = nw;
    h = nh;
    dpr = ndpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  };
  resize(w, h, dpr);

  // Electrical flicker evaluator: returns an ugly, non-sinusoidal opacity factor [0..1].
  const evaluateFlicker = (sign: Sign, t: number, still: boolean): number => {
    if (still || sign.flickerType === 0) return 1.0;

    if (sign.flickerType === 1) {
      // Ugly electrical stutter: violent step drops and rapid voltage sags.
      const n1 = noise1(t * sign.flickerFreq, sign.flickerSeed);
      const n2 = noise1(t * sign.flickerFreq * 2.7 + 11.3, sign.flickerSeed + 37);
      if (n1 < 0.14) return 0.02; // Sudden dead tube cutout
      if (n1 < 0.26) return 0.3; // Weak buzzing brownout
      if (n2 > 0.84) return 0.12; // Voltage drop
      if (n1 > 0.68 && n2 < 0.32) return 0.55;
      return 1.0;
    }

    if (sign.flickerType === 2) {
      // Dying tube: mostly lit, but periodically suffers violent blackout shuddering.
      const n = noise1(t * 0.75, sign.flickerSeed);
      if (n < 0.2) {
        const spike = noise1(t * 32, sign.flickerSeed + 88);
        return spike > 0.58 ? 0.85 : 0.04;
      }
      return 0.94 + 0.06 * Math.sin(t * 14 + sign.flickerSeed);
    }

    // Rapid electrical buzz
    const n = noise1(t * 24 + sign.flickerSeed, 5);
    return n < 0.18 ? 0.35 : 0.96;
  };

  return {
    resize,

    render(f: Frame) {
      const g = c2d;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      const minDim = Math.min(w, h);
      const t = f.still ? 0 : f.time;
      const pNorm = norm(f.p, -0.3, 1.3);

      // --- 1. CAMERA & VANISHING POINT ---
      // Camera advances through depth using `lerpExp` as required.
      const camZ = lerpExp(0.15, 2.55, pNorm);

      // Handheld camera drift scales down as p approaches 1, steadying for portal entry.
      const converge = smooth(norm(f.p, 0.7, 0.98));
      const driftFactor = f.still ? 0 : clamp(1 - norm(f.p, 0.2, 0.9), 0, 1);
      const driftX = (fbm1(t * 0.35, 2, 101) - 0.5) * 0.05 * driftFactor;
      const driftY = (fbm1(t * 0.35 + 30, 2, 202) - 0.5) * 0.03 * driftFactor;

      // Vanishing point migrates cleanly to viewport center (0.5, 0.5) across p > 0.72.
      const vx = w * (0.5 + 0.04 * (1 - converge) + driftX);
      const vy = h * (0.42 * (1 - converge) + 0.5 * converge + driftY);

      // --- 2. LAYER 1: HAZE / ATMOSPHERE ---
      // Deepest cyan-black ground color fill
      g.fillStyle = "#050a12";
      g.fillRect(0, 0, w, h);

      // Volumetric canyon depth haze centered on the vanishing point
      const volHaze = g.createRadialGradient(
        vx,
        vy,
        minDim * 0.05,
        vx,
        vy,
        minDim * 0.85
      );
      volHaze.addColorStop(0, "rgba(0, 160, 200, 0.18)");
      volHaze.addColorStop(0.4, "rgba(140, 10, 100, 0.09)");
      volHaze.addColorStop(0.85, "rgba(5, 10, 18, 0.95)");
      g.fillStyle = volHaze;
      g.fillRect(0, 0, w, h);

      // Street level bottom gradient glow
      const streetGlow = g.createLinearGradient(0, h * 0.5, 0, h);
      streetGlow.addColorStop(0, "rgba(0, 0, 0, 0)");
      streetGlow.addColorStop(0.7, "rgba(0, 90, 140, 0.12)");
      streetGlow.addColorStop(1, "rgba(160, 10, 110, 0.22)");
      g.fillStyle = streetGlow;
      g.fillRect(0, h * 0.5, w, h * 0.5);

      // Canyon wall silhouettes on far left & right edges
      g.fillStyle = "rgba(3, 6, 12, 0.85)";
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(vx - minDim * 0.45, vy);
      g.lineTo(0, h);
      g.closePath();
      g.fill();

      g.beginPath();
      g.moveTo(w, 0);
      g.lineTo(vx + minDim * 0.45, vy);
      g.lineTo(w, h);
      g.closePath();
      g.fill();

      // --- 3. LAYER 2 & 3: SIGNAGE SLABS & FLICKER ---
      // Project 3D signs onto canyon walls. We sort by Z so back signs render first.
      const centerClear = smooth(norm(f.p, 0.72, 1.0));

      // Calculate projected geometries
      interface ProjectedSign {
        sign: Sign;
        relZ: number;
        sx: number;
        sy: number;
        sw: number;
        sh: number;
        alpha: number;
        flicker: number;
      }

      const projected: ProjectedSign[] = [];

      for (let i = 0; i < signs.length; i++) {
        const s = signs[i];

        // Wrap Z infinitely so camera can keep pushing smoothly
        let relZ = s.z - camZ;
        while (relZ < 0.1) relZ += 4.3;
        while (relZ > 4.4) relZ -= 4.3;

        // Push sign fields outward horizontally as p > 0.72 so the center opens
        const xSide = s.x < 0 ? -1 : 1;
        const effectiveX = xSide * (Math.abs(s.x) + centerClear * 0.85);

        const scale = 1.0 / relZ;
        const sx = vx + effectiveX * scale * minDim;
        const sy = vy + s.y * scale * minDim;
        const sw = s.w * scale * minDim;
        const sh = s.h * scale * minDim;

        // Skip if outside screen bounds or too close
        if (
          sx + sw * 2 < -w * 0.2 ||
          sx - sw > w * 1.2 ||
          sy + sh * 2 < -h * 0.2 ||
          sy - sh > h * 1.2
        ) {
          continue;
        }

        // Distance fade & center clearing fade for portal entry
        const distVP = Math.hypot(sx + sw * 0.5 - vx, sy + sh * 0.5 - vy);
        const minPortalClearDist = minDim * 0.24 * centerClear;
        const portalFade =
          minPortalClearDist > 0
            ? clamp((distVP - minPortalClearDist) / (minDim * 0.12))
            : 1.0;

        const depthAlpha = clamp((4.4 - relZ) / 3.8) * portalFade;
        if (depthAlpha <= 0.01) continue;

        const flicker = evaluateFlicker(s, t, f.still);

        projected.push({
          sign: s,
          relZ,
          sx,
          sy,
          sw,
          sh,
          alpha: depthAlpha,
          flicker,
        });
      }

      // Sort back to front (largest relZ first)
      projected.sort((a, b) => b.relZ - a.relZ);

      // Render projected signs (Emissive fields: no text, no fake kanji)
      for (let i = 0; i < projected.length; i++) {
        const item = projected[i];
        const s = item.sign;
        const pal = PALETTES[s.palette];
        const combinedAlpha = item.alpha * item.flicker;
        if (combinedAlpha <= 0.005) continue;

        const { sx, sy, sw, sh } = item;

        // Glow halo approximation: a larger, low-alpha outer rect instead of slow ctx.filter
        const glowPad = Math.max(4, sw * 0.35);
        g.fillStyle = pal.glow + combinedAlpha * 0.22 + ")";
        g.fillRect(
          sx - glowPad,
          sy - glowPad,
          sw + glowPad * 2,
          sh + glowPad * 2
        );

        // Sign background dark backing box
        g.fillStyle = pal.dark + combinedAlpha * 0.85 + ")";
        g.fillRect(sx, sy, sw, sh);

        // Geometry style rendering
        if (s.type === 0) {
          // Style 0: Glowing outer border frame with inner bright core
          const borderW = Math.max(1.5, sw * 0.1);
          g.fillStyle = pal.glow + combinedAlpha * 0.95 + ")";
          g.fillRect(sx, sy, sw, sh);
          g.fillStyle = pal.dark + combinedAlpha + ")";
          g.fillRect(
            sx + borderW,
            sy + borderW,
            sw - borderW * 2,
            sh - borderW * 2
          );
          g.fillStyle = pal.core + combinedAlpha + ")";
          g.fillRect(
            sx + borderW * 2,
            sy + borderW * 2,
            sw - borderW * 4,
            sh - borderW * 4
          );
        } else if (s.type === 1) {
          // Style 1: Vertical multi-stripe light bar array
          const numBars = 3;
          const barW = (sw * 0.7) / numBars;
          const gap = (sw * 0.3) / (numBars + 1);
          for (let b = 0; b < numBars; b++) {
            const bx = sx + gap + b * (barW + gap);
            g.fillStyle = pal.core + combinedAlpha * 0.9 + ")";
            g.fillRect(bx, sy + sh * 0.08, barW, sh * 0.84);
          }
        } else if (s.type === 2) {
          // Style 2: Stacked horizontal glow panels
          const numPanels = 4;
          const panelH = (sh * 0.75) / numPanels;
          const gap = (sh * 0.25) / (numPanels + 1);
          for (let p = 0; p < numPanels; p++) {
            const py = sy + gap + p * (panelH + gap);
            g.fillStyle = pal.glow + combinedAlpha * 0.7 + ")";
            g.fillRect(sx + sw * 0.1, py, sw * 0.8, panelH);
            g.fillStyle = pal.core + combinedAlpha * 0.95 + ")";
            g.fillRect(sx + sw * 0.2, py + panelH * 0.2, sw * 0.6, panelH * 0.6);
          }
        } else {
          // Style 3: Multi-band emissive panel with accent glow bar
          g.fillStyle = pal.glow + combinedAlpha * 0.8 + ")";
          g.fillRect(sx + sw * 0.05, sy + sh * 0.05, sw * 0.9, sh * 0.4);
          g.fillStyle = pal.core + combinedAlpha * 0.95 + ")";
          g.fillRect(sx + sw * 0.15, sy + sh * 0.1, sw * 0.7, sh * 0.3);

          g.fillStyle = pal.dark + combinedAlpha + ")";
          g.fillRect(sx + sw * 0.05, sy + sh * 0.5, sw * 0.9, sh * 0.45);
          g.fillStyle = pal.glow + combinedAlpha * 0.85 + ")";
          g.fillRect(sx + sw * 0.15, sy + sh * 0.68, sw * 0.7, sh * 0.1);
        }
      }

      // --- 4. LAYER 5: WET FLOOR REFLECTION ---
      // Bottom ~30% mirrors sign colors as smeared vertical bands with scanline noise
      const floorTop = h * 0.68;
      const floorH = h - floorTop;
      const numBands = 18;
      const bandH = floorH / numBands;

      // Dark wet asphalt base sheen
      const asphalt = g.createLinearGradient(0, floorTop, 0, h);
      asphalt.addColorStop(0, "rgba(5, 12, 22, 0.4)");
      asphalt.addColorStop(0.4, "rgba(2, 6, 14, 0.75)");
      asphalt.addColorStop(1, "rgba(0, 3, 8, 0.92)");
      g.fillStyle = asphalt;
      g.fillRect(0, floorTop, w, floorH);

      // Render horizontal scanline distorted sign reflections
      g.globalCompositeOperation = "lighter";

      for (let i = 0; i < projected.length; i++) {
        const item = projected[i];
        if (item.alpha < 0.06 || item.flicker < 0.1) continue;

        const { sign: s, sx, sw, alpha, flicker } = item;
        const rgb = PALETTES[s.palette].rgb;
        const refAlpha = alpha * flicker * 0.28;
        const refW = sw * 1.35;

        for (let b = 0; b < numBands; b++) {
          const bandY = floorTop + b * bandH;
          const bandNorm = (b + 1) / numBands;

          // Horizontal displacement per scanline band (handful of bands)
          const shiftNoise = f.still
            ? noise1(b * 0.7, s.seed)
            : fbm1(t * 1.4 + b * 0.35, 2, s.seed);
          const xShift = (shiftNoise - 0.5) * minDim * (0.015 + bandNorm * 0.035);

          const curAlpha = refAlpha * (1.0 - bandNorm * 0.65);
          g.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${curAlpha})`;
          g.fillRect(sx + xShift - (refW - sw) * 0.5, bandY, refW, bandH + 0.5);
        }
      }

      g.globalCompositeOperation = "source-over";

      // --- 5. LAYER 4: RAIN STREAKS ---
      // Velocity smearing: frame.velocity stretches rain into near-vertical light streaks
      const velSmear = 1.0 + clamp(Math.abs(f.velocity), 0, 10) * 3.8;

      // Draw rain in 3 color/alpha buckets using a single beginPath() per bucket
      for (let b = 0; b < 3; b++) {
        g.beginPath();
        if (b === 0) {
          g.strokeStyle = "rgba(70, 190, 230, 0.28)";
          g.lineWidth = 1 * dpr;
        } else if (b === 1) {
          g.strokeStyle = "rgba(230, 170, 240, 0.45)";
          g.lineWidth = 1.5 * dpr;
        } else {
          g.strokeStyle = "rgba(235, 250, 255, 0.75)";
          g.lineWidth = 2.3 * dpr;
        }

        for (let i = 0; i < rainDrops.length; i++) {
          const drop = rainDrops[i];
          if (drop.bucket !== b) continue;

          const fallTime = f.still ? 0 : t * drop.speed * (0.45 + drop.z * 0.55);
          const ry = (drop.y + fallTime) % 1.0;
          const rx = ((drop.x + driftX * 0.15 * drop.z) % 1.0 + 1.0) % 1.0;

          const px1 = rx * w;
          const py1 = ry * h;
          const streakLen = drop.len * (0.4 + drop.z * 1.1) * velSmear;
          const px2 = px1 - driftX * 18 * drop.z;
          const py2 = py1 + streakLen;

          g.moveTo(px1, py1);
          g.lineTo(px2, py2);
        }
        g.stroke();
      }

      // --- 6. THE HAND-OFF: CLEAR CENTRAL PORTAL AREA ---
      // At p > 0.72, deepen the central dark core so the first 'o' portal opens
      // onto high contrast dark cyan-black rather than visual noise.
      if (centerClear > 0.01) {
        const portalMask = g.createRadialGradient(
          vx,
          vy,
          0,
          vx,
          vy,
          minDim * 0.38
        );
        portalMask.addColorStop(0, `rgba(5, 10, 18, ${0.98 * centerClear})`);
        portalMask.addColorStop(
          0.5,
          `rgba(5, 10, 18, ${0.7 * centerClear})`
        );
        portalMask.addColorStop(1, "rgba(5, 10, 18, 0)");

        g.fillStyle = portalMask;
        g.fillRect(0, 0, w, h);
      }
    },
  };
}

export const neon: Act = {
  id: "neon",
  title: "Neon Canyon",
  caption: "Rain that never lands, light that never stops.",
  weight: 2.4,
  ground: "oklch(0.09 0.03 265)",
  mark: {
    x: 0.5,
    y: 0.5,
    size: 0.13,
    weight: 780,
    width: 78,
    tracking: -0.02,
    color: "oklch(0.97 0.02 200)",
    shadow:
      "0 0 0.7em oklch(0.85 0.16 205 / 0.55), 0 0 2em oklch(0.72 0.2 320 / 0.35)",
    variant: "chromatic",
    opacity: 1,
  },
  mount,
};
