import * as S from './sim.js';
import * as G from './gfx.js';
import * as A from './audio.js';
import { makeBrain, think } from './bots.js';
import { Net } from './net.js';

const $ = id => document.getElementById(id), TAU = Math.PI * 2, rnd = (a, b) => a + Math.random() * (b - a);
const store = { get(k, d) { try { return localStorage.getItem('st-' + k) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('st-' + k, v); } catch (e) { } } };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const COL = [
  { css: '#ffb02e', c: [1, .56, .10] }, { css: '#4cc9ff', c: [.12, .62, 1] }, { css: '#ff5a68', c: [1, .16, .22] },
  { css: '#a4ee45', c: [.45, .95, .12] }, { css: '#b98cff', c: [.52, .28, 1] }, { css: '#ff9ce6', c: [1, .38, .8] }];
const HUNT = [{ css: '#ff5a68', c: [1, .14, .20] }, { css: '#ff7a4a', c: [1, .27, .10] }, { css: '#ff5aa0', c: [1, .16, .46] }];
const BOTN = ['Vega', 'Rigel', 'Mira', 'Altair', 'Lyra', 'Deneb'], WHITE = [1, .93, .8], KEYS = ['A', 'L', 'V', '↑'];
const KEYC = [['KeyA'], ['KeyL'], ['KeyV', 'Space'], ['ArrowUp', 'Enter']];
const GOAL = 10, MATCH = 180;

if (!G.init($('c'))) { $('ui').innerHTML = '<section><h2>Slingtail needs WebGL 2</h2><p>Update your browser, or turn on hardware acceleration, then reload.</p></section>'; throw new Error('no webgl2'); }

let W = null, grid = null, mode = 'demo', running = true, paused = false, time = 0, slow = 0, parts = [], pops = [], waves = [];
let shake = 0, shock = 0, flash = 0, flashC = [1, 1, 1], me = null, sid = 1, left = 0, matchOver = false, fps = 16, fpsT = 0;
let solo = null, opt = { players: 2, bots: 1 }, net = null, room = null, lastArgs = null, sendT = 0, demoT = 0;
const vis = { x: 0, y: 0, d: 0 };

// ---------- world ----------
function newWorld(R, kind) {
  W = { R, kind, nodes: S.layout(kind, R), comets: new Map(), sparks: new Map() }; grid = new G.Grid(R, W.nodes);
  parts = []; waves = []; pops.forEach(p => p.el.remove()); pops = []; $('labels').textContent = ''; me = null; vis.d = 0; matchOver = false; slow = 0;
}
const master = () => !net || net.isHost;
function add(o) { const c = S.makeComet(o); W.comets.set(c.id, c); if (c.name && mode !== 'solo') { c.el = document.createElement('div'); c.el.textContent = c.name; c.el.style.color = c.css; $('labels').append(c.el); } return c; }
function remove(id) { const c = W.comets.get(id); if (c) { c.el && c.el.remove(); W.comets.delete(id); } }
function place(c, p) {
  if (!p) {
    let best = -1; p = {};
    for (let i = 0; i < 10; i++) { const a = rnd(0, TAU), r = W.R * rnd(.45, .85), x = Math.cos(a) * r, y = Math.sin(a) * r; let d = 1e9; for (const o of W.comets.values()) if (o !== c && o.alive) d = Math.min(d, Math.hypot(o.x - x, o.y - y)); if (d > best) { best = d; p = { x, y, a: a + Math.PI * (Math.random() < .5 ? .62 : -.62) }; } }
  }
  Object.assign(c, { x: p.x, y: p.y, vx: Math.cos(p.a) * S.BASE, vy: Math.sin(p.a) * S.BASE, node: -1, heat: 0, lock: .1, blaze: 0, ghost: 1.8, alive: true, trail: [], tl: 0, ex: 0, ey: 0, hold: false });
  waves.push({ x: c.x, y: c.y, t: 0, c: c.color }); grid.push(c.x, c.y, 500, 170); return p;
}
function spawnSparks(list) { const l = list.map(([x, y]) => [sid++, Math.round(x), Math.round(y)]); addSparks(l); if (net && net.isHost) net.cast({ t: 'sp', l }); }
function addSparks(l) { for (const [id, x, y] of l) W.sparks.set(id, { id, x, y, p: rnd(0, TAU), b: 0 }); }
function ambient() { const want = Math.round(W.R / 36); if (W.sparks.size < want) { const l = []; for (let i = W.sparks.size; i < want; i++) { const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * (W.R - 60); l.push([Math.cos(a) * r, Math.sin(a) * r]); } spawnSparks(l); } }

// ---------- events ----------
function emit(e) {
  apply(e);
  if (net) net.isHost ? net.cast({ t: 'ev', e }) : net.send({ t: 'ev', e });
  if (master()) rules(e);
}
const near = (x, y) => mode === 'local' || mode === 'demo' || !me ? .7 : Math.max(0, 1 - Math.hypot(x - vis.x, y - vis.y) / 1300);
const sfx = (n, v) => { if (mode !== 'demo') A.sfx(n, v); };
const isMe = c => c && c.player >= 0;
const buzz = p => { if (navigator.vibrate && A.isOn()) try { navigator.vibrate(p); } catch (e) { } };

