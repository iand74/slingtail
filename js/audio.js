// All sound is synthesised, so there is nothing to download.
let ac, master, music, noise, on = true, timer, step = 0, next = 0, heat = 0;
try { on = localStorage.getItem('st-sound') !== '0'; } catch (e) { }
export const isOn = () => on;
export function toggle() { on = !on; try { localStorage.setItem('st-sound', on ? '1' : '0'); } catch (e) { } if (master) master.gain.setTargetAtTime(on ? .55 : 0, ac.currentTime, .03); return on; }
export function wake() {
  if (!ac) {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    ac = new A(); master = ac.createGain(); master.gain.value = on ? .55 : 0;
    const cp = ac.createDynamicsCompressor(); master.connect(cp); cp.connect(ac.destination);
    music = ac.createGain(); music.gain.value = .5; music.connect(master);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    next = ac.currentTime + .1; timer = setInterval(sched, 60);
  }
  if (ac.state !== 'running') ac.resume().catch(() => { });
}
export function hush(v) { if (ac) v ? ac.suspend() : ac.resume().catch(() => { }); }
export function intensity(v) { heat += (v - heat) * .05; }
export function beat() { return ac && on ? Math.pow(1 - ((ac.currentTime * 122 / 60) % 1), 3) : 0; }
function tone(f, t, len, type, vol, out = master, f2, cut) {
  const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + len);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .006); g.gain.exponentialRampToValueAtTime(.0008, t + len);
  if (cut) { const q = ac.createBiquadFilter(); q.type = 'lowpass'; q.frequency.setValueAtTime(cut, t); q.frequency.exponentialRampToValueAtTime(Math.max(120, cut * .3), t + len); q.Q.value = 6; o.connect(q); q.connect(g); } else o.connect(g);
  g.connect(out); o.start(t); o.stop(t + len + .03);
}
function hiss(t, len, vol, freq, type = 'highpass', out = master, f2) {
  const s = ac.createBufferSource(), g = ac.createGain(), q = ac.createBiquadFilter(); s.buffer = noise; s.loop = true; q.type = type; q.frequency.setValueAtTime(freq, t); if (f2) q.frequency.exponentialRampToValueAtTime(f2, t + len); q.Q.value = 1.2;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + len); s.connect(q); q.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + len + .02);
}
const ROOTS = [45, 45, 41, 43], ARP = [0, 7, 12, 15, 19, 15, 12, 7, 0, 7, 14, 15, 22, 19, 15, 12], hz = m => 440 * Math.pow(2, (m - 69) / 12);
function sched() {
  if (!ac || ac.state !== 'running') return;
  if (next < ac.currentTime - .5) next = ac.currentTime + .05;
  const s16 = 60 / 122 / 4;
  while (next < ac.currentTime + .16) {
    const i = step % 16, bar = (step / 16 | 0), root = ROOTS[(bar / 2 | 0) % 4], t = next;
    if (i % 4 === 0) tone(130, t, .22, 'sine', .55, music, 42);
    if (heat > .25 && i % 8 === 4) hiss(t, .13, .22, 1700, 'bandpass', music);
    if (i % 4 === 2) hiss(t, .05, .09 + heat * .06, 8000, 'highpass', music); else if (heat > .5) hiss(t, .025, .05, 9500, 'highpass', music);
    if (i % 4 !== 0) tone(hz(root - 12 + (i % 8 === 7 ? 12 : 0)), t, .15, 'sawtooth', .22, music, 0, 380 + heat * 900);
    if (heat > .1 || bar % 4 > 1) tone(hz(root + 12 + ARP[(i + bar * 3) % 16]), t, .2, 'square', .035 + heat * .035, music, 0, 1300 + heat * 2600);
    if (i === 0 && bar % 2 === 0) for (const k of [0, 3, 7]) tone(hz(root + 12 + k), t, 3.6, 'triangle', .05, music, 0, 1600);
    step++; next += s16;
  }
}
export function sfx(n, v = 1) {
  if (!ac || !on || ac.state !== 'running' || v < .05) return; const t = ac.currentTime + .002;
  switch (n) {
    case 'latch': tone(420, t, .09, 'triangle', .22 * v, master, 760); break;
    case 'fling': hiss(t, .16, .16 * v, 900, 'bandpass', master, 2600); break;
    case 'hot': hiss(t, .5, .34 * v, 500, 'bandpass', master, 5200); tone(180, t, .4, 'sawtooth', .16 * v, master, 720, 2600); break;
    case 'perfect': hiss(t, .7, .4 * v, 500, 'bandpass', master, 7000);[0, 7, 12, 19].forEach((k, i) => tone(hz(69 + k), t + i * .045, .35, 'square', .1 * v, master, 0, 4200)); break;
    case 'snap': tone(300, t, .32, 'sawtooth', .3 * v, master, 60, 1500); hiss(t, .1, .25 * v, 3000); break;
    case 'bounce': tone(170, t, .12, 'sine', .3 * v, master, 85); break;
    case 'clank': tone(900, t, .12, 'square', .13 * v, master, 500); tone(1340, t, .2, 'triangle', .16 * v); break;
    case 'spark': tone(hz(81 + Math.min(12, v * 1)), t, .09, 'triangle', .12); break;
    case 'graze': hiss(t, .12, .1 * v, 5000, 'bandpass', master, 9000); break;
    case 'cut': hiss(t, .18, .3 * v, 2500, 'bandpass', master, 700); tone(620, t, .16, 'sawtooth', .13 * v, master, 180); break;
    case 'boom': hiss(t, .7, .6 * v, 2400, 'lowpass', master, 90); tone(150, t, .55, 'sine', .7 * v, master, 32); break;
    case 'wave': [0, 5, 7, 12].forEach((k, i) => tone(hz(57 + k), t + i * .09, .4, 'sawtooth', .12, master, 0, 2600)); break;
    case 'over': [12, 8, 5, 0].forEach((k, i) => tone(hz(50 + k), t + i * .16, .6, 'sawtooth', .15, master, 0, 1500)); break;
    case 'win': [0, 4, 7, 12, 16].forEach((k, i) => tone(hz(64 + k), t + i * .09, .5, 'square', .11, master, 0, 3500)); break;
    case 'ui': tone(660, t, .06, 'triangle', .14); break;
  }
}
