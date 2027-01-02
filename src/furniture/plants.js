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
  /** An open crown: a few limbs leave the trunk steeply and fork into twigs, each with slim leaves in pairs. */
  olive(h, ph, r) {
    const P = [];
    const k = h / 1.6;
    const grow = (from, a, e, len, rad, steps = 5, lift = 0.25) => {
      const pts = [from];
      for (const i of range(steps)) {
        const q = pts.at(-1);
        const b = a + (r() - 0.5) * 0.5;
        const f = Math.min(1.45, e + (lift * i) / steps + (r() - 0.5) * 0.22);
        pts.push(move(q, [Math.cos(b) * Math.cos(f), Math.sin(f), Math.sin(b) * Math.cos(f)], len / steps));
      }
      P.push(tube('trunk', pts, rad));
      return pts;
    };
    const leaves = (pts, n, big) => {
      const face = Math.atan2(pts.at(-1)[2] - pts[0][2], pts.at(-1)[0] - pts[0][0]);
      for (const q of range(n)) for (const side of [-1, 1]) {
        const t = 0.1 + (0.88 * q) / (n - 1);
        const len = (0.042 + r() * 0.024) * k * big * (1.1 - 0.3 * t);
        P.push(leafAt(along(pts, t), face + side * (0.55 + r() * 0.55) + (q % 2) * 0.5, 0.1 + r() * 0.95, len, len * 0.23, { shape: 'lance', arch: 0.03 + r() * 0.06, fold: 0.16, tone: Math.floor(r() * 4) }));
      }
    };
    const trunk = [[0, ph * 0.8, 0], [0.014 * k, h * 0.28, 0.006], [-0.008 * k, h * 0.42, 0.01], [0.006 * k, h * 0.56, 0], [0.0, h * 0.68, 0.008]];
    P.push(tube('trunk', trunk, 0.0115 * k));
    for (const i of range(9)) {
      const v = i / 8;
      const a = i * TURN + 0.4;
      const limb = grow(along(trunk, 0.52 + 0.47 * v), a, 0.5 + v * 0.55, (0.42 - 0.14 * v) * k, 0.0052 * k, 6);
      for (const j of range(7)) {
        const root = along(limb, 0.22 + j * 0.12);
        const twig = grow(root, a + (j % 2 ? 1 : -1) * (0.5 + r() * 0.7), 0.25 + r() * 0.75, (0.13 + r() * 0.1) * k, 0.0016 * k, 3, 0.3);
        leaves(twig, 7, 1);
      }
      leaves(limb.slice(-3), 6, 1);
    }
    return P;
  },
  /** A young fig or rubber-like tree: upright stems, glossy oval leaves set closely all the way up. */
  ficus(h, ph, r) {
    const P = [];
    const k = h / 1.5;
    const trunk = [[0, ph * 0.8, 0], [-0.012 * k, h * 0.3, 0.008], [0.01 * k, h * 0.45, 0], [0, h * 0.97, 0.006]];
    P.push(tube('trunk', trunk, 0.0095 * k));
    const dress = (pts, n, from, big) => {
      for (const i of range(n)) {
        const t = from + ((0.99 - from) * i) / (n - 1);
        const a = i * TURN + r() * 0.5;
        const at = along(pts, t);
        const e = 0.15 + 0.9 * t + (r() - 0.5) * 0.4;
        const base = move(at, [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], 0.012 * k);
        const len = (0.088 + r() * 0.03) * k * big * (1.1 - 0.35 * t);
        P.push(tube('stem', [at, base], 0.0013 * k), leafAt(base, a, e, len, len * (0.44 + r() * 0.08), { shape: 'oval', arch: 0.09 + r() * 0.08, fold: 0.24, tone: t > 0.9 ? 2 : Math.floor(r() * 3.3) }));
      }
    };
    dress(trunk, 24, 0.66, 1);
    for (const i of range(13)) {
      const v = i / 12;
      const a = i * TURN;
      const from = along(trunk, 0.6 + 0.3 * v);
      const e = 0.35 + 0.75 * v;
      const len = (0.34 - 0.13 * v) * k;
      const end = move(from, [Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)], len);
      const pts = [from, move(mixP(from, end, 0.55), [0, -1, 0], 0.02 * k), end];
      P.push(tube('trunk', pts, 0.0032 * k));
      dress(pts, 13, 0.16, 0.95);
    }
    return P;
  },
  /** A tuft of arching strap leaves, for shelves and tables. */
  tuft(h, ph, r) {
    const P = [];
    for (const i of range(34)) {
      const v = i / 33;
      const a = i * TURN + (r() - 0.5) * 0.3;
      const e = 0.35 + v * 1.1 + (r() - 0.5) * 0.15;
      const len = (h - ph) * (0.72 + 0.3 * r());
      P.push(leafAt([Math.cos(a) * 0.012, ph * (0.9 + 0.12 * v), Math.sin(a) * 0.012], a, e, len, 0.012 + len * 0.075, { shape: 'blade', arch: 0.16 - v * 0.1, fold: 0.34, tone: 1 + Math.floor(r() * 2) }));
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

export const PLANTS = { fiddle: 'Fiddle leaf', monstera: 'Monstera', palm: 'Palm', olive: 'Olive tree', ficus: 'Ficus', tuft: 'Tuft of long leaves', snake: 'Snake plant' };
export const POTS = { straight: 'Straight', round: 'Round', basket: 'Basket' };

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
  const wall = o.pot === 'round' ? [[0, 0], [pr * 0.55 - e, 0], [pr * 0.58, e], [pr * 0.9, ph * 0.24], [pr * 1.06, ph * 0.5], [pr * 1.03, ph * 0.74], [pr * 0.93, ph - e * 2], [pr * 0.94, ph], [pr * 0.88, ph], [pr * 0.87, ph - e * 2], [pr * 0.89, y - 0.01], [0, y - 0.01]]
    : o.pot === 'basket' ? [[0, 0], [pr * 0.84 - e, 0], [pr * 0.86, e], [pr * 1.0, ph * 0.3], [pr * 1.04, ph * 0.6], [pr * 1.0, ph - e * 2], [pr * 0.99, ph], [pr * 0.93, ph], [pr * 0.92, ph - e * 2], [pr * 0.89, y - 0.01], [0, y - 0.01]]
      : null;
  const pot = o.pot === 'basket' ? 'basket' : 'pot';
  const P = [{ s: 'lathe', m: pot, p: [0, 0, 0], smooth: Boolean(wall), pts: wall || [[0, 0], [pr * 0.72 - e, 0], [pr * 0.72, e], [pr * 0.8, ph * 0.3], [pr * 0.9, ph * 0.65], [pr - e * 0.3, ph - e], [pr - e, ph], [pr * 0.94, ph], [pr * 0.93, ph - e], [pr * 0.89, y - 0.01], [0, y - 0.01]] },
    { s: 'lathe', m: 'soil', p: [0, 0, 0], pts: [[pr * 0.91, y - 0.01], [pr * 0.86, y], [pr * 0.6, y + 0.004], [pr * 0.3, y + 0.009], [0, y + 0.011]] }];
  // Handles of a basket
  if (o.pot === 'basket') for (const q of [-1, 1]) P.push(tube('basket', range(7).map((i) => { const a = (i / 6) * Math.PI; return [Math.cos(a) * 0.05, ph - 0.004 + Math.sin(a) * 0.035, q * pr * 0.99]; }), 0.005));
  for (const i of range(26)) {
    const q = pr * 0.8 * Math.sqrt(r());
    const s = 0.006 + r() * 0.012;
    P.push({ s: 'sph', m: 'soil', p: [Math.cos(i * TURN) * q, y + 0.008 - (q / pr) * 0.007, Math.sin(i * TURN) * q], d: [s, s * 0.7, s * 0.9] });
  }
  return [...P, ...fill(GROW[kind](h, ph, r), w, d, h, ph)];
}
