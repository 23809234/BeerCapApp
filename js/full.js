// A board on the whole screen, to zoom, move and tilt. Drawn with WebGL 2, only when something changes.
// Lengths are in board pixels. The board lies at z = 0, the cap faces a little above it.
const TILT = 0.95, EASE = t => 1 - (1 - t) ** 3;

let able;
export const canTilt = () => (able ??= (() => { try { const g = document.createElement('canvas').getContext('webgl2'); g?.getExtension('WEBGL_lose_context')?.loseContext(); return !!g; } catch { return false; } })());

const VIEW = `
uniform mat3 turn; uniform vec2 center, view, shift; uniform float scale, far;
vec4 place(vec3 p) { vec3 q = turn * (p - vec3(center, 0.)); float w = (far - q.z) / far; return vec4(q.xy * scale * 2. / view + shift * w, 0., w); }`;

// The wood: one sheet. Where the picture is see-through, look along the line of sight for the cut edge below, then for the shadow on the wall.
// Most of the time goes here, so clear pixels stop as early as they can.
const WOOD = [`#version 300 es
${VIEW}
uniform vec2 size; uniform float margin; in vec2 corner; out vec3 p;
void main() { p = vec3(corner * (size * .5 + margin), 0); gl_Position = place(p); }`, `#version 300 es
precision highp float;
uniform sampler2D pic; uniform vec2 size; uniform vec3 eye; uniform float thick, wall, glow; in vec3 p; out vec4 color;
vec4 at(vec2 q, float lod) { vec2 uv = vec2(q.x, -q.y) / size + .5; if (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) return vec4(0); return textureLod(pic, uv, lod); }
void main() {
  vec2 uv = vec2(p.x, -p.y) / size + .5; float pixel = length(fwidth(uv) * size), lod = max(0., log2(pixel) - .5);
  color = at(p.xy, lod); color.rgb *= glow;
  if (color.a > .97) return;
  vec3 dir = p - eye; vec2 slope = dir.xy / -dir.z; float reach = length(slope) * thick;
  if (at(p.xy + slope * thick * .5, max(3., log2(reach + 1.))).a > .004) {
    float n = clamp(ceil(reach / pixel), 1., 20.);
    for (float i = 1.; i <= n; i++) {
      float a = at(p.xy + slope * thick * i / n, lod).a;
      if (a > .5) { vec3 edge = mix(vec3(.30, .18, .10), vec3(.13, .075, .045), i / n); color += vec4(edge, 1) * (1. - color.a); return; }
    }
  }
  vec2 q = p.xy + slope * wall; float a = at(q + vec2(9, 9), 4.5).a + at(q + vec2(-9, 9), 4.5).a + at(q + vec2(9, -9), 4.5).a + at(q - 9., 4.5).a;
  color += vec4(0, 0, 0, a * .105) * (1. - color.a);
}`];

// Round pieces: the sides of a cap as stacked discs, its face, and the ring around the picked cap.
const DISC = [`#version 300 es
${VIEW}
uniform float lift; in vec2 corner; in vec4 spot; in vec4 paint; out vec2 q; out vec2 where; out vec4 tint; flat out float kind;
void main() { q = corner * 1.12; where = spot.xy + q * spot.z; tint = paint; kind = spot.w; gl_Position = place(vec3(where, paint.a * lift * spot.z)); }`, `#version 300 es
precision highp float;
uniform sampler2D pic; uniform vec2 size; uniform mat3 turn; uniform int mode; in vec2 q; in vec2 where; in vec4 tint; flat in float kind; out vec4 color;
const vec3 LAMP = normalize(vec3(-.35, .6, 1.)); const vec3 HALF = normalize(LAMP + vec3(0, 0, 1));
void main() {
  float d = length(q), f = max(fwidth(d), 1e-4);
  if (mode == 2) { float wide = clamp(1.3 * f, .035, .08), a = smoothstep(f, -f, abs(d - .99 - wide) - wide); color = vec4(.886, .706, .361, 1) * a; return; }
  if (mode == 0) { // side: crimped at the bottom, round at the top. Only the outer ring can be seen past the disc above
    if (d < .86 || d > 1.11) { color = vec4(0); return; }
    float low = 1. - tint.a, crimp = cos(21. * atan(q.y, q.x)), rim = 1. + .07 * low + .022 * low * crimp, a = smoothstep(f, -f, d - rim);
    float lit = .62 + .38 * dot(normalize(turn * vec3(q / max(d, .01), .35)), LAMP) + .12 * crimp;
    color = vec4(tint.rgb * lit * (1. - .45 * low), 1) * a; return;
  }
  float a = smoothstep(f, -f, d - .985);
  vec4 t = mode == 3 ? vec4(tint.rgb, 1) : mode == 1 ? texture(pic, vec2(where.x, -where.y) / size + .5) : texture(pic, vec2(q.x, -q.y) * .5 + .5);
  vec3 flat_ = normalize(vec3(q * (.10 + .55 * pow(min(d, 1.), 6.)), 1.)), now = turn * flat_; // the face is a shallow dome
  float more = dot(now, LAMP) - dot(flat_, LAMP), shine = pow(max(dot(now, HALF), 0.), 90.) - pow(max(dot(flat_, HALF), 0.), 90.);
  color = vec4(clamp(t.rgb * (1. + .55 * more) + .34 * max(shine, 0.), 0., 1.), 1) * a;
}`];

