import { PIT, resolve } from "../anchors";
import {
  clamp,
  fbm1,
  lerp,
  lerpExp,
  noise1,
  norm,
  rng,
  seedOf,
  smooth,
} from "../engine/ease";
import type { Act, ActContext, ActHandle, Frame } from "../engine/types";

/**
/ * INFERNO -- Act 4 of 7.
 *
 * The chart's floor gave way into a vast, molten cavern. This is the low point
 * of the journey and its loudest moment: dark basalt, branching glowing fissures,
 * rising embers, falling ash, and intense refractive heat shimmer.
 *
 * Compositional constraint:
 * The wordmark is near-black (oklch(0.14 0.03 30)) with an ember rim-light,
 * centered at (0.5, 0.5). The composition opens a bright, white-hot heat core
 * at viewport centre from p ≈ 0.4 -> 0.8 so the name silhouettes cleanly.
 *
 * Match cuts:
 * - Entrance (p = 0): Matches Act 3's floor collapse at PIT anchor.
 * - Exit (p > 0.75): Converges heat into viewport centre for portal fly-through.
 */

interface FissurePoint {
  /** Normalized cavern coordinates (0..1). */
  x: number;
  y: number;
  /** Cumulative arc length along branch for traveling convection noise. */
  arcLen: number;
  /** Taper multiplier towards branch tip. */
  widthScale: number;
}

interface FissureBranch {
  points: FissurePoint[];
  depth: number;
  heatBias: number;
  seed: number;
}

interface Ember {
  x: number;
  y: number;
  z: number;
  size: number;
  phase: number;
  speed: number;
  hue: number;
}

interface Ash {
  x: number;
  y: number;
  z: number;
  size: number;
  phase: number;
  fallSpeed: number;
  aspect: number;
  angle: number;
}

interface RockForm {
  points: { x: number; y: number }[];
  bottomEdge: { x: number; y: number }[];
  depth: number;
}

