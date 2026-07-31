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
  /** Normalized distance from crater (0 at center, 1 at periphery). */
  distNorm: number;
}

interface FissureBranch {
  points: FissurePoint[];
  depth: number;
  heatBias: number;
  seed: number;
  dominance: number;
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

  // Dominant major trunks spreading laterally across cavern floor
  const majorAngles = [
    Math.PI - 0.15 + (random() - 0.5) * 0.3,
    0.15 + (random() - 0.5) * 0.3,
    Math.PI * 1.22 + (random() - 0.5) * 0.3,
    Math.PI * 1.78 + (random() - 0.5) * 0.3,
  ];
  for (const angle of majorAngles) {
    growBranch(craterCenter.x, craterCenter.y, angle, 0, 0, 1.0, random() * 100);
  }

  // Secondary minor trunks filling gaps
  const numMinor = 6;
  for (let i = 0; i < numMinor; i++) {
    const angle = (i / numMinor) * Math.PI * 2 + (random() - 0.5) * 0.4;
    growBranch(craterCenter.x, craterCenter.y, angle, 0, 1, 0.65, random() * 100);
  }

  function growBranch(
    startX: number,
    startY: number,
    angle: number,
    depth: number,
    dominance: number,
    heatBias: number,
    branchSeed: number,
  ): void {
    const points: FissurePoint[] = [];
    let cx = startX;
    let cy = startY;
    let currentAngle = angle;
    let totalArc = 0;

    const maxSteps =
      dominance === 0
        ? 28 + Math.floor(random() * 8)
        : depth === 0
          ? 14 + Math.floor(random() * 6)
          : 8;
    const stepDist = (dominance === 0 ? 0.024 : 0.018) + random() * 0.012;

    points.push({
      x: cx,
      y: cy,
      arcLen: 0,
      widthScale: dominance === 0 ? 1.2 : depth === 0 ? 0.7 : 0.4,
      distNorm: 0,
    });

    for (let step = 1; step <= maxSteps; step++) {
      currentAngle += (random() - 0.5) * 0.4;
      // Ground-plane lateral bias: expand horizontal, compress vertical
      const dx = Math.cos(currentAngle) * stepDist * 1.6;
      const dy = Math.sin(currentAngle) * stepDist * 0.6;
      cx += dx;
      cy += dy;

      totalArc += stepDist * 1000;
      const taperBase = dominance === 0 ? 1.2 : depth === 0 ? 0.7 : 0.4;
      const taper = (1 - (step / maxSteps) * 0.75) * taperBase;

      points.push({
        x: cx,
        y: cy,
        arcLen: totalArc,
        widthScale: Math.max(0.12, taper),
        distNorm: 0,
      });

      if (depth < 2 && step > 3 && random() < (dominance === 0 ? 0.35 : 0.22)) {
        const side = random() > 0.5 ? 1 : -1;
        const branchAngle = currentAngle + side * (0.6 + random() * 0.5);
        growBranch(cx, cy, branchAngle, depth + 1, dominance + 1, heatBias * 0.7, random() * 100);
      }
    }

    branches.push({
      points,
      depth,
      heatBias,
      seed: branchSeed,
      dominance,
    });
  }

