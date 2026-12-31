/** Potted plants, grown the way each one grows: stems first, then leaves where they would sit on them. */
import { partsBounds, tube } from './parts.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const rnd = (seed) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const TURN = 2.39996; // each leaf turns by the golden angle from the one below
const mixP = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const along = (pts, t) => { const x = Math.min(0.9999, Math.max(0, t)) * (pts.length - 1); const i = Math.floor(x); return mixP(pts[i], pts[i + 1], x - i); };
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const move = (p, d, k) => p.map((v, i) => v + d[i] * k);

/** A leaf leaving `at` towards azimuth a, raised by e radians, its upper side facing the light. */
const leafAt = (at, a, e, len, w, extra) => {
  const out = [Math.cos(a), 0, Math.sin(a)];
  const dir = [out[0] * Math.cos(e), Math.sin(e), out[2] * Math.cos(e)];
  return { s: 'leaf', m: 'leaf', p: at, to: move(at, dir, len), w, up: [-out[0] * Math.sin(e), Math.cos(e), -out[2] * Math.sin(e)], ...extra };
};

const GROW = {
  fiddle(h, ph, r) {
    const P = [];
    const k = h / 1.6;
    const stems = [[[0, ph * 0.8, 0], [0.02, h * 0.36, 0.01], [-0.01, h * 0.62, 0.02], [0.02, h * 0.92, 0]], [[0.01, h * 0.42, 0.01], [0.1 * k, h * 0.55, 0.06 * k], [0.15 * k, h * 0.78, 0.1 * k]], [[-0.005, h * 0.5, 0.01], [-0.09 * k, h * 0.6, -0.07 * k], [-0.13 * k, h * 0.8, -0.12 * k]]];
    stems.forEach((pts, s) => {
      P.push(tube('trunk', pts, s ? 0.0075 * k : 0.012 * k));
      const n = s ? 11 : 19;
      for (const i of range(n)) {
        const t = s ? 0.3 + (0.7 * i) / (n - 1) : 0.42 + (0.58 * i) / (n - 1);
        const up = i / (n - 1);
        const a = i * TURN + s * 2 + (r() - 0.5) * 0.4;
        const e = -0.25 + up ** 1.6 * 1.45 + (r() - 0.5) * 0.35;
        const at = along(pts, t);
        const base = move(at, unit([Math.cos(a), 0.5 + up, Math.sin(a)]), 0.035 * k);
        const len = (0.31 - 0.11 * up + r() * 0.05) * k;
        P.push(tube('stem', [at, base], 0.0028 * k), leafAt(base, a, e, len, len * (0.6 + r() * 0.1), { shape: 'fiddle', arch: 0.1 + r() * 0.1, fold: 0.22, tone: up > 0.85 ? 2 : Math.floor(r() * 4) }));
      }
    });
    return P;
  },
  olive(h, ph, r) {
    const P = [];
    const k = h / 1.6;
    const trunk = [[0, ph * 0.8, 0], [0.025 * k, h * 0.34, 0.01], [-0.01, h * 0.5, 0.015], [0.01, h * 0.7, 0]];
    P.push(tube('trunk', trunk, 0.014 * k));
    for (const i of range(20)) {
      const a = i * TURN;
      const v = i / 19;
      const from = along(trunk, 0.72 + 0.28 * v);
      const reach = (0.27 + 0.09 * Math.sin(Math.PI * v)) * k;
      const e = -0.3 + v * 1.75;
      const end = move(from, [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], reach);
      const pts = [from, move(mixP(from, end, 0.55), [0, 1, 0], 0.03 * k), end];
      P.push(tube('trunk', pts, 0.0042 * k));
      for (const j of range(5)) {
        const root = along(pts, 0.3 + j * 0.16);
        const b = a + (j % 2 ? 1 : -1) * 0.95 + (r() - 0.5) * 0.6;
        const f = e + (r() - 0.35) * 0.8;
        const twig = j === 4 ? [root, move(end, [Math.cos(a), 0.4, Math.sin(a)], 0.06 * k)] : [root, move(root, [Math.cos(b) * Math.cos(f), Math.sin(f), Math.sin(b) * Math.cos(f)], (0.12 + r() * 0.07) * k)];
        P.push(tube('trunk', twig, 0.0018 * k));
        const face = Math.atan2(twig[1][2] - twig[0][2], twig[1][0] - twig[0][0]);
        for (const q of range(7)) for (const side of [-1, 1]) {
          const len = (0.05 + r() * 0.022) * k;
          P.push(leafAt(along(twig, 0.12 + q * 0.14), face + side * (0.75 + r() * 0.4), 0.15 + r() * 0.7, len, len * 0.27, { shape: 'lance', arch: 0.05, fold: 0.15, tone: Math.floor(r() * 4) }));
        }
      }
    }
    return P;
  },
  snake(h, ph, r) {
    return range(17).map((i) => {
      const a = i * TURN;
      const q = 0.012 + 0.085 * Math.sqrt(i / 17);
      const len = (h - ph * 0.85) * (i < 2 ? 1 : 0.5 + 0.45 * r());
      const lean = 0.05 + q * 1.6 + r() * 0.08;
      const face = a + (r() - 0.5) * 1.6;
      return { s: 'leaf', m: 'leaf', p: [Math.cos(a) * q, ph * 0.84, Math.sin(a) * q], to: [Math.cos(a) * (q + lean * len), ph * 0.84 + len, Math.sin(a) * (q + lean * len)], w: 0.05 + len * 0.028, up: [-Math.cos(face), 0.1, -Math.sin(face)], shape: 'blade', arch: (r() - 0.6) * 0.07, fold: 0.42, tone: i % 4 };
    });
  },
  monstera(h, ph, r) {
    const P = [];
    const k = h / 1.4;
    for (const i of range(15)) {
      const v = i / 14; // outer, lower leaves first
      const a = i * TURN + (r() - 0.5) * 0.3;
      const out = (0.36 - 0.27 * v) * k;
      const y = ph + (h - ph) * (0.3 + 0.62 * v ** 0.8);
      const end = [Math.cos(a) * out, y, Math.sin(a) * out];
      P.push(tube('stem', [[Math.cos(a) * 0.03, ph * 0.8, Math.sin(a) * 0.03], [Math.cos(a) * out * 0.35, ph + (y - ph) * 0.62, Math.sin(a) * out * 0.35], end], 0.0055 * k));
      const len = (0.3 - 0.07 * v + r() * 0.04) * k;
      P.push(leafAt(end, a, -0.55 + v * 0.75 + (r() - 0.5) * 0.3, len, len * 0.92, { shape: v > 0.92 ? 'heart' : 'monstera', arch: 0.13, fold: 0.16, tone: v > 0.85 ? 2 : Math.floor(r() * 4) }));
    }
    return P;
  },
  palm(h, ph, r) {
    const P = [];
    for (const i of range(12)) {
      const v = i / 11;
      const a = i * TURN + (r() - 0.5) * 0.2;
      const out = (0.52 - 0.34 * v) * (h / 1.6);
      const top = ph + (h - ph) * (0.62 + 0.36 * v);
      const c = [Math.cos(a), 0, Math.sin(a)];
      const g = (q) => { const x = out * q ** 1.7; const y = ph * 0.8 + (top - ph * 0.8) * Math.sin(q * (1.75 - 0.2 * v)) ; return [c[0] * (0.02 + x), y, c[2] * (0.02 + x)]; };
      P.push(tube('stem', range(8).map((j) => g(j / 7)), 0.0042));
      for (const j of range(20)) {
        const q = 0.42 + (0.57 * j) / 19;
        const at = g(q);
        const dir = unit(move(g(Math.min(1, q + 0.03)), g(q - 0.03), -1));
        const len = (0.09 + 0.2 * Math.sin(Math.PI * (0.18 + 0.72 * (j / 19)))) * (h / 1.6);
        for (const side of [-1, 1]) {
          const s = [-c[2] * side, 0, c[0] * side];
          const d = unit([dir[0] * 0.75 + s[0], dir[1] * 0.6 - 0.18 - r() * 0.15, dir[2] * 0.75 + s[2]]);
          P.push({ s: 'leaf', m: 'leaf', p: at, to: move(at, d, len), w: 0.02 * (h / 1.6), up: [c[0] * 0.3, 1, c[2] * 0.3], shape: 'lance', arch: 0.09, fold: 0.3, tone: Math.floor(r() * 4) });
        }
      }
    }
    return P;
  },
};