function apply(e) {
  const c = W.comets.get(e.id); if (!c) return; const by = W.comets.get(e.by);
  if (e.k === 'die') {
    if (!c.alive) return;
    boom(c.x, c.y, c.color, c.size > 1 ? 2 : 1); sfx('boom', near(c.x, c.y));
    for (let i = 0; i < c.trail.length; i += 2) { const p = c.trail[i]; spark(p.x, p.y, 12, c.color, rnd(30, 160), .7); }
    if (isMe(c)) { shake = 1; flash = .8; flashC = c.color; buzz([40, 30, 90]); }
    if (c.hp > 1 && by) {
      c.hp--; c.len *= .7; c.ghost = 1.1; c.size -= .22; const s = Math.hypot(c.vx, c.vy), dx = c.x - by.x, dy = c.y - by.y, d = Math.hypot(dx, dy) || 1; c.vx = dx / d * s; c.vy = dy / d * s; c.node = -1;
      if (isMe(by)) { pop(c.x, c.y, 'HIT', '#fff'); gain(150); }
      return;
    }
    c.alive = false; c.node = -1; c.deadTrail = null; c.trail = []; c.tl = 0;
    if (isMe(by)) { pop(c.x, c.y, mode === 'solo' ? 'KO' : 'KO ' + c.name, '#fff'); shake = Math.max(shake, .5); buzz(35); if (!net) slow = .16; }
  } else if (e.k === 'cut') {
    c.len = e.len; let t = c.trail, k = 0, i = t.length - 1; for (; i > 0 && k < e.len; i--) k += t[i].d;
    for (let j = 0; j < i; j += 2) spark(t[j].x, t[j].y, 12, c.color, rnd(20, 120), .6);
    c.trail = t.slice(i); if (c.trail[0]) { c.trail[0].d = 0; c.tl = c.trail.reduce((a, p) => a + p.d, 0); }
    boom(e.x, e.y, c.color, .45); sfx('cut', near(e.x, e.y)); if (isMe(by)) { pop(e.x, e.y, 'SLICE', '#fff'); shake = Math.max(shake, .3); gain(40); buzz(20); }
  } else if (e.k === 'eat') {
    const s = W.sparks.get(e.s); if (s) { W.sparks.delete(e.s); for (let i = 0; i < 5; i++) spark(s.x, s.y, 14, WHITE, rnd(60, 190), .35); }
    if (c.local) c.len = Math.min(S.MAX_LEN, c.len + 22); if (isMe(c)) { gain(10); sfx('spark', solo ? solo.combo : c.len / 100); }
  } else if (e.k === 'graze') { for (let i = 0; i < 6; i++) spark(c.x, c.y, 12, WHITE, rnd(80, 260), .3); if (isMe(c)) { sfx('graze', 1); if (solo) { pop(c.x, c.y, 'CLOSE', c.css); gain(25); } } }
  else if (e.k === 'clank') { boom(c.x, c.y, WHITE, .35); sfx('clank', near(c.x, c.y)); }
  else if (e.k === 'mv') moved(c, e.m);
}
function moved(c, m) {
  const v = near(c.x, c.y) * (isMe(c) ? 1 : .35);
  if (m === 'latch') { if (v > .3) sfx('latch', v); }
  else if (m === 'hot' || m === 'perfect') {
    sfx(m, v); grid.push(c.x, c.y, m === 'perfect' ? 900 : 550, 190); waves.push({ x: c.x, y: c.y, t: 0, c: c.color });
    for (let i = 0; i < 16; i++) spark(c.x, c.y, 14, i % 2 ? WHITE : c.color, rnd(100, 420), .5);
    if (isMe(c)) { shock = m === 'perfect' ? 1 : .6; if (m === 'perfect') { pop(c.x, c.y, 'PERFECT', c.css); gain(30); buzz(25); } if (solo && solo.hint === 2) hint(3); }
  } else if (m === 'snap') { sfx('snap', v); for (let i = 0; i < 14; i++) spark(c.x, c.y, 14, [1, .3, .1], rnd(80, 300), .5); if (isMe(c)) { pop(c.x, c.y, 'SNAPPED', '#ff9a8f'); shake = Math.max(shake, .35); buzz(60); } }
  else if (m === 'bounce') { sfx('bounce', v); grid.push(c.x, c.y, -500, 150); for (let i = 0; i < 6; i++) spark(c.x, c.y, 10, c.color, rnd(60, 200), .35); }
  else if (m === 'fling' && isMe(c)) sfx('fling', .7);
}

// Host-only decisions
function rules(e) {
  const c = W.comets.get(e.id), by = W.comets.get(e.by); if (!c) return;
  if (e.k === 'cut') { const l = []; for (let i = 0; i < 5; i++) l.push([e.x + rnd(-60, 60), e.y + rnd(-60, 60)]); spawnSparks(l.filter(p => Math.hypot(...p) < W.R - 30)); }
  if (e.k !== 'die' || c.alive) return;
  const l = []; for (let i = 0; i < 4 + Math.min(12, c.len / 60); i++) l.push([c.x + rnd(-110, 110), c.y + rnd(-110, 110)]); spawnSparks(l.filter(p => Math.hypot(...p) < W.R - 30));
  c.len = S.START_LEN; c.respawn = mode === 'demo' ? 1.2 : 1.9;
  if (mode === 'solo') {
    if (isMe(c)) { solo.lives--; solo.combo = 1; livesUI(); if (solo.lives <= 0) { c.respawn = 1e9; matchOver = true; setTimeout(soloOver, 1300); } }
    else { c.respawn = 1e9; solo.kos++; if (isMe(by)) gain(100 + solo.wave * 10, 1); setTimeout(() => { if (W.comets.get(c.id) === c) W.comets.delete(c.id); }, 100); }
  } else if (by && !matchOver) { by.score++; if (net) net.cast({ t: 'sc', l: scores() }); boardUI(); if (by.score >= GOAL && mode !== 'demo') finish(); }
}
const scores = () => [...W.comets.values()].map(c => [c.id, c.score]);

