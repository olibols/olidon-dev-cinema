/**
 * PLATE -- act 6 of 7: the page's memory act, and the last world before stillness.
 *
 * A copperplate-engraved chart of a coast that may not exist, drawn by someone
 * who did not come back. Modeled on 18th-century intaglio engraving and
 * Admiralty charts: real burin technique, parallel hatching geometry, ink relief,
 * plate mark and wiping tone.
 *
 * Hand-off contract: across `p > 0.8`, the camera drifts so that the point at the
 * mark's position (0.5, 0.52) lands on a deeply cross-hatched dark cartouche
 * field of solid ink. The hard-edged rectangular iris of `.dev`'s period opens out
 * of this solid dark ink into act 7's dark room.
 */
import { clamp, fbm1, lerp, lerpExp, norm, smooth } from "../engine/ease";
import type { Act, ActContext, ActHandle, Frame } from "../engine/types";

// Chart space dimensions (units in fixed chart coordinate space)
const CW = 2000;
const CH = 1400;

// The mark's position (0.5, 0.52) maps to this chart coordinate
const MARK_TARGET_X = CW * 0.5;
const MARK_TARGET_Y = CH * 0.52;

interface Point {
  x: number;
  y: number;
}

interface Sounding {
  x: number;
  y: number;
  depth: number;
}