export const PLANTS = { fiddle: 'Fiddle leaf', monstera: 'Monstera', palm: 'Palm', olive: 'Olive tree', snake: 'Snake plant' };

/** Stretches the stems and leaves so the plant spans exactly w x d x h, its stem still in the middle of the pot. */
function fill(P, w, d, h, y0) {
  for (let n = 0; n < 5; n++) {
    const b = partsBounds(P);
    const kx = (x) => x * (x < 0 ? -w / 2 / b.minX : w / 2 / b.maxX);
    const kz = (z) => z * (z < 0 ? -d / 2 / b.minZ : d / 2 / b.maxZ);
    const ky = (y) => (y > y0 ? y0 + ((y - y0) * (h - y0)) / (b.maxY - y0) : y);
    const f = ([x, y, z]) => [kx(x), ky(y), kz(z)];
    P = P.map((q) => (q.s === 'leaf' ? { ...q, p: f(q.p), to: f(q.to) } : { ...q, pts: q.pts.map(f) }));
  }
  return P;
}

export function plant(w, d, h, o) {
  const kind = GROW[o.kind] ? o.kind : 'fiddle';
  const r = rnd(kind.length * 77 + 5);
  const ph = Math.min(0.32, h * 0.24);
  const pr = Math.min(0.17, Math.min(w, d) * 0.32);
  const e = Math.min(0.006, pr * 0.05);
  const y = ph * 0.86; // the soil
  const P = [{ s: 'lathe', m: 'pot', p: [0, 0, 0], smooth: false, pts: [[0, 0], [pr * 0.72 - e, 0], [pr * 0.72, e], [pr * 0.8, ph * 0.3], [pr * 0.9, ph * 0.65], [pr - e * 0.3, ph - e], [pr - e, ph], [pr * 0.94, ph], [pr * 0.93, ph - e], [pr * 0.89, y - 0.01], [0, y - 0.01]] },
    { s: 'lathe', m: 'soil', p: [0, 0, 0], pts: [[pr * 0.91, y - 0.01], [pr * 0.86, y], [pr * 0.6, y + 0.004], [pr * 0.3, y + 0.009], [0, y + 0.011]] }];
  for (const i of range(26)) {
    const q = pr * 0.8 * Math.sqrt(r());
    const s = 0.006 + r() * 0.012;
    P.push({ s: 'sph', m: 'soil', p: [Math.cos(i * TURN) * q, y + 0.008 - (q / pr) * 0.007, Math.sin(i * TURN) * q], d: [s, s * 0.7, s * 0.9] });
  }
  return [...P, ...fill(GROW[kind](h, ph, r), w, d, h, ph)];
}