// ---------- solo ----------
function gain(n, step = .25) {
  if (!solo || matchOver) return; solo.score += Math.round(n * Math.floor(solo.combo)); solo.combo = Math.min(9, solo.combo + step); solo.ct = 4.5;
  $('score').textContent = solo.score.toLocaleString();
}
function hint(i) { solo.hint = i; $('hint').textContent = ['Hold anywhere to hook a star', 'Now let go to fly', 'Hold until the ring turns white, then let go', 'You are blazing! Smash heads and slice tails', ''][i] || ''; if (i === 3) solo.ht = 4; if (i === 4) store.set('taught', '1'); }
function startSolo() {
  lastArgs = startSolo; mode = 'solo'; newWorld(950, 0); running = true; paused = false;
  me = add({ id: 0, color: COL[0].c, css: COL[0].css, local: true, player: 0 }); place(me, { x: 0, y: -230, a: 0 });
  solo = { score: 0, combo: 1, ct: 0, wave: 0, lives: 3, wait: 1.4, kos: 0, hint: 9, ht: 0, nid: 10, extra: 0 };
  ambient(); livesUI(); $('score').textContent = '0'; $('board').hidden = true; show(null); if (store.get('taught', '') !== '1') hint(0);
}
function livesUI() { $('lives').innerHTML = Array.from({ length: Math.max(3, solo.lives) }, (_, i) => `<i class="${i < solo.lives ? '' : 'x'}"></i>`).join(''); }
function nextWave() {
  const w = ++solo.wave, boss = w % 5 === 0;
  if (w > 1 && (w - 1) % 3 === 0) { solo.lives++; livesUI(); }
  const extra = w > 1 && (w - 1) % 3 === 0 ? 'Extra life' : '';
  banner(boss ? 'Leviathan' : 'Wave ' + w, boss ? 'Three blazing hits to bring it down' : extra || (w === 1 ? 'Clear the hunters' : ''));
  sfx('wave'); $('mid').textContent = 'Wave ' + w; const n = boss ? 1 + Math.floor(w / 5) : Math.min(7, 1 + Math.floor(w / 2)), sk = Math.min(.95, .02 + w * .065);
  for (let i = 0; i < n; i++) {
    const big = boss && i === 0, h = HUNT[big ? 2 : i % 2], c = add({ id: solo.nid++, color: h.c, css: h.css, local: true, team: 1, bot: makeBrain(big ? Math.min(.9, sk + .1) : sk * rnd(.85, 1), Math.min(.9, .1 + w * .07)), tame: w < 3, len: big ? 900 : S.START_LEN + w * 14, hp: big ? 3 : 1, size: big ? 1.7 : 1 });
    place(c); c.ghost = 1.2;
  }
}
function soloTick(dt) {
  const s = solo; if (matchOver) return;
  s.ct -= dt; if (s.ct <= 0 && s.combo > 1) s.combo = Math.max(1, s.combo - dt * 2);
  const k = Math.floor(s.combo), t = k > 1 ? 'x' + k : ''; if ($('combo').textContent !== t) $('combo').textContent = t;
  if (s.hint === 0 && me.node >= 0) hint(1); else if (s.hint === 1 && me.node < 0 && me.lock > 0) hint(2);
  if (s.hint === 3) { s.ht -= dt; if (s.ht <= 0) hint(4); }
  if (s.hint < 3) return;
  let foes = 0; for (const c of W.comets.values()) if (c.team === 1 && c.alive) foes++;
  if (!foes) { s.wait -= dt; if (s.wait <= 0) { nextWave(); s.wait = 1.6; } }
}
function soloOver() {
  if (mode !== 'solo') return; sfx('over'); const best = +store.get('best', 0), nb = solo.score > best; if (nb) store.set('best', solo.score);
  $('otitle').textContent = nb && best ? 'New best' : 'Burst'; $('oscore').textContent = solo.score.toLocaleString();
  $('osub').textContent = `Wave ${solo.wave}, ${solo.kos} knockout${solo.kos === 1 ? '' : 's'}.` + (nb ? '' : ` Best ${best.toLocaleString()}.`); $('ores').textContent = ''; $('again').hidden = false; $('omenu').textContent = 'Menu'; show('over');
}

// ---------- versus ----------
function startLocal() {
  lastArgs = startLocal; mode = 'local'; solo = null; newWorld(560, Math.random() * 3 | 0); running = true; paused = false; left = MATCH;
  for (let i = 0; i < opt.players; i++) add({ id: i, name: 'P' + (i + 1), color: COL[i].c, css: COL[i].css, local: true, player: i });
  addBots(opt.bots, opt.players); ring(); ambient(); boardUI(); show(null); zonesUI(); banner('Go', 'First to ' + GOAL);
}
function addBots(n, from, max = 6) { for (let i = 0; i < n && W.comets.size < max; i++) { let id = from; while (W.comets.has(id)) id++; const k = freeCol(); add({ id, name: BOTN[id % 6], color: COL[k].c, css: COL[k].css, ci: k, local: true, bot: makeBrain(rnd(.5, .8), rnd(.35, .7)) }); } }
function freeCol() { const used = new Set([...W.comets.values()].map(c => c.css)); for (let i = 0; i < 6; i++) if (!used.has(COL[i].css)) return i; return 0; }
function ring() { let i = 0; const n = W.comets.size; for (const c of W.comets.values()) { const a = i++ / n * TAU + .4; place(c, { x: Math.cos(a) * W.R * .72, y: Math.sin(a) * W.R * .72, a: a + 1.9 }); } }
function boardUI() {
  if (mode !== 'online' && mode !== 'local') return; const b = $('board'); b.hidden = false; b.textContent = '';
  for (const c of [...W.comets.values()].sort((a, d) => d.score - a.score || a.id - d.id)) b.append(row(c, true));
}
function row(c, first) { const li = document.createElement('li'); li.style.color = c.css; const n = document.createElement(first ? 'b' : 'span'); n.textContent = c.score; const t = document.createElement('div'); t.textContent = c.name + (c === me && mode === 'online' ? ' (you)' : ''); const d = document.createElement('i'); d.className = 'dot'; first ? li.append(n, t) : li.append(d, t, n); return li; }
function finish() { if (matchOver) return; matchOver = true; if (net) net.cast({ t: 'over', l: scores() }); slow = .5; setTimeout(results, 1200); }
function results() {
  if (mode !== 'local' && mode !== 'online') return; const l = [...W.comets.values()].sort((a, b) => b.score - a.score); if (!l.length) return;
  const tie = l[1] && l[1].score === l[0].score; $('otitle').textContent = tie ? 'Draw' : (l[0] === me && net ? 'You win' : l[0].name + ' wins'); $('oscore').textContent = ''; $('osub').textContent = '';
  $('ores').textContent = ''; l.forEach(c => $('ores').append(row(c))); sfx('win'); running = false; if (room) room.live = false;
  $('again').hidden = !!net && !net.isHost; if (net && !net.isHost) $('osub').textContent = 'Waiting for the host to start the next match.'; $('omenu').textContent = net ? 'Leave room' : 'Menu'; show('over');
}