function mount(ctx: ActContext): ActHandle {
  const canvas = document.createElement("canvas");
  const c2d = canvas.getContext("2d", { alpha: false });
  if (!c2d) throw new Error("2d context unavailable");
  ctx.layer.appendChild(canvas);

  let w = ctx.width;
  let h = ctx.height;
  let dpr = ctx.dpr;

  const rng = ctx.random;

  // ---------------------------------------------------------------------------
  // GEOMETRY GENERATION (at mount, deterministic via ctx.random)
  // ---------------------------------------------------------------------------

  // 1. Coastline Generation (midpoint displacement / fBm polar walk)
  const coastCenter: Point = { x: 1040, y: 640 };
  const coastPoints: Point[] = [];
  const numCoastSteps = 360;

  for (let i = 0; i < numCoastSteps; i++) {
    const angle = (i / numCoastSteps) * Math.PI * 2;

    // Base geological shape: main landmass with headlands and deep bays
    const baseR =
      460 +
      160 * Math.sin(2 * angle - 0.4) +
      110 * Math.cos(3 * angle + 0.8) +
      55 * Math.sin(5 * angle);

    // fBm noise walk for natural coastline fractal detail
    const noiseVal =
      75 * fbm1(angle * 2.8, 4, 12) +
      30 * fbm1(angle * 7.5, 3, 42) +
      12 * fbm1(angle * 16.0, 2, 99);

    const r = Math.max(180, baseR + noiseVal);
    coastPoints.push({
      x: coastCenter.x + r * Math.cos(angle),
      y: coastCenter.y + r * Math.sin(angle),
    });
  }

  // Offshore Islands (3 distinct small island landmasses)
  const islands: Point[][] = [
    // Northwest island
    generateIsland({ x: 420, y: 340 }, 45, 18, 5, rng),
    // Southeast island chain
    generateIsland({ x: 1620, y: 920 }, 55, 22, 6, rng),
    // Deep water islet
    generateIsland({ x: 1540, y: 380 }, 32, 12, 7, rng),
  ];

  // Helper for generating small islands
  function generateIsland(
    center: Point,
    baseRadius: number,
    noiseAmp: number,
    seed: number,
    randomFn: () => number,
  ): Point[] {
    const pts: Point[] = [];
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const n = noiseAmp * fbm1(a * 3, 3, seed + Math.floor(randomFn() * 100));
      const r = baseRadius + n;
      pts.push({
        x: center.x + r * Math.cos(a),
        y: center.y + r * Math.sin(a),
      });
    }
    return pts;
  }

  // Point-in-polygon test (ray casting)
  function isInsidePoly(pt: Point, poly: Point[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x,
        yi = poly[i].y;
      const xj = poly[j].x,
        yj = poly[j].y;
      const intersect =
        yi > pt.y !== yj > pt.y &&
        pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // Distance from point to coastline
  function distToCoast(pt: Point): number {
    let minD = Infinity;
    for (let i = 0; i < coastPoints.length; i++) {
      const p = coastPoints[i];
      const dx = pt.x - p.x;
      const dy = pt.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d < minD) minD = d;
    }
    return minD;
  }

  // 2. Sea Bathymetry Contours (concentric offset curves)
  const seaContourDistances = [
    8, 18, 30, 44, 62, 84, 110, 140, 176, 218, 266, 320, 382,
  ];

  // 3. Depth Soundings (numerals placed in sea)
  const soundings: Sounding[] = [];
  const soundingGridCount = 75;

  for (let i = 0; i < soundingGridCount; i++) {
    const sx = 120 + rng() * (CW - 240);
    const sy = 100 + rng() * (CH - 200);
    const pt = { x: sx, y: sy };

    // Only place soundings in sea (outside land polygon & islands)
    if (!isInsidePoly(pt, coastPoints) && !islands.some((isl) => isInsidePoly(pt, isl))) {
      const d = distToCoast(pt);
      if (d > 25) {
        // Depth grows with distance from coast
        const depthVal = Math.round(3 + (d / 15) ** 1.35 + rng() * 4);
        soundings.push({ x: sx, y: sy, depth: depthVal });
      }
    }
  }

  // 4. Rhumb Line Network Nodes
  const rhumbNodes: Point[] = [
    { x: 520, y: 440 },
    { x: 1560, y: 880 },
  ];

  // ---------------------------------------------------------------------------
  // OFFSCREEN CANVAS PRE-RENDERING (bakes heavy intaglio geometry once)
  // ---------------------------------------------------------------------------
  const bakeCanvas = document.createElement("canvas");
  bakeCanvas.width = CW;
  bakeCanvas.height = CH;
  const bg = bakeCanvas.getContext("2d", { alpha: false });
  if (!bg) throw new Error("Offscreen context unavailable");

  function drawEngravedPlate() {
    if (!bg) return;

    // Palette: warm ink-black ground & pale ochre ink
    const paperColor = "#1a1714"; // oklch(0.14 0.015 70) warm copper ground
    const plateMarkColor = "rgba(225, 210, 185, 0.12)";
    const plateMarkShadow = "rgba(10, 8, 6, 0.8)";
    const inkColor = "#e6dac3"; // Pale ochre ink
    const inkHighlightColor = "rgba(255, 248, 230, 0.35)"; // Proud ink specular edge

    // 1. Paper / Copperplate Base
    bg.fillStyle = paperColor;
    bg.fillRect(0, 0, CW, CH);

    // 2. Plate Tone (uneven low-alpha ink wiped across plate)
    bg.save();
    bg.globalCompositeOperation = "lighter";
    for (let i = 0; i < 5; i++) {
      const grad = bg.createLinearGradient(
        rng() * CW,
        0,
        rng() * CW,
        CH,
      );
      grad.addColorStop(0, "rgba(40, 32, 24, 0)");
      grad.addColorStop(0.5, `rgba(45, 36, 28, ${0.04 + rng() * 0.04})`);
      grad.addColorStop(1, "rgba(40, 32, 24, 0)");
      bg.fillStyle = grad;
      bg.fillRect(0, 0, CW, CH);
    }
    bg.restore();

    // 3. Plate Mark (Embossed rectangle from heavy copperplate pressure, slightly rotated)
    bg.save();
    bg.translate(CW * 0.5, CH * 0.5);
    bg.rotate(0.005); // 0.3 degree tilt relative to paper grid
    bg.translate(-CW * 0.5, -CH * 0.5);

    const pmX = 60;
    const pmY = 45;
    const pmW = CW - 120;
    const pmH = CH - 90;

    // Embossed plate edge shadow & highlight
    bg.lineWidth = 2.5;
    bg.strokeStyle = plateMarkShadow;
    bg.strokeRect(pmX, pmY, pmW, pmH);

    bg.lineWidth = 1.5;
    bg.strokeStyle = plateMarkColor;
    bg.strokeRect(pmX + 1.5, pmY + 1.5, pmW - 3, pmH - 3);

    // 4. Graticule & Border Frame
    const frameX = 100;
    const frameY = 80;
    const frameW = CW - 200;
    const frameH = CH - 160;

    // Outer double border line
    strokePathWithHighlight(bg, () => {
      bg.strokeRect(frameX, frameY, frameW, frameH);
      bg.strokeRect(frameX + 8, frameY + 8, frameW - 16, frameH - 16);
    }, inkColor, inkHighlightColor, 1.2);

    // Graticule Tick Marks along inner border
    bg.strokeStyle = inkColor;
    bg.lineWidth = 0.8;
    bg.beginPath();
    // Top & Bottom ticks
    for (let x = frameX + 8; x <= frameX + frameW - 8; x += 12) {
      const isMajor = (x - (frameX + 8)) % 60 === 0;
      const len = isMajor ? 10 : 5;
      bg.moveTo(x, frameY + 8);
      bg.lineTo(x, frameY + 8 + len);
      bg.moveTo(x, frameY + frameH - 8);
      bg.lineTo(x, frameY + frameH - 8 - len);
    }
    // Left & Right ticks
    for (let y = frameY + 8; y <= frameY + frameH - 8; y += 12) {
      const isMajor = (y - (frameY + 8)) % 60 === 0;
      const len = isMajor ? 10 : 5;
      bg.moveTo(frameX + 8, y);
      bg.lineTo(frameX + 8 + len, y);
      bg.moveTo(frameX + frameW - 8, y);
      bg.lineTo(frameX + frameW - 8 - len, y);
    }
    bg.stroke();

    // Graticule Coordinates Text
    bg.fillStyle = inkColor;
    bg.font = "11px Faustina, serif";
    bg.textAlign = "center";
    bg.textBaseline = "middle";
    bg.fillText("51° 20' N", CW * 0.5, frameY - 14);
    bg.fillText("51° 10' N", CW * 0.5, frameY + frameH + 14);

    bg.restore(); // Restore plate rotation transform

    // 5. Rhumb Line Network (faint navigation lines radiating across chart)
    bg.save();
    bg.strokeStyle = "rgba(230, 218, 195, 0.22)";
    bg.lineWidth = 0.6;
    bg.beginPath();
    for (const node of rhumbNodes) {
      const numLines = 16;
      for (let i = 0; i < numLines; i++) {
        const ang = (i / numLines) * Math.PI * 2;
        bg.moveTo(node.x, node.y);
        bg.lineTo(
          node.x + 2200 * Math.cos(ang),
          node.y + 2200 * Math.sin(ang),
        );
      }
    }
    bg.stroke();
    bg.restore();

    // 6. Sea Bathymetric Contours (concentric offset lines following coast)
    bg.save();
    strokePathWithHighlight(bg, () => {
      for (let dIdx = 0; dIdx < seaContourDistances.length; dIdx++) {
        const dist = seaContourDistances[dIdx];
        bg.lineWidth = Math.max(0.4, 0.9 - dIdx * 0.04);

        // Render coastline offset contour
        bg.beginPath();
        for (let i = 0; i < numCoastSteps; i++) {
          const p = coastPoints[i];
          const ang = (i / numCoastSteps) * Math.PI * 2;
          const cx = p.x + dist * Math.cos(ang);
          const cy = p.y + dist * Math.sin(ang);

          if (i === 0) bg.moveTo(cx, cy);
          else bg.lineTo(cx, cy);
        }
        bg.closePath();
        bg.stroke();

        // Render island offset contours
        for (const isl of islands) {
          bg.beginPath();
          for (let i = 0; i < isl.length; i++) {
            const p = isl[i];
            const ang = (i / isl.length) * Math.PI * 2;
            const ix = p.x + dist * 0.6 * Math.cos(ang);
            const iy = p.y + dist * 0.6 * Math.sin(ang);
            if (i === 0) bg.moveTo(ix, iy);
            else bg.lineTo(ix, iy);
          }
          bg.closePath();
          bg.stroke();
        }
      }
    }, inkColor, inkHighlightColor, 0.7);
    bg.restore();

    // 7. Landmass & Island Interiors (Hatching as a system)
    // Engravers describe form with parallel burin lines whose SPACING and WEIGHT
    // encode tone: 1 pass for light tone, 2 passes for mid, 3 passes for dark.

    // Draw main coastline boundary
    strokePathWithHighlight(bg, () => {
      bg.beginPath();
      for (let i = 0; i < coastPoints.length; i++) {
        const p = coastPoints[i];
        if (i === 0) bg.moveTo(p.x, p.y);
        else bg.lineTo(p.x, p.y);
      }
      bg.closePath();
      bg.stroke();

      // Island boundaries
      for (const isl of islands) {
        bg.beginPath();
        for (let i = 0; i < isl.length; i++) {
          const p = isl[i];
          if (i === 0) bg.moveTo(p.x, p.y);
          else bg.lineTo(p.x, p.y);
        }
        bg.closePath();
        bg.stroke();
      }
    }, inkColor, inkHighlightColor, 1.4);

    // Hatch land interior
    bg.save();
    // Clip to land polygon
    bg.beginPath();
    for (let i = 0; i < coastPoints.length; i++) {
      const p = coastPoints[i];
      if (i === 0) bg.moveTo(p.x, p.y);
      else bg.lineTo(p.x, p.y);
    }
    bg.closePath();
    bg.clip();

    // Land Tonal Pass 1: Light tone (single parallel hatch across whole land)
    drawHatchPass(bg, -0.6, 14, 0.6, inkColor);

    // Land Tonal Pass 2: Mid tone (cross-hatch on high ground / slope interior)
    bg.beginPath();
    // Inner high ground contour for mid-tone clipping
    for (let i = 0; i < numCoastSteps; i++) {
      const p = coastPoints[i];
      const dx = coastCenter.x - p.x;
      const dy = coastCenter.y - p.y;
      const mx = p.x + dx * 0.35;
      const my = p.y + dy * 0.35;
      if (i === 0) bg.moveTo(mx, my);
      else bg.lineTo(mx, my);
    }
    bg.closePath();
    bg.clip();
    drawHatchPass(bg, 0.7, 9, 0.95, inkColor);

    // Land Tonal Pass 3: Dark tone (triple hatch on high ridge peaks)
    bg.beginPath();
    for (let i = 0; i < numCoastSteps; i++) {
      const p = coastPoints[i];
      const dx = coastCenter.x - p.x;
      const dy = coastCenter.y - p.y;
      const rx = p.x + dx * 0.62;
      const ry = p.y + dy * 0.62;
      if (i === 0) bg.moveTo(rx, ry);
      else bg.lineTo(rx, ry);
    }
    bg.closePath();
    bg.clip();
    drawHatchPass(bg, 1.45, 5, 1.3, inkColor);

    bg.restore(); // Restore land clip

    // 8. Soundings (Depth numerals scattered across water)
    bg.save();
    bg.font = "11px Faustina, serif";
    bg.fillStyle = inkColor;
    bg.textAlign = "center";
    bg.textBaseline = "middle";
    for (const s of soundings) {
      bg.fillText(s.depth.toString(), s.x, s.y);
    }
    bg.restore();

    // 9. Hand-off Target Cartouche (Solid Ink Anchor at 0.5, 0.52 -> MARK_TARGET_X, Y)
    // The engine opens the iris through solid dark ink at (0.5, 0.52).
    // We construct a heavily cross-hatched dark cartouche shield exactly here.
    bg.save();
    const cartW = 220;
    const cartH = 140;
    const cartX = MARK_TARGET_X - cartW * 0.5;
    const cartY = MARK_TARGET_Y - cartH * 0.5;

    // Cartouche frame border
    strokePathWithHighlight(bg, () => {
      bg.strokeRect(cartX, cartY, cartW, cartH);
      bg.strokeRect(cartX + 6, cartY + 6, cartW - 12, cartH - 12);
    }, inkColor, inkHighlightColor, 1.4);

    // Ultra-dense triple cross-hatching inside cartouche field (creates solid ink target)
    bg.save();
    bg.beginPath();
    bg.rect(cartX + 6, cartY + 6, cartW - 12, cartH - 12);
    bg.clip();

    drawHatchPass(bg, -0.6, 2.8, 1.5, inkColor);
    drawHatchPass(bg, 0.7, 2.8, 1.5, inkColor);
    drawHatchPass(bg, 1.45, 2.5, 1.6, inkColor);

    // Cartouche Engraved Text Inscription
    bg.font = "12px Faustina, serif";
    bg.fillStyle = "#1a1714"; // Etched negative text carved into dense ink field
    bg.textAlign = "center";
    bg.textBaseline = "middle";
    bg.fillText("TERRA INCOGNITA", MARK_TARGET_X, MARK_TARGET_Y - 14);
    bg.font = "10px Faustina, serif";
    bg.fillText("AD 1784", MARK_TARGET_X, MARK_TARGET_Y + 16);

    bg.restore(); // Restore cartouche clip
    bg.restore();
  }

  // Helper for 3D intaglio proud-ink offset highlights
  function strokePathWithHighlight(
    context: CanvasRenderingContext2D,
    pathFn: () => void,
    strokeColor: string,
    highlightColor: string,
    width: number,
  ) {
    // 1st pass: Hairline lighter offset highlight (dry-point copperplate relief)
    context.save();
    context.translate(0.6, 0.6);
    context.strokeStyle = highlightColor;
    context.lineWidth = width;
    pathFn();
    context.restore();

    // 2nd pass: Dark burin ink stroke
    context.save();
    context.strokeStyle = strokeColor;
    context.lineWidth = width;
    pathFn();
    context.restore();
  }

  // Helper for drawing parallel burin hatch lines across a region
  function drawHatchPass(
    context: CanvasRenderingContext2D,
    angle: number,
    spacing: number,
    strokeWidth: number,
    color: string,
  ) {
    context.save();
    context.strokeStyle = color;
    context.lineWidth = strokeWidth;

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const diag = Math.hypot(CW, CH);

    context.beginPath();
    for (let d = -diag; d <= diag; d += spacing) {
      // Line perpendicular to angle at distance d from origin
      const x0 = d * cosA - diag * sinA;
      const y0 = d * sinA + diag * cosA;
      const x1 = d * cosA + diag * sinA;
      const y1 = d * sinA - diag * cosA;

      context.moveTo(x0, y0);
      context.lineTo(x1, y1);
    }
    context.stroke();
    context.restore();
  }

  // Initial bake of the engraved chart
  drawEngravedPlate();

  // ---------------------------------------------------------------------------
  // RESIZE & RENDER LOOP
  // ---------------------------------------------------------------------------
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

      const t = f.still ? 0 : f.time;

      // Progress mapping
      const pNorm = clamp(norm(f.p, -0.1, 1.1), 0, 1);

      // Camera convergence: across p > 0.72, camera drifts precisely onto the
      // dark cartouche target at MARK_TARGET_X, Y so the period iris opens out of
      // solid ink into act 7's dark room.
      const converge = smooth(norm(f.p, 0.7, 0.98));

      // Camera target position on chart
      const startCamX = CW * 0.44;
      const startCamY = CH * 0.44;
      const targetCamX = MARK_TARGET_X;
      const targetCamY = MARK_TARGET_Y;

      // Smooth handheld camera drift (disabled when still)
      const driftX = f.still ? 0 : fbm1(t * 0.12, 2, 10) * 14;
      const driftY = f.still ? 0 : fbm1(t * 0.14, 2, 20) * 14;

      const camX = lerp(startCamX, targetCamX, converge) + driftX;
      const camY = lerp(startCamY, targetCamY, converge) + driftY;

      // Scale zoom: lerpExp for multiplicative camera zoom
      const fitScale = Math.max(w / CW, h / CH);
      const zoomFactor = lerpExp(1.0, 1.25, pNorm);
      const scale = fitScale * zoomFactor;

      // Fill background
      g.fillStyle = "#14110e";
      g.fillRect(0, 0, w, h);

      // Render baked engraved plate canvas with camera transformation
      g.save();
      g.translate(w * 0.5, h * 0.52); // Align center with mark position
      g.scale(scale, scale);
      g.translate(-camX, -camY);

      // Draw the baked intaglio plate
      g.drawImage(bakeCanvas, 0, 0);
      g.restore();

      // Velocity motion smear (if scroll speed is high)
      if (!f.still && Math.abs(f.velocity) > 0.05) {
        const smearAlpha = Math.min(0.25, Math.abs(f.velocity) * 0.08);
        const smearOffset = f.velocity * 6;

        g.save();
        g.globalAlpha = smearAlpha;
        g.translate(w * 0.5, h * 0.52 + smearOffset);
        g.scale(scale, scale);
        g.translate(-camX, -camY);
        g.drawImage(bakeCanvas, 0, 0);
        g.restore();
      }

      // -----------------------------------------------------------------------
      // DYNAMIC LIGHTING & RAKING LIGHT SHEEN
      // Single off-axis warm lamp light with falloff + raking specular sheen
      // -----------------------------------------------------------------------
      const lampX = f.still ? w * 0.3 : w * (0.32 + 0.18 * Math.sin(t * 0.22));
      const lampY = f.still ? h * 0.2 : h * (0.2 + 0.1 * Math.cos(t * 0.18));
      const maxDim = Math.max(w, h);

      // 1. Lamp Light Falloff (prevents flat scan look)
      const lampGrad = g.createRadialGradient(
        lampX,
        lampY,
        maxDim * 0.1,
        w * 0.5,
        h * 0.5,
        maxDim * 0.95,
      );
      lampGrad.addColorStop(0, "rgba(255, 246, 225, 0.16)");
      lampGrad.addColorStop(0.45, "rgba(180, 155, 120, 0.04)");
      lampGrad.addColorStop(1, "rgba(12, 10, 8, 0.65)");

      g.fillStyle = lampGrad;
      g.fillRect(0, 0, w, h);

      // 2. Raking Specular Sheen (sweeps across canvas catching engraved lines)
      if (!f.still) {
        g.save();
        g.globalCompositeOperation = "lighter";

        const sheenAng = t * 0.15;
        const sx0 = w * 0.5 + Math.cos(sheenAng) * w * 0.6;
        const sy0 = h * 0.5 + Math.sin(sheenAng) * h * 0.6;
        const sx1 = w * 0.5 - Math.cos(sheenAng) * w * 0.6;
        const sy1 = h * 0.5 - Math.sin(sheenAng) * h * 0.6;

        const sheenGrad = g.createLinearGradient(sx0, sy0, sx1, sy1);
        sheenGrad.addColorStop(0, "rgba(255, 240, 210, 0)");
        sheenGrad.addColorStop(0.5, "rgba(255, 245, 220, 0.055)");
        sheenGrad.addColorStop(1, "rgba(255, 240, 210, 0)");

        g.fillStyle = sheenGrad;
        g.fillRect(0, 0, w, h);
        g.restore();
      }
    },
  };
}

export const plate: Act = {
  id: "plate",
  title: "Plate",
  caption: "A coast drawn by someone who did not return.",
  weight: 2.6,
  ground: "oklch(0.14 0.015 70)",
  mark: {
    x: 0.5,
    y: 0.52,
    size: 0.095,
    weight: 620,
    width: 100,
    tracking: -0.008,
    color: "oklch(0.9 0.04 82)",
    shadow:
      "0 0.014em 0 oklch(0.98 0.01 90 / 0.35), 0 -0.01em 0.03em oklch(0.1 0.02 60 / 0.8)",
    variant: "etched",
    opacity: 1,
  },
  mount,
};