export function fullView(box, { board, spots, holes, start, keep, tap, hover }) {
  const canvas = box.querySelector('canvas'), $ = s => box.querySelector(s), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const W = board.w, H = board.h, lift = 0.3;
  let gl, wood, disc, buf, woodPic, pics = new Map(), woodImg = null, dead = false, frame = 0, moving = 0, loading = 0;
  let list = [], open = [], vw = 1, vh = 1, dpr = 0, fit = 1, most = 1, shiftY = 0, picked = '', mode = 'tilt', chosen = false;
  const now = { x: 0, y: 0, k: 1, a: 0, b: 0, ...start }; // center, zoom (1 is the whole board), tilt up and tilt sideways
  const s = () => fit * now.k, far = () => 1.25 * Math.max(vw, vh) / s();

  /* what is on the board */
  function setSpots(a, b) {
    list = a.map(c => ({ ...c, x: c.x / 100 * W - W / 2, y: H / 2 - c.y / 100 * H, r: c.r / 100 * W }));
    open = b.map(c => ({ ...c, x: c.x / 100 * W - W / 2, y: H / 2 - c.y / 100 * H, r: c.r / 100 * W }));
    if (gl) { fill(); ask(); }
  }
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

  /* geometry: R turns the board, spot() finds the place on the board under a point on the screen */
  function turn() { const [sa, ca, sb, cb] = [Math.sin(now.a), Math.cos(now.a), Math.sin(now.b), Math.cos(now.b)]; return [[cb, 0, sb], [sa * sb, ca, -sa * cb], [-ca * sb, sa, ca * cb]]; }
  const back = (R, v) => [0, 1, 2].map(i => R[0][i] * v[0] + R[1][i] * v[1] + R[2][i] * v[2]);
  function under(px, py, z = 0) {
    const R = turn(), d = far(), dir = [(px - vw / 2) / s(), (vh / 2 - shiftY - py) / s(), -d], n = [R[0][2], R[1][2], R[2][2]], dot = n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2];
    if (dot > -1e-6) return null;
    const t = (z - n[2] * d) / dot, p = back(R, [dir[0] * t, dir[1] * t, d + dir[2] * t]);
    return [p[0] + now.x, p[1] + now.y];
  }
  const near = (px, py) => {
    for (const [set, up] of [[list, true], [open, false]]) for (const c of set) { const p = under(px, py, up ? c.r * lift : 0); if (p && Math.hypot(p[0] - c.x, p[1] - c.y) < c.r * 1.12) return c; }
    return null;
  };

  /* WebGL */
  function program([v, f]) {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(([t, code]) => { const x = gl.createShader(t); gl.shaderSource(x, code); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); });
    ['corner', 'spot', 'paint'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    gl.linkProgram(p);
    return { p, u: new Proxy({}, { get: (c, n) => (n in c ? c[n] : (c[n] = gl.getUniformLocation(p, n))) }) };
  }
  function texture(img) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
    const best = gl.getExtension('EXT_texture_filter_anisotropic'); if (best) gl.texParameterf(gl.TEXTURE_2D, best.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }
  function setup() {
    gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return false;
    wood = program(WOOD); disc = program(DISC); pics = new Map();
    buf = { quad: gl.createBuffer(), spots: gl.createBuffer() };
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (woodImg) woodPic = texture(woodImg);
    fill();
    return true;
  }
  const SIDES = 9;
  function fill() { // one row per disc: x, y, r, kind, then color and height. Sides first, from the bottom up, then one face per cap
    const rows = [];
    for (let i = 0; i < SIDES; i++) for (const c of list) rows.push(c.x, c.y, c.r, 0, ...rgb(c.edge), i / SIDES);
    for (const c of list) rows.push(c.x, c.y, c.r, 1, ...rgb(c.edge), 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.spots); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows), gl.STATIC_DRAW);
  }
  function discs(first, count) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.spots);
    for (const i of [1, 2]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, first * 32 + (i - 1) * 16); gl.vertexAttribDivisor(i, 1); }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
  function common(x, R) {
    gl.useProgram(x.p);
    gl.uniformMatrix3fv(x.u.turn, false, [R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]]);
    gl.uniform2f(x.u.center, now.x, now.y); gl.uniform2f(x.u.view, vw, vh); gl.uniform2f(x.u.shift, 0, 2 * shiftY / vh); gl.uniform1f(x.u.scale, s()); gl.uniform1f(x.u.far, far()); gl.uniform2f(x.u.size, W, H);
  }
  function paint() {
    if (dead || !gl || gl.isContextLost()) return;
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (!woodPic) return;
    const R = turn(), r0 = list[0]?.r || W * .022, thick = r0 * .5, eye = back(R, [0, 0, far()]);
    common(wood, R);
    for (const i of [1, 2]) gl.disableVertexAttribArray(i);
    gl.bindTexture(gl.TEXTURE_2D, woodPic);
    gl.uniform1f(wood.u.thick, thick); gl.uniform3f(wood.u.eye, eye[0] + now.x, eye[1] + now.y, eye[2]); gl.uniform1f(wood.u.glow, 1 + .16 * (R[1][2] * .8 - R[0][2] * .5));
    gl.uniform1f(wood.u.wall, thick + r0 * 1.1); gl.uniform1f(wood.u.margin, 40 + r0 * 3); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!list.length) return;
    common(disc, R); gl.uniform1f(disc.u.lift, lift);
    const n = list.length;
    if (Math.abs(now.a) + Math.abs(now.b) > .01) { gl.uniform1i(disc.u.mode, 0); discs(0, n * SIDES); }
    gl.uniform1i(disc.u.mode, 1); discs(n * SIDES, n);
    list.forEach((c, i) => {
      const t = pics.get(c.src)?.t;
      if (!t && !c.own) return;
      gl.uniform1i(disc.u.mode, t ? 4 : 3); if (t) gl.bindTexture(gl.TEXTURE_2D, t); discs(n * SIDES + i, 1);
    });
    const p = list.findIndex(c => c.id === picked);
    if (p >= 0) { gl.uniform1i(disc.u.mode, 2); discs(n * SIDES + p, 1); }
  }
  const ask = () => { frame ||= requestAnimationFrame(() => { frame = 0; paint(); fetchPics(); }); };
  const resize = () => { canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr); };

  /* The cap pictures are much sharper than the board picture. Up close, the ones on screen are used instead. */
  function fetchPics() {
    if (dead || loading > 5) return;
    const close = s() * dpr > 1.8, seen = list.filter(c => {
      if (!c.src || pics.has(c.src) || !(close || c.own)) return false;
      const a = under(0, 0), b = under(vw, vh), e = under(vw, 0), f = under(0, vh); if (!a || !b || !e || !f) return true;
      const xs = [a[0], b[0], e[0], f[0]], ys = [a[1], b[1], e[1], f[1]];
      return c.own || (c.x > Math.min(...xs) - c.r && c.x < Math.max(...xs) + c.r && c.y > Math.min(...ys) - c.r && c.y < Math.max(...ys) + c.r);
    }).sort((a, b) => Math.hypot(a.x - now.x, a.y - now.y) - Math.hypot(b.x - now.x, b.y - now.y));
    for (const c of seen.slice(0, 6 - loading)) {
      const img = new Image(), was = gl; loading++; pics.set(c.src, {});
      if (new URL(c.src, location).origin !== location.origin && !/^(blob|data):/.test(c.src)) img.crossOrigin = 'anonymous';
      img.onload = () => { loading--; if (dead || gl !== was || gl.isContextLost()) return; try { pics.set(c.src, { t: texture(img) }); } catch { /* the board picture stays */ } ask(); };
      img.onerror = () => { loading--; };
      img.src = c.src;
    }
  }

  /* moving */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function settle() {
    now.k = clamp(now.k, 1, most); now.a = clamp(now.a, -TILT, TILT); now.b = clamp(now.b, -TILT, TILT);
    const room = 1 - 1 / now.k; now.x = clamp(now.x, -W / 2 * room, W / 2 * room); now.y = clamp(now.y, -H / 2 * room, H / 2 * room);
    if (!chosen) mode = now.k > 1.03 ? 'move' : 'tilt';
    box.dataset.mode = mode; $('[data-act=move]').setAttribute('aria-pressed', mode === 'move'); $('[data-act=tilt]').setAttribute('aria-pressed', mode === 'tilt');
    $('[data-act=out]').disabled = now.k <= 1.001; $('[data-act=in]').disabled = now.k >= most - .001; $('[data-act=flat]').disabled = Math.abs(now.a) + Math.abs(now.b) < .004 && now.k <= 1.001;
    ask();
  }
  function zoom(k, px = vw / 2, py = vh / 2 - shiftY) { const a = under(px, py); now.k = clamp(k, 1, most); const b = under(px, py); if (a && b) { now.x += a[0] - b[0]; now.y += a[1] - b[1]; } settle(); }
  function glide(goal, ms = 420, done) {
    cancelAnimationFrame(moving);
    if (still) { Object.assign(now, goal); settle(); return done?.(); }
    const from = { ...now }, t0 = performance.now(), gaps = []; let was = t0;
    const tick = t => {
      const e = EASE(clamp((t - t0) / ms, 0, 1)); for (const i in goal) now[i] = from[i] + (goal[i] - from[i]) * e;
      gaps.push(t - was); was = t; settle();
      if (t - t0 < ms && !dead) { moving = requestAnimationFrame(tick); return; }
      if (!dead && dpr > 1 && gaps.length > 2 && gaps.sort((a, b) => a - b)[gaps.length >> 1] > 28) { dpr = Math.max(1, dpr * .7); resize(); paint(); } // it cannot keep up: fewer pixels from now on
      done?.();
    };
    moving = requestAnimationFrame(tick);
  }
  function glideZoom(k, px, py) { // zoom towards a point, in steps
    cancelAnimationFrame(moving); const k0 = now.k, k1 = clamp(k, 1, most), t0 = performance.now(), ms = still ? 0 : 320;
    const tick = t => { const e = ms ? EASE(clamp((t - t0) / ms, 0, 1)) : 1; zoom(k0 * (k1 / k0) ** e, px, py); if (e < 1 && !dead) moving = requestAnimationFrame(tick); };
    moving = requestAnimationFrame(tick);
  }

  const fingers = new Map(); let moved = false, last = null, lastTap = 0, speed = [0, 0], stamp = 0, turnKey = false;
  const spot = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const pair = () => { const [p, q] = [...fingers.values()]; return { x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2, d: Math.hypot(p[0] - q[0], p[1] - q[1]) }; };
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    cancelAnimationFrame(moving); try { canvas.setPointerCapture(e.pointerId); } catch { /* already up */ }
    fingers.set(e.pointerId, spot(e)); if (fingers.size === 1) { moved = false; speed = [0, 0]; } last = fingers.size === 2 ? pair() : null; turnKey = e.button === 2 || e.shiftKey;
  });
  canvas.addEventListener('pointermove', e => {
    const at = spot(e), old = fingers.get(e.pointerId);
    if (!old) { if (e.pointerType === 'mouse') { const c = near(...at); canvas.style.cursor = c ? 'pointer' : ''; hover(c?.id ? c : null); } return; }
    if (!moved && fingers.size === 1 && Math.hypot(at[0] - old[0], at[1] - old[1]) < 7) return;
    moved = true; fingers.set(e.pointerId, at);
    const dx = at[0] - old[0], dy = at[1] - old[1];
    if (fingers.size === 2) {
      const p = pair();
      if (last) { const a = under(last.x, last.y); now.k = clamp(now.k * p.d / (last.d || 1), 1, most); const b = under(p.x, p.y); if (a && b) { now.x += a[0] - b[0]; now.y += a[1] - b[1]; } settle(); }
      last = p;
    } else if (mode === 'tilt' || turnKey) { now.b += dx * .006; now.a += dy * .006; settle(); }
    else { const a = under(...old), b = under(...at); if (a && b) { now.x += a[0] - b[0]; now.y += a[1] - b[1]; settle(); } const t = performance.now(), dt = Math.max(8, t - stamp); stamp = t; speed = [dx / dt, dy / dt]; }
  });
  const up = e => {
    if (!fingers.has(e.pointerId)) return;
    const at = fingers.get(e.pointerId); fingers.delete(e.pointerId); last = null;
    if (fingers.size) { moved = true; return; }
    if (moved) {
      if (mode === 'move' && !still && !turnKey && performance.now() - stamp < 60 && Math.hypot(...speed) > .25) { // let go while moving: it slides on
        let [x, y] = speed, t0 = performance.now(); const tick = t => { const dt = Math.min(40, t - t0); t0 = t; now.x -= x * dt / s(); now.y += y * dt / s(); x *= .94 ** (dt / 16); y *= .94 ** (dt / 16); settle(); if (Math.hypot(x, y) > .02 && !dead) moving = requestAnimationFrame(tick); };
        moving = requestAnimationFrame(tick);
      }
      keep({ ...now }); return;
    }
    if (e.type === 'pointercancel' || e.button > 0) return;
    const c = near(...at), t = performance.now();
    if (c) { lastTap = 0; return tap(c, e.pointerType); }
    if (t - lastTap < 320) { lastTap = 0; now.k > 1.2 ? glide({ x: 0, y: 0, k: 1 }) : glideZoom(3, ...at); } else lastTap = t;
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); cancelAnimationFrame(moving); zoom(now.k * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 20 : 1), -60, 60) * (e.ctrlKey ? .012 : .004)), ...spot(e)); keep({ ...now }); }, { passive: false });
  canvas.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] || [];
    if (x !== undefined) { if (mode === 'tilt' || e.shiftKey) glide({ a: now.a + y * .14, b: now.b + x * .14 }, 160); else glide({ x: now.x + x * 90 / s(), y: now.y - y * 90 / s() }, 160); }
    else if (e.key === '+' || e.key === '=') act.in(); else if (e.key === '-') act.out(); else if (e.key === '0') act.flat(); else return;
    e.preventDefault();
  });
  const act = {
    in: () => glideZoom(now.k * 1.7), out: () => glideZoom(now.k / 1.7), flat: () => { chosen = false; glide({ x: 0, y: 0, k: 1, a: 0, b: 0 }, 420, () => keep({ ...now })); },
    move: () => { chosen = true; mode = 'move'; settle(); }, tilt: () => { chosen = true; mode = 'tilt'; settle(); },
  };
  box.addEventListener('click', e => { act[e.target.closest('[data-act]')?.dataset.act]?.(); });

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); woodPic = null; });
  canvas.addEventListener('webglcontextrestored', () => { if (!dead && setup()) ask(); });
  const watch = new ResizeObserver(() => {
    const b = canvas.getBoundingClientRect(); if (!b.width) return;
    vw = b.width; vh = b.height; dpr ||= Math.min(2, devicePixelRatio || 1); resize();
    const top = $('.bigview-top').offsetHeight + 8, low = $('.bigview-low').offsetHeight + 12;
    fit = Math.min((vw - 24) / W, (vh - top - low) / H); shiftY = (low - top) / 2; if (fit <= 0) fit = Math.min(vw / W, vh / H);
    most = Math.max(2, Math.min(vw, vh) * .72 / (2 * (list[0]?.r || W * .022)) / fit);
    settle(); paint();
  });

  setSpots(spots, holes);
  if (!setup()) return null;
  watch.observe(canvas);
  const img = new Image();
  img.onload = () => { if (dead) return; woodImg = img; if (gl.isContextLost()) return; woodPic = texture(img); box.classList.add('ready'); if (!start && !still) { now.a = -.5; now.b = -.55; glide({ a: 0, b: 0 }, 1100); } else ask(); };
  img.onerror = () => { $('#peek').textContent = 'The picture of this board did not load. Check the connection and try again.'; };
  img.src = board.img;
  settle();
  return {
    pick(id) { picked = id; ask(); },
    set: setSpots,
    leave() { dead = true; watch.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(moving); gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
