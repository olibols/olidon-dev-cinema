/**
 * MARKET -- Act 3 of 7: The Lie of Perpetual Growth.
 *
 * A single continuous camera move in four movements:
 *   1. THE CANDLE (p ~ 0..0.22): A single green candlestick, alone, centred.
 *      Inherits its position and size as a match cut from Act 2's fire box.
 *      Rotates (-8° -> 0°) and resolves into a proper candlestick with body & wicks.
 *   2. THE CHART (p ~ 0.22..0.46): Zoom out via lerpExp. The series RISES.
 *      Greed: phosphor green glowing instrumentation, faint gridlines, price readout
 *      in Martian Mono derived directly from the OHLC series.
 *   3. THE DUMP (p ~ 0.46..0.82): The series turns and acceleratingly collapses.
 *      Later candles are taller, redder, arriving faster. Vertical scale compression,
 *      camera shake driven by fbm1 & velocity, chromatic separation, red readout.
 *   4. THE FLOOR (p ~ 0.82..1.0): The last candle drives down to the floor at the
 *      PIT anchor. Everything drains to black while ember-orange floor glow rises.
 *      Ends on a match cut for Act 4 (inferno).
 *
 * Reduced motion (still: true) paints the turn at p = 0.52: half green, half red.
 */
import type { Act, ActContext, ActHandle, Frame } from "../engine/types";
import {
  clamp,
  fbm1,
  lerp,
  lerpExp,
  norm,
  quartInOut,
  quartOut,
  smooth,
} from "../engine/ease";
import { FIREBOX, PIT, resolve } from "../anchors";

const CANDLE_COUNT = 140;

interface OHLCData {
  opens: Float32Array;
  highs: Float32Array;
  lows: Float32Array;
  closes: Float32Array;
}

/** Generate deterministic OHLC series once at mount. */
function generateOHLC(count: number, random: () => number): OHLCData {
  const opens = new Float32Array(count);
  const highs = new Float32Array(count);
  const lows = new Float32Array(count);
  const closes = new Float32Array(count);

  let price = 100;

  for (let i = 0; i < count; i++) {
    let delta = 0;
    let range = 0;

    if (i === 0) {
      // Candle 0: match-cut anchor candle
      price = 100;
      delta = 12;
      range = 24;
    } else if (i < 55) {
      // Movement 2: Greedy parabolic rise (100 -> ~485)
      const progress = i / 55;
      const step = 4.0 + random() * 4.5 + progress * 2.2;
      const dip = random() < 0.22 ? -(random() * 3.8) : 0;
      delta = step + dip;
      range = Math.abs(delta) + 5.0 + random() * 8.0;
    } else if (i < 68) {
      // Top / Turn phase (~485 -> 475)
      delta = (random() - 0.53) * 10.0;
      range = 14.0 + random() * 16.0;
    } else {
      // Movement 3: Accelerating dump (~475 -> ~8)
      const dumpProgress = (i - 68) / (count - 1 - 68); // 0..1
      const accel = Math.pow(dumpProgress, 1.85);
      const targetTotalDrop = 467.0;
      const step =
        (targetTotalDrop / 71.0) * (0.35 + accel * 2.25) * (0.8 + random() * 0.4);
      delta = -step;
      range = Math.abs(delta) + 6.0 + accel * 38.0 + random() * 14.0;
    }

    const open = price;
    let close = open + delta;
    if (close < 8.0) close = 8.0;

    let high = Math.max(open, close) + random() * (range * 0.35);
    let low = Math.min(open, close) - random() * (range * 0.35);
    if (low < 4.0) low = 4.0;
    if (high < low + 2.0) high = low + 2.0;

    opens[i] = open;
    closes[i] = close;
    highs[i] = high;
    lows[i] = low;

    price = close;
  }

  return { opens, highs, lows, closes };
}

