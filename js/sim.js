// Physics, collisions and arena layouts. No drawing or networking in here.
export const BASE = 330, BLAZE = 800, CHARGE = 1.7, HOT = 0.68, PERFECT = 0.88;
export const HEAD_R = 15, START_LEN = 260, MAX_LEN = 1150;
const TAU = Math.PI * 2;

export function layout(kind, R) {
  const n = [];
  const ring = (count, r, off = 0) => { for (let i = 0; i < count; i++) { const a = off + i / count * TAU; n.push({ x: Math.cos(a) * r, y: Math.sin(a) * r }); } };
  if (R < 700) {
    if (kind % 3 === 0) { n.push({ x: 0, y: 0 }); ring(6, R * .62, .52); }
    else if (kind % 3 === 1) ring(5, R * .52, Math.PI / 2);
    else { ring(3, R * .27, Math.PI / 2); ring(6, R * .72, 0); }
  } else if (kind % 3 === 0) { n.push({ x: 0, y: 0 }); ring(6, R * .43, .52); ring(8, R * .78, .2); }
  else if (kind % 3 === 1) { ring(4, R * .28, .78); ring(9, R * .7, .1); }
  else for (let i = 0; i < 14; i++) { const a = i * 2.39996, r = R * .82 * Math.sqrt((i + .4) / 14); n.push({ x: Math.cos(a) * r, y: Math.sin(a) * r }); }
  return n;
}

export function makeComet(o) {
  return Object.assign({
    id: 0, name: '', color: [1, 1, 1], css: '#fff', team: -1, bot: null, local: false, player: -1,
    x: 0, y: 0, vx: BASE, vy: 0, hold: false, node: -1, sign: 1, heat: 0, lock: 0, blaze: 0, ghost: 2,
    len: START_LEN, alive: false, hp: 1, score: 0, trail: [], tl: 0, ex: 0, ey: 0, grazeT: 0, clankT: 0, respawn: 0, size: 1
  }, o);
}

export function nearestNode(nodes, x, y) {
  let b = -1, bd = 1e18;
  for (let i = 0; i < nodes.length; i++) { const dx = nodes[i].x - x, dy = nodes[i].y - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; b = i; } }
  return b;
}

// Moves one comet. Returns 'latch' | 'fling' | 'hot' | 'perfect' | 'snap' | 'bounce' | ''.
export function advance(c, dt, W) {
  let ev = '';
  c.lock -= dt; c.blaze -= dt; c.ghost -= dt;
  let sp = Math.hypot(c.vx, c.vy) || 1;
  if (c.hold && c.node < 0 && c.lock <= 0) {
    c.node = nearestNode(W.nodes, c.x, c.y);
    const n = W.nodes[c.node];
    c.sign = (c.x - n.x) * c.vy - (c.y - n.y) * c.vx >= 0 ? 1 : -1;
    c.heat = 0; ev = 'latch';
  } else if (!c.hold && c.node >= 0) {
    c.node = -1; c.lock = .07;
    if (c.heat >= HOT && !c.tame) {
      const p = c.heat >= PERFECT; c.blaze = p ? 1.7 : 1.05;
      c.vx *= BLAZE / sp; c.vy *= BLAZE / sp; sp = BLAZE; ev = p ? 'perfect' : 'hot';
    } else ev = 'fling';
  }
  if (c.node >= 0) {
    c.heat += dt / CHARGE;
    if (c.heat >= 1) {
      c.node = -1; c.heat = 0; c.lock = .9; c.blaze = 0; c.vx *= 210 / sp; c.vy *= 210 / sp; c.hold = false; return 'snap';
    }
    const n = W.nodes[c.node];
    let rx = c.x - n.x, ry = c.y - n.y, r = Math.hypot(rx, ry);
    if (r < 4) { rx = 4; ry = 0; r = 4; }
    const ux = rx / r, uy = ry / r, k = 1 - Math.exp(-7 * dt);
    let vr = c.vx * ux + c.vy * uy;
    const want = r > 150 ? -(r - 150) * .9 : (r < 80 ? (80 - r) * 5 : 0);
    vr += (want - vr) * k;
    const tgt = c.blaze > 0 ? BLAZE : BASE + 230 * c.heat;
    sp += (tgt - sp) * (1 - Math.exp(-4 * dt));
    if (Math.abs(vr) > sp * .96) vr = Math.sign(vr) * sp * .96;
    const vt = Math.sqrt(sp * sp - vr * vr) * c.sign;
    const a = Math.atan2(ry, rx) + vt / Math.max(r, 45) * dt, nr = r + vr * dt, ca = Math.cos(a), sa = Math.sin(a);
    c.x = n.x + ca * nr; c.y = n.y + sa * nr;
    c.vx = ca * vr - sa * vt; c.vy = sa * vr + ca * vt;
  } else {
    c.heat = 0;
    const tgt = c.blaze > 0 ? BLAZE : BASE, ns = sp + (tgt - sp) * (1 - Math.exp(-(sp < tgt ? 2.5 : 1.9) * dt));
    c.vx *= ns / sp; c.vy *= ns / sp;
    c.x += c.vx * dt; c.y += c.vy * dt;
  }
  const d = Math.hypot(c.x, c.y), lim = W.R - HEAD_R;
  if (d > lim) {
    const nx = c.x / d, ny = c.y / d, dot = c.vx * nx + c.vy * ny;
    c.x = nx * lim; c.y = ny * lim;
    if (dot > 0) { c.vx -= 2 * dot * nx; c.vy -= 2 * dot * ny; if (c.node >= 0) { c.node = -1; c.lock = .3; } ev = 'bounce'; }
  }
  return ev;
}

