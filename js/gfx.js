// Small WebGL2 renderer: additive neon geometry -> bloom -> composite over a molten planet.
let gl, cv, W = 1, H = 1, scale = 1, prog = {}, vbo, vao, quadVao, data, n = 0, fbo = {}, halfF = false, bgTick = 0;
const MAXV = 90000, ST = 10;
export const cam = { x: 0, y: 0, d: 1400, p: .6, f: 1.7, sx: 0, sy: 0 };
let cp = 1, sp = 0;

const VS = `#version 300 es
layout(location=0) in vec3 p;layout(location=1) in vec3 u;layout(location=2) in vec4 c;uniform vec4 C;uniform vec4 Q;uniform vec2 S;out vec3 v;out vec4 k;
void main(){vec3 r=p-vec3(C.xy,0.);float w=C.z+r.y*Q.y-r.z*Q.x;gl_Position=vec4(r.x*Q.z/Q.w+S.x*w,(r.y*Q.x+r.z*Q.y)*Q.z+S.y*w,0.,w);v=u;k=c;}`;
const FS = `#version 300 es
precision highp float;in vec3 v;in vec4 k;out vec4 o;
void main(){float a;if(v.z<.5){float e=max(0.,1.-abs(v.y));a=e*e*.55+smoothstep(.55,.95,e)*.9;}
else if(v.z<1.5){float d=max(0.,1.-length(v.xy));a=d*d*d;}
else if(v.z<2.5)a=1.;
else if(v.z<3.5){float d=(length(v.xy)-.88)/.028;a=exp(-d*d);}
else a=v.y*v.y;
o=vec4(k.rgb*k.a*a,1.);}`;
const QV = `#version 300 es
out vec2 u;void main(){u=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(u*2.-1.,0.,1.);}`;
const DOWN = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D t;uniform vec2 h;uniform float cut;out vec4 o;
void main(){vec3 c=texture(t,u).rgb*4.;c+=texture(t,u-h).rgb+texture(t,u+h).rgb+texture(t,u+vec2(h.x,-h.y)).rgb+texture(t,u-vec2(h.x,-h.y)).rgb;c/=8.;o=vec4(max(c-cut,0.),1.);}`;
const UP = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D t;uniform vec2 h;uniform float g;out vec4 o;
void main(){vec3 c=texture(t,u+vec2(-h.x*2.,0.)).rgb+texture(t,u+vec2(h.x*2.,0.)).rgb+texture(t,u+vec2(0.,h.y*2.)).rgb+texture(t,u+vec2(0.,-h.y*2.)).rgb;
c+=2.*(texture(t,u+vec2(-h.x,h.y)).rgb+texture(t,u+h).rgb+texture(t,u+vec2(h.x,-h.y)).rgb+texture(t,u-h).rgb);o=vec4(c/12.*g,1.);}`;
const BG = `#version 300 es
precision highp float;in vec2 u;uniform vec2 a;uniform vec2 m;uniform float t;uniform float b;out vec4 o;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float F(vec2 p){float s=0.,k=.5;for(int i=0;i<4;i++){s+=k*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p;k*=.5;}return s;}
void main(){vec2 p=(u-.5)*a;p.y*=1.25;p*=1.+.35*(u.y-.5);vec2 q=p*2.1+m;vec2 w=vec2(F(q+t*.03),F(q+vec2(5.2,1.3)-t*.024));
float f=F(q+2.3*w+t*.015);float r=1.-abs(2.*F(q*1.25+1.7*w)-1.);r=pow(max(r,0.),9.);
vec3 deep=vec3(.012,.030,.052),sea=vec3(.022,.125,.150),rust=vec3(.20,.055,.035);
vec3 c=mix(deep,sea,smoothstep(.25,.75,f));c=mix(c,rust,smoothstep(.52,.86,w.x)*.55);
c+=vec3(1.,.33,.07)*r*(.22+.14*b)*smoothstep(.38,.7,w.y);c*=(.5+.75*f)*1.9;o=vec4(c,1.);}`;
const COMP = `#version 300 es
precision highp float;in vec2 u;uniform sampler2D s,b,g;uniform float t,sh,fl;uniform vec3 fc;out vec4 o;
void main(){vec2 d=u-.5;float r=dot(d,d);vec2 k=d*(r*.012+sh*.03);
vec3 c=vec3(texture(s,u+k).r,texture(s,u).g,texture(s,u-k).b);vec3 B=vec3(texture(b,u+k*2.).r,texture(b,u).g,texture(b,u-k*2.).b);
vec3 x=texture(g,u).rgb*(1.-.35*min(1.,dot(c,vec3(.4))))+c+B;x*=1.-r*.95;x+=fc*fl*(.12+r);
x=1.-exp(-x*1.25);x=mix(vec3(dot(x,vec3(.3,.6,.1))),x,1.12);
x+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+t)*43758.5)-.5)*.022;o=vec4(x,1.);}`;

