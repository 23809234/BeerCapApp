// Finds the caps that look most like a photo. Runs on the device, nothing is uploaded.
// A cap is a circle that can be turned any way, so each picture is unrolled into rings (a polar map). Turning the cap
// then only slides the rings, and every turn is tried at once with a Fourier transform. Two things are compared:
// the direction of edges (lettering, shapes) and color with the photo's own tint taken out.

export const SIDE = 128;            // a built-in cap: the cap fills this square
export const SHOT = 160;            // a photo: the cap has a radius of 64 in the middle of this square
const TURNS = 64, RINGS = 14, DIRS = 6, FINE = 192, STEPS = 42, INNER = 0.06, OUTER = 0.95;
const PLANES = DIRS + 3, BINS = 20;
const EDGE = 1, TINT = 1;           // how much each part counts

const cos = Float32Array.from({ length: FINE }, (_, i) => Math.cos(i / FINE * 2 * Math.PI));
const sin = Float32Array.from({ length: FINE }, (_, i) => Math.sin(i / FINE * 2 * Math.PI));
const wave = { re: new Float32Array(TURNS * BINS), im: new Float32Array(TURNS * BINS) };
for (let k = 0; k < BINS; k++) for (let t = 0; t < TURNS; t++) { wave.re[k * TURNS + t] = Math.cos(2 * Math.PI * k * t / TURNS); wave.im[k * TURNS + t] = -Math.sin(2 * Math.PI * k * t / TURNS); }

// px: RGBA or RGB pixels. Returns the picture's rings as frequencies, scaled so that a perfect match scores 1.
// e1 and e2 squash the circle, for a cap seen at a slant.
export function describe(px, width, cx, cy, radius, step = px.length / width / width, e1 = 0, e2 = 0) {
  const L = new Float32Array(FINE * STEPS), A = new Float32Array(FINE * STEPS), B = new Float32Array(FINE * STEPS);
  for (let s = 0; s < STEPS; s++) {
    const r = radius * (INNER + (OUTER - INNER) * (s + 0.5) / STEPS);
    for (let a = 0; a < FINE; a++) {
      const x = Math.min(width - 1.001, Math.max(0, cx + r * ((1 + e1) * cos[a] + e2 * sin[a]))), y = Math.min(width - 1.001, Math.max(0, cy + r * (e2 * cos[a] + (1 - e1) * sin[a])));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * width + x0) * step, j = i + width * step;
      const w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
      const R = px[i] * w0 + px[i + step] * w1 + px[j] * w2 + px[j + step] * w3;
      const G = px[i + 1] * w0 + px[i + step + 1] * w1 + px[j + 1] * w2 + px[j + step + 1] * w3;
      const U = px[i + 2] * w0 + px[i + step + 2] * w1 + px[j + 2] * w2 + px[j + step + 2] * w3;
      const n = s * FINE + a, sum = R + G + U + 60;
      L[n] = Math.log(sum); A[n] = (R - G) / sum; B[n] = (R + G - 2 * U) / sum / 2;
    }
  }
  const map = new Float32Array(PLANES * RINGS * TURNS), mag = new Float32Array(FINE * STEPS), dir = new Float32Array(FINE * STEPS);
  for (let s = 1; s < STEPS - 1; s++) {
    const r = INNER + (OUTER - INNER) * (s + 0.5) / STEPS, along = FINE / (2 * Math.PI * r) / 2, out = STEPS / (OUTER - INNER) / 2;
    for (let a = 0; a < FINE; a++) {
      const n = s * FINE, ga = (L[n + (a + 1) % FINE] - L[n + (a + FINE - 1) % FINE]) * along, gr = (L[n + FINE + a] - L[n - FINE + a]) * out;
      mag[n + a] = Math.hypot(ga, gr); dir[n + a] = (Math.atan2(gr, ga) / (2 * Math.PI) + 1) % 1 * DIRS;
    }
  }
  // even out contrast: divide by the edge strength round about
  const local = blur(mag, FINE, STEPS, 9, 4);
  let mean = 0; for (const v of mag) mean += v; mean /= mag.length;
  const per = FINE / TURNS, deep = STEPS / RINGS;
  for (let s = 0; s < STEPS; s++) for (let a = 0; a < FINE; a++) {
    const n = s * FINE + a, area = Math.sqrt(INNER + (OUTER - INNER) * (s + 0.5) / STEPS), m = mag[n] / (local[n] + 0.4 * mean + 1e-6) * area;
    const d0 = dir[n] | 0, f = dir[n] - d0;
    const tp = (a + 0.5) / per - 0.5, t0 = Math.floor(tp), ft = tp - t0, rp = (s + 0.5) / deep - 0.5, r0 = Math.floor(rp), fr = rp - r0;
    for (let i = 0; i < 2; i++) { const ring = r0 + i; if (ring < 0 || ring >= RINGS) continue; const wr = i ? fr : 1 - fr;
      for (let j = 0; j < 2; j++) { const t = (t0 + j + TURNS) % TURNS, w = wr * (j ? ft : 1 - ft), at = ring * TURNS + t;
        map[(d0 % DIRS) * RINGS * TURNS + at] += w * m * (1 - f); map[((d0 + 1) % DIRS) * RINGS * TURNS + at] += w * m * f;
        map[DIRS * RINGS * TURNS + at] += w * area * L[n]; map[(DIRS + 1) * RINGS * TURNS + at] += w * area * A[n]; map[(DIRS + 2) * RINGS * TURNS + at] += w * area * B[n];
      } }
  }
  return pack(map);
}

