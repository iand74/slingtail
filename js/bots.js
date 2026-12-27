// Bots try a handful of "hold / let go" timings in their head and pick the best-looking one.
import { advance } from './sim.js';
const PLANS = [[0, 9], [0, .15], [0, .4], [0, .8], [1, 9], [1, .12], [1, .35], [1, .7], [1, 1.1]];
const g = {};

export function makeBrain(skill, aggro) { return { skill, aggro, t: Math.random() * .3, sw: 9, h: 0, tx: 0, ty: 0, goal: 0 }; }

function pickGoal(c, W, b) {
  b.goal = .6 + Math.random() * .9;
  let foe = null, fd = 1e9;
  for (const o of W.comets.values()) if (o !== c && o.alive && !(c.team >= 0 && o.team === c.team)) { const d = Math.hypot(o.x - c.x, o.y - c.y); if (d < fd) { fd = d; foe = o; } }
  b.foe = null;
  if (foe && Math.random() < b.aggro) { b.foe = foe.id; b.lead = .25 + Math.random() * .6; return; }
  let bs = null, bd = 1e9;
  for (const s of W.sparks.values()) { const d = Math.hypot(s.x - c.x, s.y - c.y) * (.7 + Math.random() * .6); if (d < bd) { bd = d; bs = s; } }
  if (bs) { b.tx = bs.x; b.ty = bs.y; } else { b.tx = (Math.random() - .5) * W.R; b.ty = (Math.random() - .5) * W.R; }
}

export function think(c, W, dt) {
  const b = c.bot; if (!c.alive) return;
  b.t -= dt; b.goal -= dt; b.sw -= dt;
  if (b.sw <= 0) { b.h ^= 1; b.sw = 9; }
  c.hold = !!b.h;
  if (b.goal <= 0) pickGoal(c, W, b);
  if (b.t > 0) return;
  b.t = .08 + (1 - b.skill) * .3 * (.6 + Math.random() * .8);
  if (b.foe != null) { const f = W.comets.get(b.foe); if (f && f.alive) { b.tx = f.x + f.vx * b.lead; b.ty = f.y + f.vy * b.lead; } else b.goal = 0; }
  if (Math.random() < (1 - b.skill) * .09) { b.h = Math.random() < .5 ? 1 : 0; b.sw = .3 + Math.random() * .4; c.hold = !!b.h; b.t = .3; return; }
  const H = .55 + b.skill * 1.0, st = 1 / 18; let best = -1e18, pick = PLANS[0];
  for (const p of PLANS) {
    g.x = c.x; g.y = c.y; g.vx = c.vx; g.vy = c.vy; g.node = c.node; g.sign = c.sign; g.heat = c.heat; g.lock = c.lock; g.blaze = c.blaze; g.ghost = c.ghost; g.tame = c.tame;
    let s = Math.random() * 25, near = 1e9, h = p[0];
    for (let t = 0; t < H; t += st) {
      g.hold = !!(t < p[1] ? h : 1 - h);
      const ev = advance(g, st, W);
      if (ev === 'snap') s -= 260; else if (ev === 'hot' || ev === 'perfect') s += 110 * b.aggro + 20;
      const d = Math.hypot(g.x - b.tx, g.y - b.ty); if (d < near) near = d;
      let hit = false;
      for (const o of W.comets.values()) {
        if (o === c || !o.alive || o.ghost > .5 || (c.team >= 0 && o.team === c.team)) continue;
        const hx = o.x + o.vx * t - g.x, hy = o.y + o.vy * t - g.y, hd = hx * hx + hy * hy;
        if (hd < 3000) { if (g.blaze > 0 && o.blaze <= 0) s += 160 * b.aggro; else if (o.blaze > 0) s -= 500; else s -= 60; }
        if (g.ghost > 0) continue;
        const tr = o.trail, m = 30 * c.size + 6;
        for (let i = 0; i < tr.length; i += 2) {
          const ax = tr[i].x - g.x, ay = tr[i].y - g.y;
          if (ax < m && ax > -m && ay < m && ay > -m && i / tr.length > t * .25) { if (g.blaze > 0) s += 12 * b.aggro; else hit = true; break; }
        }
      }
      if (hit) { s -= 1500 * (1.25 - t / H); break; }
    }
    s -= near * .7;
    if (s > best) { best = s; pick = p; }
  }
  b.h = pick[0]; b.sw = pick[1]; c.hold = !!b.h;
}