// ---------- online ----------
const clean = s => String(s || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 12) || 'Comet';
function leaveNet() { if (net) { net.close(); net = null; } room = null; }
function goOnline(host, code) {
  leaveNet(); $('oerr').textContent = ''; const name = clean($('nm').value); $('nm').value = name; store.set('name', name); busy(true, host ? 'Opening a room…' : 'Joining…');
  const n = net = new Net({
    open(c) { if (net !== n) return; busy(false); room = { code: c, players: host ? [{ pid: 'host', slot: 0, name }] : [], bots: 1, live: false, slot: 0 }; if (host) lobby(); else n.send({ t: 'hi', name }); },
    msg(f, m) { if (net === n && m && typeof m === 'object') try { host ? hostMsg(f, m) : clientMsg(m); } catch (e) { console.warn(e); } },
    leave(f) { if (net !== n) return; if (host) dropPlayer(f); else { leaveNet(); demo(); show('online'); $('oerr').textContent = 'The host closed the room.'; } },
    error(t) { if (net !== n) return; busy(false); leaveNet(); $('oerr').textContent = t; }
  });
  host ? n.host() : n.join(code);
}
function busy(b, t) { $('ohost').disabled = $('code').disabled = b; $('oerr').textContent = b ? t : ''; }
function lobby() {
  show('lobby'); $('lcode').textContent = room.code; const h = net.isHost; $('ob').hidden = $('ogo').hidden = !h; $('lnote').textContent = h ? 'Share this code. Players can join mid-game too.' : 'Waiting for the host to start.';
  const ul = $('roster'); ul.textContent = ''; for (const p of room.players) { const li = document.createElement('li'); li.style.color = COL[p.slot].css; const d = document.createElement('i'); d.className = 'dot'; const t = document.createElement('div'); t.textContent = p.name + (p.slot === room.slot ? ' (you)' : ''); li.append(d, t); ul.append(li); }
  press('ob', room.bots);
}
const pub = () => room.players.map(p => ({ slot: p.slot, name: p.name }));
function sendLobby() { for (const p of room.players) if (p.pid !== 'host') net.send({ t: 'lobby', code: room.code, you: p.slot, players: pub() }, p.pid); }
function hostMsg(f, m) {
  let p = room.players.find(q => q.pid === f);
  if (m.t === 'hi') {
    if (p) return; if (room.players.length >= 6) { net.send({ t: 'full' }, f); return; }
    let slot = 0; while (room.players.some(q => q.slot === slot)) slot++;
    p = { pid: f, slot, name: clean(m.name) }; room.players.push(p); sendLobby();
    if (room.live) {
      const old = W.comets.get(slot); if (old) remove(slot); if (W.comets.size >= 6) { const b = [...W.comets.values()].find(c => c.bot); if (b) remove(b.id); }
      const k = freeCol(), c = add({ id: slot, name: p.name, color: COL[k].c, css: COL[k].css, ci: k }); c.pid = f; c.respawn = .6; sendStart(f); net.cast({ t: 'ros', l: ros() }, f); boardUI();
    } else lobby();
    return;
  }
  if (!p || !room.live) return; const c = W.comets.get(p.slot); if (!c || c.local) return;
  if (m.t === 'st') recv(m.l, c.id);
  else if (m.t === 'ev') { const e = m.e; if (!e) return; const own = e.id === c.id && e.k !== 'cut', cut = e.k === 'cut' && e.by === c.id; if (!own && !cut) return; if (e.k === 'eat' && !W.sparks.has(e.s)) return; if (e.k === 'cut') { e.x = +e.x || 0; e.y = +e.y || 0; e.len = Math.max(70, +e.len || 70); } apply(e); net.cast({ t: 'ev', e }, f); rules(e); }
}
function dropPlayer(f) { const i = room.players.findIndex(p => p.pid === f); if (i < 0) return; const p = room.players[i]; room.players.splice(i, 1); sendLobby(); if (room.live) { remove(p.slot); net.cast({ t: 'ros', l: ros() }); boardUI(); } else if (!$('s-lobby').hidden) lobby(); }
const ros = () => [...W.comets.values()].map(c => [c.id, c.name, c.ci, c.score, c.alive ? 1 : 0, Math.round(c.x), Math.round(c.y), Math.atan2(c.vy, c.vx), c.bot ? 1 : 0]);
function sendStart(to) { const m = { t: 'start', kind: W.kind, left, l: ros(), s: [...W.sparks.values()].map(s => [s.id, s.x, s.y]) }; to ? net.send(m, to) : net.cast(m); }
function startHost() {
  mode = 'online'; solo = null; newWorld(850, Math.random() * 3 | 0); running = true; paused = false; left = MATCH; room.live = true;
  for (const p of room.players) { const c = add({ id: p.slot, name: p.name, color: COL[p.slot].c, css: COL[p.slot].css, ci: p.slot, local: p.pid === 'host', player: p.pid === 'host' ? 0 : -1 }); c.pid = p.pid; if (c.local) me = c; }
  addBots(room.bots, 0); ring(); ambient(); sendStart(); boardUI(); show(null); banner('Go', 'First to ' + GOAL);
}
function roster(l) {
  const ids = new Set(l.map(r => r[0])); for (const id of [...W.comets.keys()]) if (!ids.has(id)) remove(id);
  for (const [id, name, ci, score, alive, x, y, a] of l) { let c = W.comets.get(id); if (c && c.name !== clean(name)) { remove(id); c = null; } if (!c) { const k = COL[ci] || COL[0], mine = id === room.slot; c = add({ id, name: clean(name), color: k.c, css: k.css, ci, local: mine, player: mine ? 0 : -1 }); if (mine) me = c; if (alive) place(c, { x, y, a }); } c.score = score; }
  boardUI();
}
function clientMsg(m) {
  if (m.t === 'full') { leaveNet(); show('online'); $('oerr').textContent = 'That room is full.'; }
  else if (m.t === 'lobby') { room.slot = m.you; room.code = String(m.code); room.players = m.players; if (!room.live) lobby(); }
  else if (m.t === 'start') { mode = 'online'; solo = null; newWorld(850, m.kind); running = true; paused = false; left = m.left; room.live = true; roster(m.l); addSparks(m.s); show(null); banner('Go', 'First to ' + GOAL); }
  else if (!room.live) return;
  else if (m.t === 'ros') roster(m.l);
  else if (m.t === 'st') { recv(m.l); left = m.left; }
  else if (m.t === 'sp') addSparks(m.l);
  else if (m.t === 'ev') apply(m.e);
  else if (m.t === 'rs') { const c = W.comets.get(m.id); if (c) { c.len = S.START_LEN; place(c, m.p); } }
  else if (m.t === 'sc') { for (const [i, s] of m.l) { const c = W.comets.get(i); if (c) c.score = s; } boardUI(); }
  else if (m.t === 'over') { for (const [i, s] of m.l) { const c = W.comets.get(i); if (c) c.score = s; } matchOver = true; slow = 0; setTimeout(results, 1200); }
}
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
const packC = c => [c.id, r1(c.x), r1(c.y), Math.round(c.vx), Math.round(c.vy), c.hold ? 1 : 0, c.node, c.sign, r2(c.heat), r2(Math.max(0, c.blaze)), Math.round(c.len), r2(Math.max(0, c.ghost)), r2(Math.max(0, c.lock))];
function recv(l, only) {
  if (!Array.isArray(l)) return;
  for (const a of l) {
    if (!Array.isArray(a) || a.length < 13 || a.some(v => !Number.isFinite(v))) continue; if (only !== undefined && a[0] !== only) continue; const c = W.comets.get(a[0]); if (!c || c.local || !c.alive) continue;
    const ex = a[1] - c.x, ey = a[2] - c.y; if (Math.hypot(ex, ey) > 260) { c.x = a[1]; c.y = a[2]; c.ex = c.ey = 0; } else { c.ex = ex; c.ey = ey; }
    c.vx = a[3]; c.vy = a[4]; c.hold = !!a[5]; c.node = a[6] < W.nodes.length ? a[6] : -1; c.sign = a[7]; c.heat = Math.min(a[8], .98); c.blaze = a[9]; c.len = a[10]; c.ghost = a[11]; c.lock = a[12];
  }
}
function netTick(dt) {
  sendT += dt; if (sendT < .05) return; sendT = 0; const l = [...W.comets.values()].filter(c => c.alive && (net.isHost || c.local)).map(packC);
  if (net.isHost) { net.cast({ t: 'st', l, left: Math.round(left * 10) / 10 }); for (const p of room.players.slice()) { if (p.pid === 'host') continue; const q = net.idle(p.pid), c = W.comets.get(p.slot); if (q > 20000) net.drop(p.pid); else if (q > 1500 && c) c.ghost = .5; } }
  else { net.send({ t: 'st', l }); const q = net.idle('host'), h = q > 2000 ? 'Waiting for the host…' : ''; if ($('hint').textContent !== h) $('hint').textContent = h; if (q > 20000) { net.close(); net.h.leave('host'); } }
}