function mk(vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
  gl.linkProgram(p); const u = {}; const c = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < c; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); } return { p, u };
}
function target(w, h) {
  const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t);
  halfF ? gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null) : gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return { t, f, w, h };
}
function setup() {
  halfF = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  gl.getExtension('OES_texture_float_linear');
  if (halfF) { const t = target(4, 4); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) halfF = false; gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); }
  prog = { main: mk(VS, FS), down: mk(QV, DOWN), up: mk(QV, UP), bg: mk(QV, BG), comp: mk(QV, COMP) };
  vao = gl.createVertexArray(); gl.bindVertexArray(vao); vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  [[0, 3, 0], [1, 3, 12], [2, 4, 24]].forEach(([l, s, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, gl.FLOAT, false, ST * 4, o); });
  quadVao = gl.createVertexArray(); fbo = {}; W = H = 0; bgTick = 0;
}
export function init(canvas) {
  cv = canvas; gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) return false;
  data = new Float32Array(MAXV * ST); setup();
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); prog = null; });
  cv.addEventListener('webglcontextrestored', setup);
  return true;
}
export function setScale(s) { scale = s; }
export const getScale = () => scale;
function size() {
  const r = Math.min(window.devicePixelRatio || 1, 2) * scale, w = Math.max(2, Math.round(cv.clientWidth * r)), h = Math.max(2, Math.round(cv.clientHeight * r));
  if (w === W && h === H) return; W = w; H = h; cv.width = w; cv.height = h;
  for (const k in fbo) { const a = Array.isArray(fbo[k]) ? fbo[k] : [fbo[k]]; a.forEach(x => { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }); }
  fbo = { s: target(w, h), b: [], g: target(Math.max(2, w >> 2), Math.max(2, h >> 2)) }; bgTick = 0;
  let bw = w, bh = h; for (let i = 0; i < 5; i++) { bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); fbo.b.push(target(bw, bh)); }
}
export function begin() { n = 0; cp = Math.cos(cam.p); sp = Math.sin(cam.p); if (gl && prog) size(); }
export function project(x, y, z = 0) {
  const rx = x - cam.x, ry = y - cam.y, w = cam.d + ry * sp - z * cp, as = cv.clientWidth / cv.clientHeight;
  return { x: (rx * cam.f / as / w + cam.sx + 1) * .5 * cv.clientWidth, y: (1 - ((ry * cp + z * sp) * cam.f / w + cam.sy)) * .5 * cv.clientHeight, ok: w > 10 };
}
// Distance so that a w x h world rectangle fits on screen.
export function fit(w, h) { const as = cv.clientWidth / cv.clientHeight; return cam.f * Math.max(h / 2, w / 2 / as); }
function V(x, y, z, u, v, k, c, a) { let i = n * ST; data[i++] = x; data[i++] = y; data[i++] = z; data[i++] = u; data[i++] = v; data[i++] = k; data[i++] = c[0]; data[i++] = c[1]; data[i++] = c[2]; data[i] = a; n++; }
export function line(x1, y1, z1, x2, y2, z2, w, c, a, a2 = a, w2 = w) {
  if (n > MAXV - 6) return; const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy); let nx, ny;
  if (l < .01) { nx = 1; ny = 0; } else { nx = -dy / l; ny = dx / l; }
  const ax = nx * w, ay = ny * w, bx = nx * w2, by = ny * w2;
  V(x1 - ax, y1 - ay, z1, 0, -1, 0, c, a); V(x1 + ax, y1 + ay, z1, 0, 1, 0, c, a); V(x2 + bx, y2 + by, z2, 0, 1, 0, c, a2);
  V(x1 - ax, y1 - ay, z1, 0, -1, 0, c, a); V(x2 + bx, y2 + by, z2, 0, 1, 0, c, a2); V(x2 - bx, y2 - by, z2, 0, -1, 0, c, a2);
}
export function wall(x1, y1, x2, y2, h1, h2, c, a, a2) {
  if (n > MAXV - 6) return;
  V(x1, y1, 0, 0, .15, 4, c, a); V(x1, y1, h1, 0, 1, 4, c, a); V(x2, y2, h2, 0, 1, 4, c, a2); V(x1, y1, 0, 0, .15, 4, c, a); V(x2, y2, h2, 0, 1, 4, c, a2); V(x2, y2, 0, 0, .15, 4, c, a2);
}
function bill(x, y, z, s, k, c, a) {
  if (n > MAXV - 6) return; const uy = cp * s, uz = sp * s;
  V(x - s, y - uy, z - uz, -1, -1, k, c, a); V(x + s, y - uy, z - uz, 1, -1, k, c, a); V(x + s, y + uy, z + uz, 1, 1, k, c, a);
  V(x - s, y - uy, z - uz, -1, -1, k, c, a); V(x + s, y + uy, z + uz, 1, 1, k, c, a); V(x - s, y + uy, z + uz, -1, 1, k, c, a);
}
export const glow = (x, y, z, s, c, a) => bill(x, y, z, s, 1, c, a);
export function ring(x, y, z, s, c, a) {
  if (n > MAXV - 6) return;
  V(x - s, y - s, z, -1, -1, 3, c, a); V(x + s, y - s, z, 1, -1, 3, c, a); V(x + s, y + s, z, 1, 1, 3, c, a); V(x - s, y - s, z, -1, -1, 3, c, a); V(x + s, y + s, z, 1, 1, 3, c, a); V(x - s, y + s, z, -1, 1, 3, c, a);
}
export function tri(a, b, d, c, al) { if (n > MAXV - 3) return; V(a[0], a[1], a[2], 0, 0, 2, c, al); V(b[0], b[1], b[2], 0, 0, 2, c, al); V(d[0], d[1], d[2], 0, 0, 2, c, al); }