function blur(src, w, h, rx, ry) {
  const mid = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -rx; x <= rx; x++) s += src[y * w + (x + w) % w]; for (let x = 0; x < w; x++) { mid[y * w + x] = s / (2 * rx + 1); s += src[y * w + (x + rx + 1) % w] - src[y * w + (x - rx + w) % w]; } }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { let s = 0, n = 0; for (let k = Math.max(0, y - ry); k <= Math.min(h - 1, y + ry); k++) { s += mid[k * w + x]; n++; } out[y * w + x] = s / n; }
  return out;
}

function pack(map) {
  const plane = RINGS * TURNS, norm = (from, to, k) => { let s = 0; for (let i = from * plane; i < to * plane; i++) s += map[i] * map[i]; s = k / Math.sqrt(s + 1e-9); for (let i = from * plane; i < to * plane; i++) map[i] *= s; };
  for (let p = 0; p < PLANES; p++) { // brightness and tint of the photo as a whole do not count
    let s = 0, wt = 0; for (let r = 0; r < RINGS; r++) { const w = Math.sqrt(INNER + (OUTER - INNER) * (r + 0.5) / RINGS); for (let t = 0; t < TURNS; t++) s += map[p * plane + r * TURNS + t]; wt += w * TURNS; }
    const keep = p < DIRS ? 1 : p === DIRS ? 1 : 0.5;
    for (let r = 0; r < RINGS; r++) { const w = Math.sqrt(INNER + (OUTER - INNER) * (r + 0.5) / RINGS); for (let t = 0; t < TURNS; t++) map[p * plane + r * TURNS + t] -= keep * s / wt * w; }
  }
  norm(0, DIRS, Math.sqrt(EDGE)); for (let i = (DIRS + 1) * plane; i < map.length; i++) map[i] *= 4; norm(DIRS, PLANES, Math.sqrt(TINT));
  const re = new Float32Array(PLANES * RINGS * BINS), im = new Float32Array(re.length);
  for (let q = 0; q < PLANES * RINGS; q++) for (let k = 0; k < BINS; k++) {
    let a = 0, b = 0; const row = q * TURNS, wv = k * TURNS;
    for (let t = 0; t < TURNS; t++) { a += map[row + t] * wave.re[wv + t]; b += map[row + t] * wave.im[wv + t]; }
    re[q * BINS + k] = a; im[q * BINS + k] = b;
  }
  return { re, im };
}

// Best score over every turn, 0 to 1.
export function compare(a, b) {
  const er = new Float32Array(BINS), ei = new Float32Array(BINS);
  for (let q = 0, i = 0; q < PLANES * RINGS; q++) for (let k = 0; k < BINS; k++, i++) { er[k] += a.re[i] * b.re[i] + a.im[i] * b.im[i]; ei[k] += a.im[i] * b.re[i] - a.re[i] * b.im[i]; }
  let best = -1;
  for (let t = 0; t < TURNS; t++) {
    let s = er[0];
    for (let k = 1; k < BINS; k++) s += 2 * (er[k] * wave.re[k * TURNS + t] + ei[k] * wave.im[k * TURNS + t]);
    if (s > best) best = s;
  }
  return best / TURNS / (EDGE + TINT);
}

// px: a SHOT by SHOT photo. refs: descriptions of the known caps. Returns a score for each.
// The aim is never perfect, so nearby circles are tried first, then the best few caps get a closer fit.
const AIM = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]];
export function search(px, refs, step = 4, close = 12) {
  const mid = (SHOT - 1) / 2, unit = SHOT * 0.4, look = p => describe(px, SHOT, mid + p[0] * unit, mid + p[1] * unit, unit * p[2], step, p[3], p[4]);
  const score = new Float32Array(refs.length).fill(-1), at = [];
  for (const size of [0.9, 1, 1.1]) for (const [x, y] of AIM) {
    const p = [x * 0.1, y * 0.1, size, 0, 0], d = look(p);
    refs.forEach((r, i) => { const v = compare(d, r); if (v > score[i]) { score[i] = v; at[i] = p; } });
  }
  const best = [...score.keys()].sort((a, b) => score[b] - score[a]).slice(0, close);
  for (const i of best) {
    let p = at[i];
    for (const by of [[.05, .05, .05, .05, .05], [.025, .025, .03, .03, .03]]) for (let k = 0; k < 5; k++) for (const sign of [1, -1]) {
      const n = [...p]; n[k] += sign * by[k];
      const v = compare(look(n), refs[i]);
      if (v > score[i]) { score[i] = v; p = n; break; }
    }
  }
  return score;
}