// ---------- effects ----------
function spark(x, y, z, c, v, life) { if (parts.length > 700) return; const a = rnd(0, TAU); parts.push({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(20, 240) * Math.min(1, v / 150), l: life * rnd(.6, 1.2), m: life, c }); }
function boom(x, y, c, k) { grid.push(x, y, 1500 * k, 230); waves.push({ x, y, t: 0, c, k: 1 + k }); for (let i = 0; i < 46 * k; i++) spark(x, y, 16, i % 3 ? c : WHITE, rnd(60, 620), .9); if (k >= 1) shock = Math.max(shock, near(x, y)); }
function pop(x, y, t, css) { if (mode === 'demo') return; if (pops.length > 9) pops.shift().el.remove(); const el = document.createElement('div'); el.className = 'pop'; el.textContent = t; el.style.color = css; $('labels').append(el); pops.push({ x, y, t: 0, el }); }
function banner(t, s) { const b = $('banner'); b.classList.remove('go'); b.textContent = t; if (s) { const m = document.createElement('small'); m.textContent = s; b.append(m); } void b.offsetWidth; b.classList.add('go'); }

// ---------- loop ----------
function update(dt) {
  for (const c of [...W.comets.values()]) {
    if (!c.alive) { if (master() && c.respawn < 1e8 && !matchOver) { c.respawn -= dt; if (c.respawn <= 0) { const p = place(c); if (solo) c.ghost = 2.6; if (net) net.cast({ t: 'rs', id: c.id, p: { x: Math.round(p.x), y: Math.round(p.y), a: p.a } }); } } continue; }
    if (c.bot) think(c, W, dt); else if (c.local) { const h = held[c.player]; if (!h) c.force = false; c.hold = h && !c.force; }
    const ev = S.advance(c, dt, W); if (ev === 'snap' && c.local) c.force = true;
    if (ev) { if (c.local && net) emit({ k: 'mv', id: c.id, m: ev }); else if (c.local) moved(c, ev); }
    if (!c.local) { const k = 1 - Math.exp(-10 * dt), ax = c.ex * k, ay = c.ey * k; c.x += ax; c.y += ay; c.ex -= ax; c.ey -= ay; }
    S.growTrail(c);
    grid.push(c.x, c.y, (c.blaze > 0 ? -2600 : -900) * dt, 95);
    if (c.blaze > 0 && Math.random() < dt * 90) spark(c.x, c.y, 14, Math.random() < .5 ? WHITE : c.color, rnd(20, 130), .5);
  }
  for (const c of [...W.comets.values()]) if (c.local && c.alive) {
    S.collide(c, W, emit, dt); if (!c.alive) continue;
    for (const s of W.sparks.values()) { const dx = s.x - c.x, dy = s.y - c.y; if (dx * dx + dy * dy < 46 * 46) emit({ k: 'eat', id: c.id, s: s.id }); }
  }
  if (master()) { ambT -= dt; if (ambT <= 0) { ambT = .5; ambient(); } }
  if (solo) soloTick(dt);
  if (mode === 'local' || mode === 'online') {
    if (!matchOver) { left = Math.max(0, left - dt); if (left <= 0 && master()) finish(); }
    const s = Math.ceil(left), t = (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); if ($('mid').textContent !== t) $('mid').textContent = t;
  }
}
let ambT = 0;
function fxStep(dt) {
  grid.step(dt); shake *= Math.exp(-5 * dt); shock *= Math.exp(-5 * dt); flash *= Math.exp(-6 * dt);
  for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.l -= dt; if (p.l <= 0) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; } const k = Math.exp(-2.2 * dt); p.vx *= k; p.vy *= k; p.vz -= 420 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.z < 2) { p.z = 2; p.vz *= -.5; } }
  waves = waves.filter(w => (w.t += dt) < .7);
}
function camera(dt) {
  const c = G.cam; let tx = 0, ty = 0, d;
  if (mode === 'demo') { demoT += dt; c.p = .82; const wide = innerWidth > innerHeight; tx = Math.sin(demoT * .07) * 160 - (wide ? 330 : 0); ty = Math.cos(demoT * .05) * 120 + (wide ? 0 : -60); d = G.fit(1150, 1000); }
  else if (mode === 'local') { c.p = .34; d = G.fit(W.R * 2.1, W.R * 2.12); ty = -8; }
  else { c.p = .62; const m = me && me.alive ? me : null, wide = innerWidth > innerHeight; if (m) { tx = m.x + m.vx * .32; ty = m.y + m.vy * .32; vis.lx = tx; vis.ly = ty; } else { tx = vis.lx || 0; ty = vis.ly || 0; } d = G.fit(wide ? 1000 : 800, wide ? 860 : 900) * (m && m.blaze > 0 ? 1.1 : 1); }
  if (!vis.d) { vis.x = tx; vis.y = ty; vis.d = d * 1.6; }
  const k = 1 - Math.exp(-4.2 * dt); vis.x += (tx - vis.x) * k; vis.y += (ty - vis.y) * k; vis.d += (d - vis.d) * (1 - Math.exp(-2.4 * dt));
  c.x = vis.x; c.y = vis.y; c.d = vis.d; const s = calm ? 0 : shake * .035; c.sx = rnd(-s, s); c.sy = rnd(-s, s);
}
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
function draw(beat) {
  G.begin(); const R = W.R, t = time; grid.draw(vis.x, vis.y, mode === 'local' ? 1e4 : 1700);
  // rim
  const N = 96; for (let i = 0; i < N; i++) { const a = i / N * TAU, b = (i + 1) / N * TAU, x1 = Math.cos(a) * R, y1 = Math.sin(a) * R, x2 = Math.cos(b) * R, y2 = Math.sin(b) * R; const c = [.25, .8, .85]; G.wall(x1, y1, x2, y2, 34, 34, c, .30 + beat * .14, .30 + beat * .14); G.line(x1, y1, 34, x2, y2, 34, 5, c, .9); G.line(x1, y1, 0, x2, y2, 0, 3, c, .5); }
  // stars you can hook
  const want = me && me.alive && me.node < 0 ? S.nearestNode(W.nodes, me.x, me.y) : -1;
  W.nodes.forEach((n, i) => {
    const hot = i === want, z = 46 + Math.sin(t * 1.7 + i) * 6, s = 17, a = t * .9 + i, c = hot ? [1, .85, .55] : [.75, .88, .85], al = hot ? 1 : .6;
    const p = []; for (let k = 0; k < 4; k++) p.push([n.x + Math.cos(a + k * TAU / 4) * s, n.y + Math.sin(a + k * TAU / 4) * s, z]); const u = [n.x, n.y, z + 26], v = [n.x, n.y, z - 26];
    for (let k = 0; k < 4; k++) { const q = p[(k + 1) % 4]; G.tri(p[k], q, u, c, al * (.16 + .12 * k)); G.tri(p[k], q, v, c, al * (.08 + .06 * k)); }
    G.glow(n.x, n.y, z, 60 + beat * 16, c, al * .55); G.line(n.x, n.y, -50, n.x, n.y + .1, z, 2, c, al * .5);
    G.ring(n.x, n.y, 3, 42 + beat * 5, c, al * .5); if (hot) G.ring(n.x, n.y, 3, 58 + Math.sin(t * 7) * 5, [1, .6, .2], .8);
  });
  for (const s of W.sparks.values()) { s.b = Math.min(1, s.b + .06); const z = 15 + Math.sin(t * 3 + s.p) * 5; G.glow(s.x, s.y, z, 38 * s.b, [1, .72, .30], 1.3); G.glow(s.x, s.y, z, 17 * s.b, [1, 1, 1], 3); }
  for (const c of W.comets.values()) if (c.alive) comet(c, t);
  for (const w of waves) { const k = w.t / .7, s = (60 + 330 * Math.sqrt(k)) * (w.k || 1); G.ring(w.x, w.y, 8, s, w.c, (1 - k) * .9); }
  for (const p of parts) { const a = Math.min(1, p.l / p.m * 1.4); G.line(p.x - p.vx * .035, p.y - p.vy * .035, p.z, p.x, p.y, p.z, 1, p.c, 0, a * 1.8, 3.4); }
}
function comet(c, t) {
  const blz = c.blaze > 0, gh = c.ghost > 0 ? .35 + .25 * Math.sin(t * 22) : 1, col = blz ? mix(c.color, WHITE, .62) : c.color, T = c.trail, n = T.length, sz = c.size, h = 24 * sz;
  for (let i = 1; i <= n; i++) {
    const a = T[i - 1], b = i < n ? T[i] : c, k0 = Math.min(1, (i - 1) / 7), k1 = Math.min(1, i / 7);
    G.wall(a.x, a.y, b.x, b.y, h * k0, h * k1, c.color, .42 * gh * k0, .42 * gh * k1); G.line(a.x, a.y, h * k0, b.x, b.y, h * k1, 5.5 * sz * Math.max(.3, k0), col, 1.05 * gh, 1.05 * gh, 5.5 * sz * k1);
    G.line(a.x, a.y, 0, b.x, b.y, 0, 9 * sz, c.color, .22 * gh);
  }
  const sp = Math.hypot(c.vx, c.vy) || 1, ux = c.vx / sp, uy = c.vy / sp, z = 18, L = 25 * sz, w = 13 * sz, nose = [c.x + ux * L, c.y + uy * L, z], bk = [c.x - ux * 8 * sz, c.y - uy * 8 * sz, z + 6], l = [c.x - ux * L * .8 - uy * w, c.y - uy * L * .8 + ux * w, z], r = [c.x - ux * L * .8 + uy * w, c.y - uy * L * .8 - ux * w, z];
  G.tri(nose, l, bk, mix(c.color, WHITE, .75), 1.5 * gh); G.tri(nose, r, bk, mix(c.color, WHITE, .35), 1.2 * gh);
  G.glow(c.x, c.y, z, (blz ? 120 : 62) * sz, col, (blz ? 1.5 : .9) * gh); if (blz) { G.glow(c.x + ux * 14, c.y + uy * 14, z, 46 * sz, WHITE, 1.8); for (const s of [-1, 1]) G.line(nose[0] + ux * 12, nose[1] + uy * 12, z, c.x - ux * 46 - uy * 38 * s, c.y - uy * 46 + ux * 38 * s, z, 5, WHITE, 1.6, 0, 1); }
  if (c.node >= 0) {
    const nd = W.nodes[c.node], hot = c.heat >= S.HOT, warn = c.heat > .94, tc = hot ? WHITE : mix(c.color, WHITE, .25), a = .8 + c.heat * .9;
    G.line(nd.x, nd.y, 40, c.x, c.y, z, 3 + c.heat * 4, tc, a, a);
    if (isMe(c) || mode === 'local') {
      const rr = 40, q = 30; for (let i = 0; i < q; i++) { const f = i / q, a0 = Math.PI / 2 - f * TAU, a1 = Math.PI / 2 - (i + .82) / q * TAU, on = f < c.heat, zone = f >= S.HOT, best = f >= S.PERFECT; G.line(c.x + Math.cos(a0) * rr, c.y + Math.sin(a0) * rr, z, c.x + Math.cos(a1) * rr, c.y + Math.sin(a1) * rr, z, best ? 7 : zone ? 5 : 3.5, zone ? WHITE : c.color, on ? (warn && Math.sin(t * 60) > 0 ? .5 : 1.7) : zone ? .5 : .16); }
      G.line(c.x + ux * 48, c.y + uy * 48, z, c.x + ux * (150 + 90 * c.heat), c.y + uy * (150 + 90 * c.heat), z, 3.5, tc, hot ? 1.1 : .5, 0, 1);
    }
  }
  // arrows to rivals off screen
  if (isMe(c) && mode !== 'local') for (const o of W.comets.values()) { if (o === c || !o.alive) continue; const p = G.project(o.x, o.y), m = 20; if (p.x > m && p.y > m && p.x < innerWidth - m && p.y < innerHeight - m) continue; const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy) || 1, ax = dx / d, ay = dy / d, px = c.x + ax * 105, py = c.y + ay * 105, al = Math.max(.35, 1.2 - d / 1500); for (const s of [-1, 1]) G.line(px, py, z, px - ax * 14 - ay * 13 * s, py - ay * 14 + ax * 13 * s, z, 4, o.color, al); }
}
function labels(dt) {
  for (const c of W.comets.values()) if (c.el) { const p = G.project(c.x, c.y, 30), v = c.alive && p.ok && running && (c !== me); c.el.style.opacity = v ? 1 : 0; if (v) c.el.style.transform = `translate(${p.x | 0}px,${(p.y - 34) | 0}px) translate(-50%,-50%)`; }
  pops = pops.filter(q => { q.t += dt; if (q.t > .9) { q.el.remove(); return false; } const p = G.project(q.x, q.y, 40); q.el.style.transform = `translate(${p.x | 0}px,${(p.y - 26 - q.t * 46) | 0}px) translate(-50%,-50%) scale(${Math.min(1, .6 + q.t * 5)})`; q.el.style.opacity = Math.min(1, (.9 - q.t) * 4); return true; });
}
let last = 0, slowN = 0;
function tick(dt) {
  time += dt; pads(); let sdt = dt; if (slow > 0) { slow -= dt; if (!net) sdt *= .25; }
  if (running && (!paused || net)) { const n = Math.ceil(sdt / .0125); for (let i = 0; i < n; i++) update(sdt / n); fxStep(sdt); } if (net && room && room.live && mode === 'online' && running) netTick(dt);
  if (net && !running) { sendT += dt; if (sendT > 1) { sendT = 0; net.isHost ? net.cast({ t: 'ping' }) : net.send({ t: 'ping' }); } }
  let foes = 0; for (const c of W.comets.values()) if (c.alive) foes++;
  A.intensity(mode === 'demo' || paused || !running ? .05 : Math.min(1, .3 + foes * .09 + (solo ? solo.combo * .04 : .1)));
  camera(dt);
}
function render(dt) { const b = calm ? 0 : A.beat(); draw(b); G.end(time, { shock: calm ? 0 : mode === 'demo' ? shock * .3 : shock, flash: calm ? flash * .3 : flash, flashC, beat: b }); labels(dt); }
function frame(now) {
  requestAnimationFrame(frame); if (window.__manual) return; const raw = now - last; last = now; const dt = Math.min(.05, Math.max(.001, raw / 1000)); tick(dt); render(dt);
  if (raw < 200) { fps += (raw - fps) * .05; fpsT += dt; if (fpsT > 1.5) { fpsT = 0; slowN = fps > 21 ? slowN + 1 : 0; if (slowN >= 2 && G.getScale() > .6) { G.setScale(G.getScale() * .82); slowN = 0; } } }
}