function mount(ctx: ActContext): ActHandle {
  const canvas = document.createElement("canvas");
  const c2d = canvas.getContext("2d", { alpha: false });
  if (!c2d) throw new Error("2d context unavailable");
  ctx.layer.appendChild(canvas);

  // Offscreen canvas for heat shimmer refraction pass.
  const offscreen = document.createElement("canvas");
  const offCtx = offscreen.getContext("2d", { alpha: false });
  if (!offCtx) throw new Error("Offscreen context unavailable");

  let w = ctx.width;
  let h = ctx.height;
  let dpr = ctx.dpr;

  const random = rng(seedOf("inferno"));

  // ---------------------------------------------------------------------------
  // 1. Precompute Fissure Network (branching walk across cavern floor)
  // ---------------------------------------------------------------------------
  const branches: FissureBranch[] = [];
  const craterCenter = { x: 0.5, y: 0.72 };

  // Generate main trunks radiating from pit crater
  const numTrunks = 12;
  for (let i = 0; i < numTrunks; i++) {
    const baseAngle = (i / numTrunks) * Math.PI * 2 + (random() - 0.5) * 0.3;
    growBranch(craterCenter.x, craterCenter.y, baseAngle, 0, 1.0, random() * 100);
  }

  function growBranch(
    startX: number,
    startY: number,
    angle: number,
    depth: number,
    heatBias: number,
    branchSeed: number,
  ): void {
    const points: FissurePoint[] = [];
    let cx = startX;
    let cy = startY;
    let currentAngle = angle;
    let totalArc = 0;

    const maxSteps = depth === 0 ? 22 : depth === 1 ? 14 : 8;
    const stepDist = 0.022 + random() * 0.015;

    points.push({
      x: cx,
      y: cy,
      arcLen: 0,
      widthScale: depth === 0 ? 1.0 : depth === 1 ? 0.65 : 0.4,
    });

    for (let step = 1; step <= maxSteps; step++) {
      // Curve gently
      currentAngle += (random() - 0.5) * 0.45;
      cx += Math.cos(currentAngle) * stepDist;
      cy += Math.sin(currentAngle) * stepDist * 0.6; // Flatten perspective on floor

      totalArc += stepDist * 1000;
      const taper = (1 - step / maxSteps) * (depth === 0 ? 1.0 : depth === 1 ? 0.65 : 0.4);

      points.push({
        x: cx,
        y: cy,
        arcLen: totalArc,
        widthScale: Math.max(0.1, taper),
      });

      // Sprout sub-branches
      if (depth < 2 && step > 3 && random() < 0.28) {
        const side = random() > 0.5 ? 1 : -1;
        const branchAngle = currentAngle + side * (0.6 + random() * 0.5);
        growBranch(cx, cy, branchAngle, depth + 1, heatBias * 0.75, random() * 100);
      }
    }

    branches.push({
      points,
      depth,
      heatBias,
      seed: branchSeed,
    });
  }

  // ---------------------------------------------------------------------------
  // 2. Precompute Embers and Ash Particles
  // ---------------------------------------------------------------------------
  const embers: Ember[] = Array.from({ length: 150 }, () => {
    const z = 0.2 + random() * 0.8;
    return {
      x: random(),
      y: random(),
      z,
      size: (1.2 + random() * 2.4) * z,
      phase: random() * 100,
      speed: 0.12 + random() * 0.24,
      hue: 20 + random() * 35, // Orange to yellow
    };
  });

  const ashFlakes: Ash[] = Array.from({ length: 110 }, () => {
    const z = 0.15 + random() * 0.85;
    return {
      x: random(),
      y: random(),
      z,
      size: (2.0 + random() * 3.5) * z,
      phase: random() * 100,
      fallSpeed: 0.03 + random() * 0.07,
      aspect: 0.4 + random() * 0.6,
      angle: random() * Math.PI * 2,
    };
  });

  // ---------------------------------------------------------------------------
  // 3. Precompute Cavern Rock Silhouettes (Ceiling Vaults & Wall Pillars)
  // ---------------------------------------------------------------------------
  const rocks: RockForm[] = [
    // Top-Left Ceiling Arch
    {
      depth: 0.9,
      points: [
        { x: -0.1, y: -0.2 },
        { x: 0.38, y: -0.2 },
        { x: 0.32, y: 0.12 },
        { x: 0.18, y: 0.22 },
        { x: 0.05, y: 0.15 },
        { x: -0.1, y: 0.3 },
      ],
      bottomEdge: [
        { x: 0.38, y: -0.2 },
        { x: 0.32, y: 0.12 },
        { x: 0.18, y: 0.22 },
        { x: 0.05, y: 0.15 },
        { x: -0.1, y: 0.3 },
      ],
    },
    // Top-Right Ceiling Arch
    {
      depth: 0.9,
      points: [
        { x: 1.1, y: -0.2 },
        { x: 0.62, y: -0.2 },
        { x: 0.68, y: 0.14 },
        { x: 0.82, y: 0.24 },
        { x: 0.95, y: 0.16 },
        { x: 1.1, y: 0.28 },
      ],
      bottomEdge: [
        { x: 0.62, y: -0.2 },
        { x: 0.68, y: 0.14 },
        { x: 0.82, y: 0.24 },
        { x: 0.95, y: 0.16 },
        { x: 1.1, y: 0.28 },
      ],
    },
    // Central High Vault
    {
      depth: 0.6,
      points: [
        { x: 0.25, y: -0.3 },
        { x: 0.75, y: -0.3 },
        { x: 0.65, y: 0.04 },
        { x: 0.5, y: 0.08 },
        { x: 0.35, y: 0.04 },
      ],
      bottomEdge: [
        { x: 0.65, y: 0.04 },
        { x: 0.5, y: 0.08 },
        { x: 0.35, y: 0.04 },
      ],
    },
    // Left Background Wall Pillar
    {
      depth: 0.4,
      points: [
        { x: -0.05, y: 0.1 },
        { x: 0.14, y: 0.15 },
        { x: 0.12, y: 0.65 },
        { x: -0.05, y: 0.7 },
      ],
      bottomEdge: [
        { x: 0.14, y: 0.15 },
        { x: 0.12, y: 0.65 },
      ],
    },
    // Right Background Wall Pillar
    {
      depth: 0.4,
      points: [
        { x: 1.05, y: 0.1 },
        { x: 0.86, y: 0.15 },
        { x: 0.88, y: 0.65 },
        { x: 1.05, y: 0.7 },
      ],
      bottomEdge: [
        { x: 0.86, y: 0.15 },
        { x: 0.88, y: 0.65 },
      ],
    },
  ];

  // ---------------------------------------------------------------------------
  // Resize Handler
  // ---------------------------------------------------------------------------
  const resize = (nw: number, nh: number, ndpr: number): void => {
    w = nw;
    h = nh;
    dpr = ndpr;

    const canvasW = Math.round(w * dpr);
    const canvasH = Math.round(h * dpr);

    canvas.width = canvasW;
    canvas.height = canvasH;

    offscreen.width = canvasW;
    offscreen.height = canvasH;
  };
  resize(w, h, dpr);

  // ---------------------------------------------------------------------------
  // Render Loop
  // ---------------------------------------------------------------------------
  return {
    resize,

    render(f: Frame) {
      const g = offCtx;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      const time = f.still ? 1.2 : f.time;
      const vel = clamp(f.velocity, -2.5, 2.5);

      // Progress norms for camera pull back and heat convergence
      const pull = smooth(norm(f.p, 0.0, 0.65));
      const heatOpen = smooth(norm(f.p, 0.32, 0.8));
      const exitConverge = smooth(norm(f.p, 0.72, 1.0));

      // Camera transformation
      // At p = 0: Matches PIT anchor exactly at (0.5w, 0.72h) with size 0.4*min(w,h)
      const pitAnchor = resolve(PIT, w, h);
      const camScale = lerpExp(1.0, 0.24, pull);

      // Target position moves from PIT anchor to cavern center
      const targetX = w * 0.5;
      const targetY = lerp(pitAnchor.cy, h * 0.52, pull);

      function toScreen(wx: number, wy: number): { x: number; y: number } {
        return {
          x: (wx * w - targetX) * camScale + targetX,
          y: (wy * h - targetY) * camScale + targetY,
        };
      }

      // Base background fill: volcanic dark oklch(0.10 0.06 28)
      g.fillStyle = "rgb(22, 15, 18)";
      g.fillRect(0, 0, w, h);

      // -----------------------------------------------------------------------
      // A. Floor Ambient Heat & Backdrop for Wordmark Silhouette
      // -----------------------------------------------------------------------
      const minDim = Math.min(w, h);
      const centerGlowR = minDim * (0.2 + 0.55 * heatOpen + 0.25 * exitConverge);
      const coreHeatIntensity = 0.4 + 0.55 * heatOpen + 0.6 * exitConverge;

      const floorGlow = g.createRadialGradient(
        w * 0.5,
        h * 0.52,
        0,
        w * 0.5,
        h * 0.52,
        centerGlowR,
      );
      floorGlow.addColorStop(0, `rgba(255, 242, 210, ${clamp(coreHeatIntensity * 0.9, 0, 1)})`);
      floorGlow.addColorStop(0.2, `rgba(255, 145, 40, ${clamp(coreHeatIntensity * 0.8, 0, 1)})`);
      floorGlow.addColorStop(0.5, `rgba(215, 55, 15, ${clamp(coreHeatIntensity * 0.5, 0, 1)})`);
      floorGlow.addColorStop(0.8, "rgba(90, 20, 12, 0.2)");
      floorGlow.addColorStop(1, "rgba(20, 10, 12, 0)");

      g.fillStyle = floorGlow;
      g.fillRect(0, 0, w, h);

      // -----------------------------------------------------------------------
      // B. Distant Cavern Wall Silhouettes (Aerial Perspective)
      // -----------------------------------------------------------------------
      for (const rock of rocks) {
        g.fillStyle = rock.depth < 0.5 ? "rgb(28, 18, 20)" : "rgb(15, 10, 12)";
        g.beginPath();
        let first = true;
        for (const pt of rock.points) {
          const s = toScreen(pt.x, pt.y);
          if (first) {
            g.moveTo(s.x, s.y);
            first = false;
          } else {
            g.lineTo(s.x, s.y);
          }
        }
        g.closePath();
        g.fill();

        // Ember-lit lower edge highlights
        g.globalCompositeOperation = "lighter";
        g.strokeStyle = `rgba(240, 100, 30, ${0.25 * rock.depth * (0.5 + 0.5 * heatOpen)})`;
        g.lineWidth = Math.max(1, 2.5 * camScale);
        g.beginPath();
        let eFirst = true;
        for (const pt of rock.bottomEdge) {
          const s = toScreen(pt.x, pt.y);
          if (eFirst) {
            g.moveTo(s.x, s.y);
            eFirst = false;
          } else {
            g.lineTo(s.x, s.y);
          }
        }
        g.stroke();
        g.globalCompositeOperation = "source-over";
      }

      // Aerial haze layer
      const hazeGlow = g.createLinearGradient(0, 0, 0, h);
      hazeGlow.addColorStop(0, "rgba(18, 12, 14, 0.65)");
      hazeGlow.addColorStop(0.5, `rgba(50, 20, 15, ${0.25 * (1 - pull)})`);
      hazeGlow.addColorStop(1, "rgba(15, 10, 12, 0.4)");
      g.fillStyle = hazeGlow;
      g.fillRect(0, 0, w, h);

      // -----------------------------------------------------------------------
      // C. Fissure Network (Pass 1: Wide Red Halo, Pass 2: Hot Core)
      // -----------------------------------------------------------------------
      g.globalCompositeOperation = "lighter";

      // Pass 1: Wider cooler halo
      for (const branch of branches) {
        if (branch.points.length < 2) continue;

        g.beginPath();
        let first = true;
        for (const p of branch.points) {
          const s = toScreen(p.x, p.y);
          if (first) {
            g.moveTo(s.x, s.y);
            first = false;
          } else {
            g.lineTo(s.x, s.y);
          }
        }

        // Convection traveling along fissure length
        const avgArc = branch.points[Math.floor(branch.points.length / 2)].arcLen;
        const pulse = noise1(avgArc * 0.006 - time * 1.6, branch.seed);
        const bright = clamp(0.55 + 0.45 * pulse) * branch.heatBias;

        const baseWidth = (6.0 + branch.depth * -1.5) * camScale;
        g.lineWidth = Math.max(1.5, baseWidth * 3.5);
        g.strokeStyle = `rgba(255, 65, 15, ${0.45 * bright})`;
        g.stroke();
      }

      // Pass 2: Hot narrow core
      for (const branch of branches) {
        if (branch.points.length < 2) continue;

        g.beginPath();
        let first = true;
        for (const p of branch.points) {
          const s = toScreen(p.x, p.y);
          if (first) {
            g.moveTo(s.x, s.y);
            first = false;
          } else {
            g.lineTo(s.x, s.y);
          }
        }

        const avgArc = branch.points[Math.floor(branch.points.length / 2)].arcLen;
        const pulse = noise1(avgArc * 0.006 - time * 1.6, branch.seed);
        const bright = clamp(0.55 + 0.45 * pulse) * branch.heatBias;

        const baseWidth = (4.0 + branch.depth * -1.0) * camScale;
        g.lineWidth = Math.max(1.0, baseWidth * 1.1);
        g.strokeStyle = `rgba(255, 235, 185, ${0.85 * bright})`;
        g.stroke();
      }

      g.globalCompositeOperation = "source-over";

      // -----------------------------------------------------------------------
      // D. Central Crater Pit (Matched to Act 3 PIT anchor at p = 0)
      // -----------------------------------------------------------------------
      const pitScreen = toScreen(craterCenter.x, craterCenter.y);
      const pitRadius = (pitAnchor.size * 0.5) * camScale;

      if (pitRadius > 1) {
        // Outer glow around crater rim
        const craterGlow = g.createRadialGradient(
          pitScreen.x,
          pitScreen.y,
          0,
          pitScreen.x,
          pitScreen.y,
          pitRadius * 2.8,
        );
        craterGlow.addColorStop(0, "rgba(255, 140, 30, 0.7)");
        craterGlow.addColorStop(0.4, "rgba(220, 50, 15, 0.4)");
        craterGlow.addColorStop(1, "rgba(20, 10, 12, 0)");

        g.fillStyle = craterGlow;
        g.beginPath();
        g.arc(pitScreen.x, pitScreen.y, pitRadius * 2.8, 0, Math.PI * 2);
        g.fill();

        // Inner molten pit pool
        const pitPool = g.createRadialGradient(
          pitScreen.x,
          pitScreen.y,
          0,
          pitScreen.x,
          pitScreen.y,
          pitRadius,
        );
        pitPool.addColorStop(0, "rgba(255, 245, 210, 0.98)");
        pitPool.addColorStop(0.35, "rgba(255, 160, 45, 0.9)");
        pitPool.addColorStop(0.75, "rgba(200, 45, 15, 0.7)");
        pitPool.addColorStop(1, "rgba(35, 12, 14, 0.95)");

        g.fillStyle = pitPool;
        g.beginPath();
        g.arc(pitScreen.x, pitScreen.y, pitRadius, 0, Math.PI * 2);
        g.fill();
      }

      // -----------------------------------------------------------------------
      // E. Counter-Motion: Rising Embers & Falling Ash
      // -----------------------------------------------------------------------
      // 1. Rising Embers (buoyant, flickering, lighter)
      g.globalCompositeOperation = "lighter";
      for (const e of embers) {
        const riseTime = f.still ? e.phase : time * e.speed;
        const eyNorm = (e.y - riseTime % 1.0 + 1.0) % 1.0;
        const exNorm = e.x + 0.03 * fbm1(e.phase + time * 0.5, 2, 17) * e.z;

        const ep = toScreen(exNorm, eyNorm);
        // Add vertical smear driven by scroll velocity
        const smearY = vel * 12 * e.z;

        const flicker = f.still ? 0.8 : 0.5 + 0.5 * Math.sin(time * 6.0 + e.phase * 9.0);
        const alpha = clamp(0.7 * e.z * flicker * (1 - eyNorm * 0.5));

        g.fillStyle = `hsla(${e.hue}, 95%, 65%, ${alpha})`;
        g.beginPath();
        g.arc(ep.x, ep.y - smearY, Math.max(0.8, e.size * camScale * 1.2), 0, Math.PI * 2);
        g.fill();
      }
      g.globalCompositeOperation = "source-over";

      // 2. Falling Ash (dark, slow, tumbling, source-over)
      for (const a of ashFlakes) {
        const fallTime = f.still ? a.phase : time * a.fallSpeed;
        const ayNorm = (a.y + fallTime) % 1.0;
        const axNorm = a.x + 0.05 * Math.sin(time * 0.7 + a.phase) * a.z;

        const ap = toScreen(axNorm, ayNorm);
        const rot = f.still ? a.angle : a.angle + time * 1.2;

        g.save();
        g.translate(ap.x, ap.y);
        g.rotate(rot);
        g.fillStyle = `rgba(18, 12, 15, ${0.75 * a.z})`;
        g.fillRect(
          -a.size * 0.5,
          -a.size * a.aspect * 0.5,
          Math.max(1, a.size * camScale),
          Math.max(1, a.size * a.aspect * camScale),
        );
        g.restore();
      }

      // -----------------------------------------------------------------------
      // F. Heat Shimmer Refraction Pass (Offscreen Blit with Horizontal Slices)
      // -----------------------------------------------------------------------
      const main = c2d;
      main.setTransform(1, 0, 0, 1, 0, 0);

      // Clear main canvas with ground color
      main.fillStyle = "rgb(22, 15, 18)";
      main.fillRect(0, 0, canvas.width, canvas.height);

      const shimmerAmp = f.still ? 0 : smooth(norm(f.p, 0.05, 0.85));

      if (shimmerAmp <= 0.005) {
        // Direct blit without refraction
        main.drawImage(offscreen, 0, 0);
      } else {
        const numSlices = 48;
        const sliceH = h / numSlices;
        const sliceHPx = Math.ceil(sliceH * dpr);
        const maxShiftPx = (3 + 12 * (0.4 + 0.6 * heatOpen)) * dpr;

        for (let i = 0; i < numSlices; i++) {
          const srcY = i * sliceH;
          const centerY = srcY + sliceH * 0.5;

          // Displacement noise traveling upward
          const n = fbm1(centerY * 0.012 - time * 2.4, 2, 73);

          // Heat shimmer amplitude peaks near center and with progress
          const distFromCenter = Math.abs(centerY - h * 0.5) / (h * 0.5);
          const prox = 1.0 - clamp(distFromCenter, 0, 0.85);

          const dxPx = n * maxShiftPx * prox * shimmerAmp;
          const srcYPx = Math.floor(srcY * dpr);

          main.drawImage(
            offscreen,
            0,
            srcYPx,
            offscreen.width,
            sliceHPx + 1,
            Math.round(dxPx),
            srcYPx,
            offscreen.width,
            sliceHPx + 1,
          );
        }
      }
    },
  };
}

export const inferno: Act = {
  id: "inferno",
  title: "Inferno",
  caption: "The floor gives way to a vast molten cavern in dark stone.",
  weight: 2.4,
  ground: "oklch(0.10 0.06 28)",
  mark: {
    x: 0.5,
    y: 0.5,
    size: 0.155,
    weight: 900,
    width: 132,
    tracking: -0.032,
    color: "oklch(0.14 0.03 30)",
    shadow:
      "0 0 0.05em oklch(0.75 0.2 55 / 0.9), 0 0 1.2em oklch(0.62 0.23 32 / 0.7)",
    opacity: 1,
  },
  mount,
};