function mount(ctx: ActContext): ActHandle {
  const canvas = document.createElement("canvas");
  const c2d = canvas.getContext("2d", { alpha: false });
  if (!c2d) throw new Error("2d context unavailable");
  ctx.layer.appendChild(canvas);

  let w = ctx.width;
  let h = ctx.height;
  let dpr = ctx.dpr;

  // Generate OHLC series once using seeded RNG
  const ohlc = generateOHLC(CANDLE_COUNT, ctx.random);

  const resize = (nw: number, nh: number, ndpr: number): void => {
    w = nw;
    h = nh;
    dpr = ndpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  };
  resize(w, h, dpr);

  const render = (frame: Frame): void => {
    c2d.save();
    c2d.scale(dpr, dpr);

    const minDim = Math.min(w, h);
    const firebox = resolve(FIREBOX, w, h);
    const pit = resolve(PIT, w, h);

    // Reduced motion (still: true) paints the turn at p = 0.52
    const p = frame.still ? 0.52 : frame.p;

    // --- 1. Movement Progress Normalization ---
    const pM1 = norm(p, 0, 0.22);
    const pM2 = norm(p, 0.20, 0.48);
    const pM3 = norm(p, 0.44, 0.84);
    const pM4 = norm(p, 0.80, 1.00);

    // --- 2. Camera Interpolation ---
    let focalIdx = 0;
    if (p <= 0.22) {
      focalIdx = lerp(0, 10, quartOut(pM1));
    } else if (p <= 0.46) {
      focalIdx = lerp(10, 58, quartInOut(pM2));
    } else if (p <= 0.82) {
      focalIdx = lerp(58, 134, Math.pow(pM3, 1.4));
    } else {
      focalIdx = lerp(134, 139, smooth(pM4));
    }

    // Focal price at screen centre
    const candle0Mid = (ohlc.opens[0] + ohlc.closes[0]) / 2;
    let focalPrice = candle0Mid;
    if (p <= 0.22) {
      focalPrice = lerp(candle0Mid, 140.0, quartOut(pM1));
    } else if (p <= 0.46) {
      focalPrice = lerp(140.0, 485.0, quartInOut(pM2));
    } else if (p <= 0.82) {
      focalPrice = lerp(485.0, 45.0, Math.pow(pM3, 1.25));
    } else {
      focalPrice = lerp(45.0, ohlc.closes[139], smooth(pM4));
    }

    // Camera centre position (cx, cy)
    let cx = firebox.cx;
    let cy = firebox.cy;
    if (p > 0.22) {
      const tCam = norm(p, 0.22, 0.86);
      cx = lerp(firebox.cx, pit.cx, smooth(tCam));
      cy = lerp(firebox.cy, pit.cy, smooth(tCam));
    }

    // Camera scales: SX (pixels/candle) and SY (pixels/price)
    // Candle 0 range: highs[0] - lows[0] = 22.8
    const candle0Range = ohlc.highs[0] - ohlc.lows[0];
    const sy0 = firebox.size / candle0Range;
    const sx0 = firebox.size * 0.4;

    const syM1End = sy0 * 1.15;
    const syM2End = minDim * 0.0065;
    const syM3End = minDim * 0.0016;
    const sxChart = minDim * 0.040;

    let scaleY = sy0;
    let scaleX = sx0;

    if (p <= 0.22) {
      scaleY = lerpExp(sy0, syM1End, quartOut(pM1));
      scaleX = lerpExp(sx0, sxChart * 0.75, quartOut(pM1));
    } else if (p <= 0.46) {
      scaleY = lerpExp(syM1End, syM2End, quartInOut(pM2));
      scaleX = lerpExp(sxChart * 0.75, sxChart, quartInOut(pM2));
    } else if (p <= 0.82) {
      scaleY = lerpExp(syM2End, syM3End, pM3);
      scaleX = lerpExp(sxChart, sxChart * 0.70, pM3);
    } else {
      scaleY = syM3End;
      scaleX = sxChart * 0.70;
    }

    // Rotation: M1 rotates modest amount (-8° -> 0°)
    const rotAngle = p <= 0.22 ? lerp(-8 * (Math.PI / 180), 0, quartOut(pM1)) : 0;

    // Camera shake (M3 & M4 escalation)
    let shakeX = 0;
    let shakeY = 0;
    if (p > 0.44 && !frame.still) {
      const shakeVel = clamp(Math.abs(frame.velocity), 0, 4);
      const shakeInt = Math.pow(pM3, 1.6) * (1.0 + 0.6 * shakeVel);
      const timeFreq = 16.0;
      shakeX = fbm1(frame.time * timeFreq, 3, 107) * shakeInt * minDim * 0.022;
      shakeY = fbm1(frame.time * timeFreq + 40, 3, 209) * shakeInt * minDim * 0.022;
    }

    // Opacities & Blends
    const chartOpacity = p > 0.82 ? 1.0 - norm(p, 0.84, 0.98) : 1.0;
    const floorGlowOpacity = norm(p, 0.80, 0.92);

    // --- 3. Background Clear & Ambient Luminance ---
    // High-luminance emissive green world in M1-M2, fading as chart collapses in M3-M4
    const bgDarkness = norm(p, 0.52, 0.92);
    const bgL = lerp(0.16, 0.02, bgDarkness);
    const bgChroma = lerp(0.045, 0.005, bgDarkness);
    const bgHue = lerp(155, 160, bgDarkness);
    c2d.fillStyle = `oklch(${bgL.toFixed(3)} ${bgChroma.toFixed(3)} ${bgHue.toFixed(0)})`;
    c2d.fillRect(0, 0, w, h);

    // Ambient emissive chart glow highlight (M1 & M2)
    if (p < 0.60) {
      const ambOpacity = (1.0 - norm(p, 0.42, 0.60)) * chartOpacity * 0.45;
      if (ambOpacity > 0.005) {
        c2d.save();
        const ambGrad = c2d.createRadialGradient(cx, cy, 0, cx, cy, minDim * 0.65);
        ambGrad.addColorStop(0.0, `oklch(0.82 0.21 152 / ${(0.22 * ambOpacity).toFixed(3)})`);
        ambGrad.addColorStop(0.5, `oklch(0.70 0.18 152 / ${(0.08 * ambOpacity).toFixed(3)})`);
        ambGrad.addColorStop(1.0, "oklch(0.16 0.04 155 / 0.0)");
        c2d.fillStyle = ambGrad;
        c2d.fillRect(0, 0, w, h);
        c2d.restore();
      }
    }

    // --- 4. Layer: Floor Glow (at PIT anchor) ---
    if (floorGlowOpacity > 0.001) {
      c2d.save();
      const glowR = pit.size * 0.65;
      const grad = c2d.createRadialGradient(
        pit.cx,
        pit.cy,
        0,
        pit.cx,
        pit.cy,
        glowR,
      );
      // Ember orange-red: oklch(0.65 0.25 35)
      const op = floorGlowOpacity;
      grad.addColorStop(0.0, `oklch(0.65 0.25 35 / ${(0.92 * op).toFixed(3)})`);
      grad.addColorStop(0.4, `oklch(0.55 0.23 28 / ${(0.60 * op).toFixed(3)})`);
      grad.addColorStop(1.0, "oklch(0.10 0.02 160 / 0.0)");

      c2d.fillStyle = grad;
      c2d.beginPath();
      c2d.arc(pit.cx, pit.cy, glowR, 0, Math.PI * 2);
      c2d.fill();
      c2d.restore();
    }

    // If chart is completely faded out, skip drawing chart elements
    if (chartOpacity <= 0.001) {
      c2d.restore();
      return;
    }

    c2d.save();
    c2d.globalAlpha = chartOpacity;

    // Apply Camera Transform around focal centre
    c2d.translate(cx + shakeX, cy + shakeY);
    if (rotAngle !== 0) {
      c2d.rotate(rotAngle);
    }

    // Helper: map price & candle index to relative screen coordinates
    const toX = (idx: number): number => (idx - focalIdx) * scaleX;
    const toY = (priceVal: number): number => -(priceVal - focalPrice) * scaleY;

    // --- 5. Layer: Gridlines & Axis Instrumentation ---
    if (p > 0.15) {
      const gridAlpha = norm(p, 0.15, 0.28) * (1 - norm(p, 0.82, 0.95)) * 0.22;
      if (gridAlpha > 0.005) {
        c2d.save();
        const isDumpTheme = p > 0.55;
        const gridColor = isDumpTheme
          ? `oklch(0.58 0.24 27 / ${gridAlpha.toFixed(3)})`
          : `oklch(0.82 0.21 152 / ${gridAlpha.toFixed(3)})`;
        c2d.strokeStyle = gridColor;
        c2d.lineWidth = 1.0;

        // Wordmark exclusion zone in transformed space
        const wmYMin = -cy + h * 0.12;
        const wmYMax = -cy + h * 0.22;
        const wmXMin = -cx + w * 0.32;
        const wmXMax = -cx + w * 0.68;

        // Horizontal price gridlines (segmented to leave top-centre clear for wordmark)
        const startPrice = Math.floor((focalPrice - h / scaleY) / 50) * 50;
        const endPrice = Math.ceil((focalPrice + h / scaleY) / 50) * 50;
        for (let pr = startPrice; pr <= endPrice; pr += 50) {
          if (pr < 0) continue;
          const py = toY(pr);
          if (py >= wmYMin && py <= wmYMax) {
            c2d.beginPath();
            c2d.moveTo(-w, py);
            c2d.lineTo(wmXMin, py);
            c2d.stroke();
            c2d.beginPath();
            c2d.moveTo(wmXMax, py);
            c2d.lineTo(w, py);
            c2d.stroke();
          } else {
            c2d.beginPath();
            c2d.moveTo(-w, py);
            c2d.lineTo(w, py);
            c2d.stroke();
          }
        }

        // Vertical candle index gridlines
        const startI = Math.max(0, Math.floor(focalIdx - w / scaleX));
        const endI = Math.min(CANDLE_COUNT - 1, Math.ceil(focalIdx + w / scaleX));
        for (let gi = startI; gi <= endI; gi += 10) {
          const gx = toX(gi);
          c2d.beginPath();
          c2d.moveTo(gx, -h);
          c2d.lineTo(gx, h);
          c2d.stroke();
        }
        c2d.restore();
      }
    }

    // --- 6. Layer: Candlesticks (Sliding Window bounded for legibility) ---
    const targetChartW = 0.78 * w;
    const visCount = Math.max(12, Math.round(targetChartW / scaleX));
    const marginCount = 4;
    const startIdx = Math.max(0, Math.floor(focalIdx - visCount / 2 - marginCount));
    const endIdx = Math.min(
      CANDLE_COUNT - 1,
      Math.ceil(focalIdx + visCount / 2 + marginCount),
    );

    // Color progression across movements
    // Greed: oklch(0.82 0.21 152) -> Dump: oklch(0.58 0.24 27)
    const colorP = norm(p, 0.45, 0.78);
    const upGreen = "oklch(0.82 0.21 152)";
    const downRed = "oklch(0.58 0.24 27)";
    const sourAmber = "oklch(0.72 0.22 75)";

    // Chromatic separation in Movement 3 (The Dump)
    const chromaOffset =
      p > 0.46 && !frame.still
        ? norm(p, 0.46, 0.80) * (2.0 + clamp(Math.abs(frame.velocity), 0, 4) * 2.0)
        : 0;

    if (chromaOffset > 0.1) {
      // Pass A: Red Offset Pass
      c2d.save();
      c2d.translate(chromaOffset * 1.5, chromaOffset * 1.5);
      c2d.globalAlpha = chartOpacity * 0.25;
      c2d.fillStyle = "oklch(0.58 0.24 27)";
      c2d.strokeStyle = "oklch(0.58 0.24 27)";
      for (let i = startIdx; i <= endIdx; i++) {
        const cxPos = toX(i);
        const yOpen = toY(ohlc.opens[i]);
        const yClose = toY(ohlc.closes[i]);
        const yHigh = toY(ohlc.highs[i]);
        const yLow = toY(ohlc.lows[i]);
        const cWidth = Math.max(4.0, scaleX * 0.65);
        c2d.fillRect(
          cxPos - cWidth / 2,
          Math.min(yOpen, yClose),
          cWidth,
          Math.max(6.0, Math.abs(yClose - yOpen)),
        );
        c2d.beginPath();
        c2d.moveTo(cxPos, yHigh);
        c2d.lineTo(cxPos, yLow);
        c2d.stroke();
      }
      c2d.restore();

      // Pass B: Cyan Offset Pass
      c2d.save();
      c2d.translate(-chromaOffset * 1.5, -chromaOffset * 1.5);
      c2d.globalAlpha = chartOpacity * 0.25;
      c2d.fillStyle = "oklch(0.75 0.18 190)";
      c2d.strokeStyle = "oklch(0.75 0.18 190)";
      for (let i = startIdx; i <= endIdx; i++) {
        const cxPos = toX(i);
        const yOpen = toY(ohlc.opens[i]);
        const yClose = toY(ohlc.closes[i]);
        const yHigh = toY(ohlc.highs[i]);
        const yLow = toY(ohlc.lows[i]);
        const cWidth = Math.max(4.0, scaleX * 0.65);
        c2d.fillRect(
          cxPos - cWidth / 2,
          Math.min(yOpen, yClose),
          cWidth,
          Math.max(6.0, Math.abs(yClose - yOpen)),
        );
        c2d.beginPath();
        c2d.moveTo(cxPos, yHigh);
        c2d.lineTo(cxPos, yLow);
        c2d.stroke();
      }
      c2d.restore();
    }

    // Main Candlesticks Pass
    for (let i = startIdx; i <= endIdx; i++) {
      const openPrice = ohlc.opens[i];
      const closePrice = ohlc.closes[i];
      const highPrice = ohlc.highs[i];
      const lowPrice = ohlc.lows[i];

      const cxPos = toX(i);
      const yOpen = toY(openPrice);
      const yClose = toY(closePrice);
      const yHigh = toY(highPrice);
      const yLow = toY(lowPrice);

      const isUp = closePrice >= openPrice;
      const cWidth = Math.max(4.0, scaleX * 0.65);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(6.0, Math.abs(yClose - yOpen));

      // Choose candle ink
      let strokeInk = upGreen;
      let fillInk = upGreen;

      if (isUp) {
        if (colorP < 0.3) {
          strokeInk = upGreen;
          fillInk = "oklch(0.85 0.22 152 / 0.90)";
        } else if (colorP < 0.7) {
          strokeInk = sourAmber;
          fillInk = "oklch(0.75 0.22 75 / 0.90)";
        } else {
          strokeInk = downRed;
          fillInk = "oklch(0.62 0.24 27 / 0.90)";
        }
      } else {
        // Down candle
        if (colorP < 0.2) {
          strokeInk = sourAmber;
          fillInk = "oklch(0.75 0.22 75 / 0.80)";
        } else {
          strokeInk = downRed;
          fillInk = downRed;
        }
      }

      // Draw Wick
      c2d.strokeStyle = strokeInk;
      c2d.lineWidth = Math.max(1.8, scaleX * 0.12);
      c2d.beginPath();
      c2d.moveTo(cxPos, yHigh);
      c2d.lineTo(cxPos, yLow);
      c2d.stroke();

      // Draw Body
      c2d.fillStyle = fillInk;
      c2d.fillRect(cxPos - cWidth / 2, bodyTop, cWidth, bodyHeight);

      // Movement 1 Special Glow: Candle 0 firebox match-cut glow
      if (i === 0 && p < 0.22) {
        const fireGlow = (1 - norm(p, 0, 0.22)) * 0.85;
        if (fireGlow > 0.01) {
          c2d.save();
          c2d.shadowColor = "oklch(0.82 0.21 152)";
          c2d.shadowBlur = firebox.size * 0.4 * fireGlow;
          c2d.fillStyle = `oklch(0.86 0.22 152 / ${fireGlow.toFixed(3)})`;
          c2d.fillRect(
            cxPos - (cWidth * 1.4) / 2,
            bodyTop - 4,
            cWidth * 1.4,
            bodyHeight + 8,
          );
          c2d.restore();
        }
      }
    }

    c2d.restore(); // Restore from camera transform translate/rotate

    // --- 7. Layer: Price Readout & Instrumentation HUD ---
    if (p > 0.18 && chartOpacity > 0.05) {
      c2d.save();
      const hudAlpha = norm(p, 0.18, 0.30) * chartOpacity;
      c2d.globalAlpha = hudAlpha;

      const currIdx = Math.min(
        CANDLE_COUNT - 1,
        Math.max(0, Math.floor(focalIdx)),
      );
      const currPrice = ohlc.closes[currIdx];
      const startPrice = ohlc.opens[0];
      const deltaPrice = currPrice - startPrice;
      const pctChange = (deltaPrice / startPrice) * 100;

      const isDumpHUD = p > 0.50;
      const hudColor = isDumpHUD ? "oklch(0.62 0.24 27)" : "oklch(0.86 0.19 152)";

      // Top-Left Instrument Panel - inset safely from edges
      const padX = Math.max(24, Math.round(w * 0.04));
      const padY = Math.max(24, Math.round(h * 0.045));

      c2d.font = `600 ${Math.round(minDim * 0.016)}px "Martian Mono", monospace`;
      c2d.fillStyle = hudColor;
      c2d.fillText("MARKET // VOLATILITY INDEX", padX, padY);

      // Price readout
      const priceStr = currPrice.toFixed(2);
      const sign = deltaPrice >= 0 ? "+" : "";
      const changeStr = `${sign}${deltaPrice.toFixed(2)} (${sign}${pctChange.toFixed(1)}%)`;

      c2d.font = `700 ${Math.round(minDim * 0.038)}px "Martian Mono", monospace`;
      c2d.fillText(priceStr, padX, padY + Math.round(minDim * 0.045));

      c2d.font = `500 ${Math.round(minDim * 0.018)}px "Martian Mono", monospace`;
      c2d.fillText(changeStr, padX, padY + Math.round(minDim * 0.078));

      // High / Low readout line
      c2d.font = `400 ${Math.round(minDim * 0.013)}px "Martian Mono", monospace`;
      c2d.fillStyle = isDumpHUD
        ? "oklch(0.62 0.24 27 / 0.8)"
        : "oklch(0.85 0.21 152 / 0.8)";
      const hiVal = ohlc.highs[currIdx].toFixed(2);
      const loVal = ohlc.lows[currIdx].toFixed(2);
      c2d.fillText(`H: ${hiVal}  L: ${loVal}`, padX, padY + Math.round(minDim * 0.100));

      c2d.restore();
    }

    c2d.restore(); // Restore outer canvas save
  };

  return {
    render,
    resize,
  };
}

export const market: Act = {
  id: "market",
  title: "Market",
  caption: "One green candle becomes a mountain, then the floor gives way.",
  weight: 3.6,
  ground: "oklch(0.10 0.02 160)",
  mark: {
    x: 0.5,
    y: 0.17,
    size: 0.062,
    weight: 520,
    width: 92,
    tracking: 0.012,
    color: "oklch(0.86 0.19 152)",
    shadow: "0 0 0.8em oklch(0.82 0.21 152 / 0.45)",
    opacity: 0.92,
  },
  mount,
};