export function growTrail(c) {
  const t = c.trail, l = t[t.length - 1];
  if (!l) { t.push({ x: c.x, y: c.y, d: 0 }); return; }
  const d = Math.hypot(c.x - l.x, c.y - l.y);
  if (d > 400) { t.length = 0; c.tl = 0; return; }
  if (d >= 11) { t.push({ x: c.x, y: c.y, d }); c.tl += d; }
  while (c.tl > c.len && t.length > 2) { t.shift(); c.tl -= t[0].d; t[0].d = 0; }
}

function segDist2(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  let k = l ? ((px - a.x) * dx + (py - a.y) * dy) / l : 0; k = k < 0 ? 0 : k > 1 ? 1 : k;
  const x = a.x + dx * k - px, y = a.y + dy * k - py; return x * x + y * y;
}

// Every device judges only the comets it controls, so what you see is what you get.
export function collide(c, W, emit, dt) {
  c.grazeT -= dt; c.clankT -= dt;
  if (!c.alive) return;
  for (const o of W.comets.values()) {
    if (o === c || !o.alive || o.ghost > 0 || c.ghost > 0 || (c.team >= 0 && c.team === o.team)) continue;
    const hr = HEAD_R * (c.size + o.size) + 6, dx = c.x - o.x, dy = c.y - o.y, hd = Math.hypot(dx, dy);
    if (hd < hr) {
      if (o.blaze > 0 && c.blaze <= 0) { emit({ k: 'die', id: c.id, by: o.id }); return; }
      if ((o.blaze > 0) === (c.blaze > 0) && c.clankT <= 0) {
        const s = Math.hypot(c.vx, c.vy), n = hd || 1;
        c.vx = dx / n * s; c.vy = dy / n * s; c.node = -1; c.lock = .35; c.clankT = .4;
        emit({ k: 'clank', id: c.id });
      }
      continue;
    }
    const t = o.trail, R = (c.player >= 0 ? 15 : 19) + (o.size - 1) * 8 + (c.size - 1) * 10; let best = 1e9, bi = -1;
    for (let i = 1; i < t.length - 3; i++) {
      const ax = t[i].x - c.x, ay = t[i].y - c.y;
      if (ax > 70 || ax < -70 || ay > 70 || ay < -70) continue;
      const d = segDist2(c.x, c.y, t[i - 1], t[i]); if (d < best) { best = d; bi = i; }
    }
    if (best < R * R) {
      if (c.blaze > 0) {
        let keep = 0; for (let i = bi + 1; i < t.length; i++) keep += t[i].d;
        if (o.len - keep > 12) emit({ k: 'cut', id: o.id, by: c.id, len: Math.max(70, Math.round(keep)), x: Math.round(c.x), y: Math.round(c.y) });
      } else { emit({ k: 'die', id: c.id, by: o.id }); return; }
    } else if (best < 50 * 50 && c.grazeT <= 0 && c.blaze <= 0) { c.grazeT = .45; emit({ k: 'graze', id: c.id }); }
  }
}