  // Compute normalized distances from crater for progressive outward reveal
  let maxRawDist = 0.001;
  for (const b of branches) {
    for (const p of b.points) {
      const d = Math.hypot(p.x - craterCenter.x, (p.y - craterCenter.y) * 1.6);
      if (d > maxRawDist) maxRawDist = d;
    }
  }
  for (const b of branches) {
    for (const p of b.points) {
      p.distNorm = Math.hypot(p.x - craterCenter.x, (p.y - craterCenter.y) * 1.6) / maxRawDist;
    }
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
      const effectiveP = f.still ? 0.60 : f.p;

      // Progress norms for camera pull back, element reveals, and heat convergence
      const pull = smooth(norm(effectiveP, 0.03, 0.55));
      const backdropAlpha = smooth(norm(effectiveP, 0.03, 0.35));
      const rockAlpha = smooth(norm(effectiveP, 0.08, 0.42));
      const pitReveal = smooth(norm(effectiveP, 0.03, 0.35));
      const fissureReveal = smooth(norm(effectiveP, 0.03, 0.45));
      const emberAlpha = smooth(norm(effectiveP, 0.08, 0.38));
      const ashAlpha = smooth(norm(effectiveP, 0.12, 0.45));

      const heatOpen = smooth(norm(effectiveP, 0.30, 0.78));
      const exitConverge = smooth(norm(effectiveP, 0.72, 1.0));

      // Match cut glow opacity: 1.0 at p <= 0.03 (matching Act 3 final frame), fades as cavern blooms
      const matchCutAlpha = 1.0 - smooth(norm(effectiveP, 0.03, 0.30));

      // Camera transformation
      // At p <= 0.03: Matches PIT anchor exactly at (0.5w, 0.72h) with size 0.4*min(w,h)
      const pitAnchor = resolve(PIT, w, h);
      const camScale = lerpExp(1.0, 0.24, pull);

      const targetX = w * 0.5;
      const targetY = lerp(pitAnchor.cy, h * 0.52, pull);

      function toScreen(wx: number, wy: number): { x: number; y: number } {
        return {
          x: (wx * w - targetX) * camScale + targetX,
          y: (wy * h - targetY) * camScale + targetY,
        };
      }

      // Base background fill: volcanic dark black
      g.fillStyle = "rgb(15, 10, 12)";
      g.fillRect(0, 0, w, h);

      // -----------------------------------------------------------------------
      // Entrance Match Cut Glow (p <= 0.03: matches Act 3's final frame)
      // -----------------------------------------------------------------------
      if (matchCutAlpha > 0.001) {
        const glowR = pitAnchor.size * 0.65;
        const matchGrad = g.createRadialGradient(
          pitAnchor.cx,
          pitAnchor.cy,
          0,
          pitAnchor.cx,
          pitAnchor.cy,
          glowR,
        );
        matchGrad.addColorStop(0.0, `rgba(240, 90, 20, ${(0.92 * matchCutAlpha).toFixed(3)})`);
        matchGrad.addColorStop(0.4, `rgba(180, 50, 15, ${(0.60 * matchCutAlpha).toFixed(3)})`);
        matchGrad.addColorStop(1.0, "rgba(15, 10, 12, 0)");

        g.fillStyle = matchGrad;
        g.beginPath();
        g.arc(pitAnchor.cx, pitAnchor.cy, glowR, 0, Math.PI * 2);
        g.fill();
      }

      // -----------------------------------------------------------------------
      // A. Floor Ambient Heat & Backdrop for Wordmark Silhouette
      // -----------------------------------------------------------------------
      if (backdropAlpha > 0.001) {
        const minDim = Math.min(w, h);
        const centerGlowR = minDim * (0.2 + 0.55 * heatOpen + 0.25 * exitConverge);
        const coreHeatIntensity = (0.3 + 0.55 * heatOpen + 0.6 * exitConverge) * backdropAlpha;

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
        floorGlow.addColorStop(0.8, `rgba(90, 20, 12, ${(0.2 * backdropAlpha).toFixed(3)})`);
        floorGlow.addColorStop(1, "rgba(15, 10, 12, 0)");

        g.fillStyle = floorGlow;
        g.fillRect(0, 0, w, h);
      }

      // -----------------------------------------------------------------------
      // B. Distant Cavern Wall Silhouettes (Aerial Perspective)
      // -----------------------------------------------------------------------
      if (rockAlpha > 0.001) {
        g.save();
        g.globalAlpha = rockAlpha;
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
        g.restore();
      }

      // -----------------------------------------------------------------------
      // C. Fissure Network (Major/Minor Hierarchy, Outward Reveal, Aerial Perspective)
      // -----------------------------------------------------------------------
      if (fissureReveal > 0.001) {
        g.globalCompositeOperation = "lighter";
        for (let pass = 1; pass <= 2; pass++) {
          for (const branch of branches) {
            if (branch.points.length < 2) continue;

            for (let i = 0; i < branch.points.length - 1; i++) {
              const p1 = branch.points[i];
              const p2 = branch.points[i + 1];

              // Outward propagation from crater gate
              const segDistNorm = (p1.distNorm + p2.distNorm) * 0.5;
              const segReveal = smooth(norm(fissureReveal, segDistNorm * 0.55, segDistNorm * 0.55 + 0.35));
              if (segReveal <= 0.001) continue;

              const s1 = toScreen(p1.x, p1.y);
              const s2 = toScreen(p2.x, p2.y);

              // Aerial perspective attenuation: higher up in frame (smaller s.y) = thinner, dimmer
              const avgY = (s1.y + s2.y) * 0.5;
              const aerial = clamp(avgY / (h * 0.85), 0.25, 1.0);

              // Traveling convection noise along fissure
              const pulse = noise1(p1.arcLen * 0.006 - time * 1.6, branch.seed);
              const bright = clamp(0.55 + 0.45 * pulse) * branch.heatBias * segReveal * aerial;

              if (pass === 1) {
                // Pass 1: Wide red halo
                const baseWidth = (7.0 - branch.dominance * 2.0) * camScale * lerp(0.5, 1.0, aerial);
                g.lineWidth = Math.max(1.2, baseWidth * 2.8);
                g.strokeStyle = `rgba(255, 60, 15, ${(0.40 * bright).toFixed(3)})`;
                g.beginPath();
                g.moveTo(s1.x, s1.y);
                g.lineTo(s2.x, s2.y);
                g.stroke();
              } else {
                // Pass 2: Hot white-yellow core
                const baseWidth = (4.5 - branch.dominance * 1.4) * p1.widthScale * camScale * lerp(0.5, 1.0, aerial);
                g.lineWidth = Math.max(0.8, baseWidth * 1.0);
                g.strokeStyle = `rgba(255, 235, 180, ${(0.85 * bright).toFixed(3)})`;
                g.beginPath();
                g.moveTo(s1.x, s1.y);
                g.lineTo(s2.x, s2.y);
                g.stroke();
              }
            }
          }
        }
        g.globalCompositeOperation = "source-over";
      }

      // -----------------------------------------------------------------------
      // D. Central Crater Pit (Perspectival Pit Mouth with Light from Below)
      // -----------------------------------------------------------------------
      if (pitReveal > 0.001) {
        const pitScreen = toScreen(craterCenter.x, craterCenter.y);
        const rx = (pitAnchor.size * 0.5) * camScale;
        const ry = rx * 0.46; // Flattened ellipse in perspective

        if (rx > 1) {
          g.save();
          g.globalAlpha = pitReveal;

          // 1. Escaping light spilling outward across surrounding floor
          const spillRx = rx * 2.6;
          const spillRy = ry * 2.2;
          g.save();
          g.translate(pitScreen.x, pitScreen.y);
          g.scale(1.0, spillRy / spillRx);
          const spillGlow = g.createRadialGradient(0, 0, 0, 0, 0, spillRx);
          spillGlow.addColorStop(0.0, "rgba(255, 130, 25, 0.75)");
          spillGlow.addColorStop(0.35, "rgba(210, 45, 12, 0.45)");
          spillGlow.addColorStop(0.7, "rgba(90, 18, 10, 0.18)");
          spillGlow.addColorStop(1.0, "rgba(15, 10, 12, 0)");
          g.fillStyle = spillGlow;
          g.beginPath();
          g.arc(0, 0, spillRx, 0, Math.PI * 2);
          g.fill();
          g.restore();

          // 2. Concentric ellipses stepping inward and downward into deep heat
          const depthNoise = noise1(time * 0.8, 123) * 0.12;

          const pitSteps = [
            // Outer Dark Rim / Lip (hard dark mouth edge)
            { rxScale: 1.0, ryScale: 1.0, yOff: 0.0, color: "rgba(12, 8, 10, 0.98)" },
            // Upper interior shaft wall
            { rxScale: 0.86, ryScale: 0.84, yOff: ry * 0.08, color: "rgba(85, 16, 12, 0.96)" },
            // Deep interior wall
            { rxScale: 0.68, ryScale: 0.65, yOff: ry * 0.16, color: "rgba(185, 35, 10, 0.98)" },
            // Magma pool level
            {
              rxScale: 0.46,
              ryScale: 0.42,
              yOff: ry * 0.22,
              color: `rgba(255, 105, 20, ${(0.98 + depthNoise).toFixed(2)})`,
            },
            // White-hot core at bottom
            {
              rxScale: 0.22,
              ryScale: 0.20,
              yOff: ry * 0.27,
              color: "rgba(255, 245, 210, 1.0)",
            },
          ];

          for (const step of pitSteps) {
            g.fillStyle = step.color;
            g.beginPath();
            g.ellipse(
              pitScreen.x,
              pitScreen.y + step.yOff,
              rx * step.rxScale,
              ry * step.ryScale,
              0,
              0,
              Math.PI * 2,
            );
            g.fill();
          }

          // Hard cool dark rim outline around outer lip
          g.strokeStyle = "rgba(8, 5, 7, 0.95)";
          g.lineWidth = Math.max(1.5, 3.5 * camScale);
          g.beginPath();
          g.ellipse(pitScreen.x, pitScreen.y, rx, ry, 0, 0, Math.PI * 2);
          g.stroke();

          g.restore();
        }
      }

      // -----------------------------------------------------------------------
      // E. Counter-Motion: Rising Embers & Falling Ash
      // -----------------------------------------------------------------------
      // 1. Rising Embers (buoyant, flickering, lighter)
      if (emberAlpha > 0.001) {
        g.globalCompositeOperation = "lighter";
        for (const e of embers) {
          const riseTime = f.still ? e.phase : time * e.speed;
          const eyNorm = (e.y - riseTime % 1.0 + 1.0) % 1.0;
          const exNorm = e.x + 0.03 * fbm1(e.phase + time * 0.5, 2, 17) * e.z;

          const ep = toScreen(exNorm, eyNorm);
          const smearY = vel * 12 * e.z;

          const flicker = f.still ? 0.8 : 0.5 + 0.5 * Math.sin(time * 6.0 + e.phase * 9.0);
          const alpha = clamp(0.75 * e.z * flicker * (1 - eyNorm * 0.5) * emberAlpha);

          g.fillStyle = `hsla(${e.hue}, 95%, 65%, ${alpha})`;
          g.beginPath();
          g.arc(ep.x, ep.y - smearY, Math.max(0.8, e.size * camScale * 1.2), 0, Math.PI * 2);
          g.fill();
        }
        g.globalCompositeOperation = "source-over";
      }

      // 2. Falling Ash (dark, slow, tumbling, source-over)
      if (ashAlpha > 0.001) {
        for (const a of ashFlakes) {
          const fallTime = f.still ? a.phase : time * a.fallSpeed;
          const ayNorm = (a.y + fallTime) % 1.0;
          const axNorm = a.x + 0.05 * Math.sin(time * 0.7 + a.phase) * a.z;

          const ap = toScreen(axNorm, ayNorm);
          const rot = f.still ? a.angle : a.angle + time * 1.2;

          g.save();
          g.translate(ap.x, ap.y);
          g.rotate(rot);
          g.fillStyle = `rgba(18, 12, 15, ${(0.75 * a.z * ashAlpha).toFixed(3)})`;
          g.fillRect(
            -a.size * 0.5,
            -a.size * a.aspect * 0.5,
            Math.max(1, a.size * camScale),
            Math.max(1, a.size * a.aspect * camScale),
          );
          g.restore();
        }
      }

      // -----------------------------------------------------------------------
      // F. Heat Shimmer Refraction Pass (Offscreen Blit with Horizontal Slices)
      // -----------------------------------------------------------------------
      const main = c2d;
      main.setTransform(1, 0, 0, 1, 0, 0);

      main.fillStyle = "rgb(15, 10, 12)";
      main.fillRect(0, 0, canvas.width, canvas.height);

      const shimmerAmp = f.still
        ? 0
        : smooth(norm(effectiveP, 0.08, 0.85)) * smooth(norm(effectiveP, 0.03, 0.20));

      if (shimmerAmp <= 0.005) {
        main.drawImage(offscreen, 0, 0);
      } else {
        const numSlices = 48;
        const sliceH = h / numSlices;
        const sliceHPx = Math.ceil(sliceH * dpr);
        const maxShiftPx = (3 + 12 * (0.4 + 0.6 * heatOpen)) * dpr;

        for (let i = 0; i < numSlices; i++) {
          const srcY = i * sliceH;
          const centerY = srcY + sliceH * 0.5;

          const n = fbm1(centerY * 0.012 - time * 2.4, 2, 73);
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
