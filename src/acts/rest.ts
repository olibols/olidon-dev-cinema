/**
 * REST -- the seventh act, and the only one that does not perform.
 *
 * After six worlds of camera, the page finally stops. What is left is a dark
 * room, a shaft of projector light, and dust moving in it. The name sits in the
 * beam and does nothing at all, which is the point: everything before this was
 * an argument that the name deserved a room of its own, and this is the room.
 *
 * This act is also the reference implementation for the other six. The idioms it
 * establishes:
 *
 *   - one canvas, sized in `resize`, drawn in `render`, never touched otherwise
 *   - all layout derived from `frame.width`/`frame.height`, never from constants
 *   - `frame.p` may sit slightly outside 0..1 during a transition, so state is a
 *     pure function of it and clamps rather than latching
 *   - `frame.still` paints one composed frame with no time dependence
 *   - `ctx.random` seeds the scene once at mount, so the room is the same room
 *     on every reload
 */
import { clamp, fbm1, lerp, norm, smooth } from "../engine/ease";
import type { Act, ActContext, ActHandle, Frame } from "../engine/types";

interface Mote {
  x: number;
  y: number;
  z: number;
  drift: number;
  phase: number;
}

function mount(ctx: ActContext): ActHandle {
  const canvas = document.createElement("canvas");
  const c2d = canvas.getContext("2d", { alpha: false });
  if (!c2d) throw new Error("2d context unavailable");
  ctx.layer.appendChild(canvas);

  let w = ctx.width;
  let h = ctx.height;
  let dpr = ctx.dpr;

  // Dust is laid out once. Its depth `z` drives size, speed and brightness
  // together, which is what makes a flat particle field read as volume.
  const motes: Mote[] = Array.from({ length: 220 }, () => ({
    x: ctx.random(),
    y: ctx.random(),
    z: 0.15 + ctx.random() * 0.85,
    drift: (ctx.random() - 0.5) * 0.6,
    phase: ctx.random() * Math.PI * 2,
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
      const g = c2d;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);

      // The act arrives out of the iris and settles. `p` is only ever read
      // through clamps and norms, so a transition overshooting past 1 simply
      // holds the settled state instead of running off.
      const arrive = smooth(norm(f.p, -0.1, 0.34));
      const settled = smooth(norm(f.p, 0.3, 0.8));
      const t = f.still ? 0 : f.time;

      g.fillStyle = "#07080d";
      g.fillRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.5;
      const min = Math.min(w, h);

      // The beam. A projector's cone, slightly off-axis so the room has a
      // direction, breathing on a slow irrational period so it never loops
      // visibly.
      const breathe = f.still ? 0.5 : 0.5 + 0.5 * Math.sin(t * 0.41);
      const reach = min * lerp(0.42, 0.78, arrive) * lerp(0.94, 1, breathe);

      const beam = g.createRadialGradient(cx, cy - min * 0.04, 0, cx, cy, reach);
      beam.addColorStop(0, `rgba(214, 232, 255, ${0.13 * arrive})`);
      beam.addColorStop(0.45, `rgba(150, 180, 225, ${0.055 * arrive})`);
      beam.addColorStop(1, "rgba(10, 12, 20, 0)");
      g.fillStyle = beam;
      g.fillRect(0, 0, w, h);

      // A second, tighter core keeps the centre from going milky as the outer
      // cone widens.
      const core = g.createRadialGradient(cx, cy, 0, cx, cy, min * 0.28);
      core.addColorStop(0, `rgba(232, 244, 255, ${0.1 * settled})`);
      core.addColorStop(1, "rgba(0, 0, 0, 0)");
      g.fillStyle = core;
      g.fillRect(0, 0, w, h);

      // Dust. Only motes inside the cone are lit, so the beam has an edge the
      // particles themselves describe rather than a drawn boundary.
      g.globalCompositeOperation = "lighter";
      for (const m of motes) {
        const sway = f.still ? 0 : fbm1(t * 0.09 + m.phase, 2, 7) * 0.05;
        const px = ((m.x + sway * m.drift + 1) % 1) * w;
        const rise = f.still ? 0 : ((t * 0.012 * m.z + m.y) % 1);
        const py = (1 - (f.still ? m.y : rise)) * h;

        const dx = (px - cx) / (min * 0.5);
        const dy = (py - cy) / (min * 0.5);
        const inCone = clamp(1 - Math.hypot(dx, dy) / (reach / (min * 0.5)));
        if (inCone <= 0.001) continue;

        const twinkle = f.still ? 0.8 : 0.55 + 0.45 * Math.sin(t * 1.7 + m.phase * 5);
        const r = (0.5 + m.z * 1.9) * (0.6 + 0.4 * inCone);
        const a = 0.5 * inCone * inCone * m.z * twinkle * arrive;

        g.fillStyle = `rgba(226, 238, 255, ${a})`;
        g.beginPath();
        g.arc(px, py, r, 0, Math.PI * 2);
        g.fill();
      }
      g.globalCompositeOperation = "source-over";

      // The floor the beam lands on. A single soft ellipse -- enough to say the
      // room has a ground without drawing one.
      const pool = g.createRadialGradient(cx, h * 0.92, 0, cx, h * 0.92, min * 0.6);
      pool.addColorStop(0, `rgba(120, 150, 195, ${0.05 * settled})`);
      pool.addColorStop(1, "rgba(0, 0, 0, 0)");
      g.fillStyle = pool;
      g.save();
      g.translate(0, h * 0.92);
      g.scale(1, 0.16);
      g.translate(0, -h * 0.92);
      g.fillRect(0, 0, w, h * 1.2);
      g.restore();

      // Very last thing: a whisper of the phosphor green that ran through the
      // whole journey, leaving the room.
      const leave = 1 - smooth(norm(f.p, 0.55, 1));
      if (leave > 0.002) {
        const g2 = g.createRadialGradient(cx, cy, 0, cx, cy, min * 0.5);
        g2.addColorStop(0, `rgba(62, 232, 159, ${0.06 * leave})`);
        g2.addColorStop(1, "rgba(0, 0, 0, 0)");
        g.fillStyle = g2;
        g.fillRect(0, 0, w, h);
      }
    },
  };
}

export const rest: Act = {
  id: "rest",
  title: "Rest",
  caption: "Seven worlds, one name. This is the room it lives in.",
  weight: 2.2,
  ground: "oklch(0.08 0.01 260)",
  mark: {
    x: 0.5,
    y: 0.5,
    size: 0.12,
    weight: 740,
    width: 105,
    tracking: -0.025,
    color: "oklch(0.97 0.006 250)",
    shadow: "0 0 0.5em oklch(0.8 0.05 240 / 0.35)",
    opacity: 1,
  },
  mount,
};