const pass = (P, tgt) => { gl.useProgram(P.p); gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.f : null); gl.viewport(0, 0, tgt ? tgt.w : W, tgt ? tgt.h : H); };
const tex = (i, t) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.t); };
export function end(t, fx) {
  if (!prog || !gl || gl.isContextLost()) return;
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(quadVao);
  if (bgTick++ % 2 === 0) { pass(prog.bg, fbo.g); gl.uniform2f(prog.bg.u.a, Math.min(1.6, W / H), Math.min(1.6, H / W)); gl.uniform2f(prog.bg.u.m, cam.x * .00042, cam.y * .00042); gl.uniform1f(prog.bg.u.t, t % 5000); gl.uniform1f(prog.bg.u.b, fx.beat); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  pass(prog.main, fbo.s); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * ST);
  const u = prog.main.u; gl.uniform4f(u.C, cam.x, cam.y, cam.d, 0); gl.uniform4f(u.Q, cp, sp, cam.f, W / H); gl.uniform2f(u.S, cam.sx, cam.sy); gl.drawArrays(gl.TRIANGLES, 0, n);
  gl.disable(gl.BLEND); gl.bindVertexArray(quadVao); let src = fbo.s;
  gl.useProgram(prog.down.p); gl.uniform1i(prog.down.u.t, 0);
  fbo.b.forEach((b, i) => { pass(prog.down, b); tex(0, src); gl.uniform2f(prog.down.u.h, .5 / b.w, .5 / b.h); gl.uniform1f(prog.down.u.cut, i ? 0 : .12); gl.drawArrays(gl.TRIANGLES, 0, 3); src = b; });
  gl.enable(gl.BLEND);
  for (let i = fbo.b.length - 1; i > 0; i--) { pass(prog.up, fbo.b[i - 1]); tex(0, fbo.b[i]); gl.uniform1i(prog.up.u.t, 0); gl.uniform2f(prog.up.u.h, .5 / fbo.b[i].w, .5 / fbo.b[i].h); gl.uniform1f(prog.up.u.g, .95); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  gl.disable(gl.BLEND); pass(prog.comp, null); const c = prog.comp.u; tex(0, fbo.s); tex(1, fbo.b[0]); tex(2, fbo.g);
  gl.uniform1i(c.s, 0); gl.uniform1i(c.b, 1); gl.uniform1i(c.g, 2); gl.uniform1f(c.t, t % 10); gl.uniform1f(c.sh, fx.shock); gl.uniform1f(c.fl, fx.flash); gl.uniform3fv(c.fc, fx.flashC); gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// Springy floor grid
export class Grid {
  constructor(R, nodes) {
    this.s = R > 700 ? 62 : 46; const s = this.s, m = this.m = Math.ceil(R / s), w = this.w = 2 * m + 1; this.R = R;
    this.z = new Float32Array(w * w); this.v = new Float32Array(w * w); this.b = new Float32Array(w * w); this.on = new Uint8Array(w * w);
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const x = (i - m) * s, y = (j - m) * s; this.on[j * w + i] = Math.hypot(x, y) < R - 6 ? 1 : 0; let z = 0; for (const q of nodes) { const d2 = (q.x - x) ** 2 + (q.y - y) ** 2; z -= 60 * Math.exp(-d2 / 5200); } this.b[j * w + i] = z; }
  }
  push(x, y, f, r) {
    const { s, m, w } = this, i0 = Math.max(0, Math.floor((x - r) / s + m)), i1 = Math.min(w - 1, Math.ceil((x + r) / s + m)), j0 = Math.max(0, Math.floor((y - r) / s + m)), j1 = Math.min(w - 1, Math.ceil((y + r) / s + m));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const dx = (i - m) * s - x, dy = (j - m) * s - y, k = 1 - Math.sqrt(dx * dx + dy * dy) / r; if (k > 0) this.v[j * w + i] += f * k; }
  }
  step(dt) {
    const { z, v, w, on } = this; dt = Math.min(dt, .022); const damp = Math.exp(-2.6 * dt);
    for (let j = 1; j < w - 1; j++) for (let i = 1; i < w - 1; i++) { const q = j * w + i; if (!on[q]) continue; v[q] = (v[q] + ((z[q - 1] + z[q + 1] + z[q - w] + z[q + w] - 4 * z[q]) * 150 - z[q] * 22) * dt) * damp; }
    for (let q = 0; q < z.length; q++) if (on[q]) z[q] = Math.max(-140, Math.min(140, z[q] + v[q] * dt));
  }
  draw(vx, vy, vr) {
    const { z, b, w, m, s, on } = this, c = [0, 0, 0];
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
      const q = j * w + i; if (!on[q]) continue; const x = (i - m) * s, y = (j - m) * s; if (Math.abs(x - vx) > vr || Math.abs(y - vy) > vr) continue;
      const h = z[q], e = Math.min(1, Math.abs(h) / 45), l = .085 + e * .6; c[0] = .10 + e * (h > 0 ? 1 : .25); c[1] = .62 + e * .15; c[2] = .72 + e * (h > 0 ? -.35 : .5);
      if (i < w - 1 && on[q + 1]) line(x, y, h + b[q], x + s, y, z[q + 1] + b[q + 1], 2.2, c, l);
      if (j < w - 1 && on[q + w]) line(x, y, h + b[q], x, y + s, z[q + w] + b[q + w], 2.2, c, l);
    }
  }
}