// ---------- input ----------
const held = [false, false, false, false], ptr = new Map(), keys = new Map();
function refresh() { for (let i = 0; i < 4; i++) held[i] = [...ptr.values(), ...keys.values()].includes(i) || !!padHeld[i]; }
const padHeld = [];
function zone(x, y) {
  if (mode !== 'local') return 0; const n = opt.players, X = x > innerWidth / 2, Y = y > innerHeight / 2;
  if (n === 2) return innerHeight > innerWidth ? (Y ? 0 : 1) : (X ? 1 : 0); return n === 3 ? (Y ? (X ? 1 : 0) : 2) : (Y ? (X ? 1 : 0) : (X ? 3 : 2));
}
$('c').addEventListener('pointerdown', e => { e.preventDefault(); A.wake(); if (e.button) return; ptr.set(e.pointerId, zone(e.clientX, e.clientY)); refresh(); });
for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => { if (ptr.delete(e.pointerId)) refresh(); });
addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
addEventListener('keydown', e => {
  A.wake(); if (e.target.tagName === 'INPUT') return; if (e.code === 'Escape' || e.code === 'KeyP') { if (mode !== 'demo' && running) paused ? resume() : pause(); return; }
  if (mode === 'demo' || paused || !running || e.repeat || e.metaKey || e.ctrlKey) { if (mode !== 'demo' && !paused && running && e.repeat) e.preventDefault(); return; }
  let p = -1; if (mode === 'local') p = KEYC.findIndex((k, i) => i < opt.players && k.includes(e.code)); else if (['Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) || /^Key/.test(e.code)) p = 0;
  if (p >= 0) { e.preventDefault(); keys.set(e.code, p); refresh(); }
});
addEventListener('keyup', e => { if (keys.delete(e.code)) refresh(); });
const letGo = () => { ptr.clear(); keys.clear(); refresh(); };
addEventListener('blur', letGo);
function pads() { const g = navigator.getGamepads ? navigator.getGamepads() : []; let ch = false, i = 0; for (const p of g) { if (!p) continue; const d = p.buttons.some((b, k) => k < 8 && b.pressed), s = mode === 'local' ? i % opt.players : 0; if (padHeld[s] !== d) { padHeld[s] = d; ch = true; } i++; } if (ch) refresh(); }
document.addEventListener('visibilitychange', () => { A.hush(document.hidden); if (document.hidden) { letGo(); if (!net && mode !== 'demo' && running && !paused && !matchOver) pause(); } else keepAwake(); });
let lock = null; async function keepAwake() { try { if (mode !== 'demo' && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch (e) { } }

// ---------- menus ----------
function show(s) {
  for (const e of document.querySelectorAll('#ui section')) e.hidden = e.id !== 's-' + s; $('ui').classList.toggle('off', !s); $('hud').hidden = !!s && s !== 'pause'; $('ui').scrollTop = 0;
  if (mode !== 'local' || s) $('zones').textContent = ''; if (mode === 'solo' || s) $('board').hidden = mode === 'solo' || s !== 'pause';
  if (s) { $('hint').textContent = ''; letGo(); if (s !== 'pause') $('banner').classList.remove('go'); } else { keepAwake(); $('score').hidden = $('combo').hidden = $('lives').hidden = mode !== 'solo'; if (mode !== 'solo') $('mid').textContent = ''; else $('mid').textContent = solo.wave ? 'Wave ' + solo.wave : ''; if (document.activeElement) document.activeElement.blur(); }
}
function zonesUI() {
  const z = $('zones'); z.textContent = ''; const n = opt.players, p = innerHeight > innerWidth, B = 'bottom:calc(10px + var(--b))', T = 'top:calc(64px + var(--t))', L = 'left:calc(6px + var(--l))', R = 'right:calc(6px + var(--r))';
  const pos = n === 2 ? (p ? [[B, L], [T, R]] : [[B, L], [B, R]]) : n === 3 ? [[B, L], [B, R], [T, R]] : [[B, L], [B, R], ['top:calc(150px + var(--t))', L], [T, R]];
  for (let i = 0; i < n; i++) { const d = document.createElement('div'); d.style.cssText = pos[i].join(';'); d.style.color = COL[i].css; const b = document.createElement('b'), k = document.createElement('kbd'); b.textContent = 'P' + (i + 1); k.textContent = KEYS[i]; d.append(b, k); z.append(d); }
}
addEventListener('resize', () => { if (mode === 'local' && $('ui').classList.contains('off')) zonesUI(); });
function pause() { paused = true; $('restart').hidden = !!net; $('s-pause').querySelector('h2').textContent = net ? 'Menu' : 'Paused'; show('pause'); }
function resume() { paused = false; show(null); if (mode === 'local') zonesUI(); if (mode !== 'solo') boardUI(); if (solo && solo.hint < 3) hint(solo.hint); }
function demo() { mode = 'demo'; solo = null; newWorld(950, Math.random() * 3 | 0); running = true; paused = false; for (let i = 0; i < 5; i++) add({ id: i, color: COL[i].c, css: COL[i].css, local: true, bot: makeBrain(.8, .5) }); ring(); ambient(); }
function home() { leaveNet(); if (mode !== 'demo' || !W) demo(); const b = +store.get('best', 0); $('bestline').textContent = b ? 'Best ' + b.toLocaleString() : 'Survive the hunter waves'; show('home'); }
function press(id, v) { for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', b.textContent === String(v)); }
function localUI() { press('lp', opt.players); press('lb', opt.bots); const keysT = KEYS.slice(0, opt.players).map((k, i) => `P${i + 1} ${k}`).join(', '); $('lhelp').textContent = matchMedia('(hover:none)').matches ? (opt.players === 2 ? 'Each player holds their own half of the screen.' : 'Each player holds the screen near their label.') : `Hold your key: ${keysT}. Touch and gamepads work too.`; }
$('lp').onclick = e => { if (e.target.tagName === 'BUTTON') { opt.players = +e.target.textContent; localUI(); A.sfx('ui'); } };
$('lb').onclick = e => { if (e.target.tagName === 'BUTTON') { opt.bots = +e.target.textContent; localUI(); A.sfx('ui'); } };
$('ob').onclick = e => { if (e.target.tagName === 'BUTTON') { room.bots = +e.target.textContent; press('ob', room.bots); A.sfx('ui'); } };
$('ui').addEventListener('click', e => { A.wake(); const b = e.target.closest('[data-go]'); if (!b) return; A.sfx('ui'); const g = b.dataset.go; if (g === 'solo') startSolo(); else if (g === 'home') home(); else { if (g === 'local') localUI(); show(g); } });
const sndUI = () => { for (const i of ['snd', 'snd2']) $(i).textContent = A.isOn() ? 'Sound on' : 'Sound off'; };
$('snd').onclick = $('snd2').onclick = () => { A.wake(); A.toggle(); sndUI(); };
$('lgo').onclick = startLocal; $('pause').onclick = pause; $('resume').onclick = resume; $('restart').onclick = () => lastArgs(); $('quit').onclick = $('omenu').onclick = $('oleave').onclick = home;
$('again').onclick = () => { if (net) { if (net.isHost) startHost(); } else lastArgs(); };
$('ohost').onclick = () => goOnline(true); $('ogo').onclick = startHost;
$('ojoin').onsubmit = e => { e.preventDefault(); const c = $('code').value.toUpperCase().replace(/[^A-Z]/g, ''); if (c.length !== 4) { $('oerr').textContent = 'Room codes are 4 letters.'; return; } A.wake(); goOnline(false, c); };
$('share').onclick = async () => { const url = location.href.split(/[?#]/)[0] + '?room=' + room.code, l = $('share').firstElementChild; try { if (navigator.share) await navigator.share({ title: 'Slingtail', text: 'Join my Slingtail room ' + room.code, url }); else { await navigator.clipboard.writeText(url); l.textContent = 'Link copied'; setTimeout(() => l.textContent = 'Share link', 1600); } } catch (e) { if (e.name !== 'AbortError') l.textContent = 'Read out the code instead'; } };

$('nm').value = store.get('name', ''); sndUI(); home();
const rc = new URLSearchParams(location.search).get('room'); if (rc && /^[a-z]{4}$/i.test(rc)) { $('code').value = rc.toUpperCase(); show('online'); history.replaceState(null, '', location.pathname); }
window.__game = { get W() { return W; }, get solo() { return solo; }, get mode() { return mode; }, get room() { return room; }, held, tick, render };
requestAnimationFrame(t => { last = t; frame(t); });
