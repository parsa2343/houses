/**
 * Stairs: straight, or turning once (L) or back on themselves (U). The same runs drive the model, the
 * opening they need in the floor above, and the height you stand at while climbing.
 * Local axes as in parts.js: you step on at the front (+z). `turn` is the way they turn while going up.
 */
import { box, cyl, tube } from './parts.js';

export const SLAB = 0.3; // floor to ceiling thickness between two storeys
const WEDGE = 0.26; // what a step in a corner counts for, along the way you walk
export const isStairs = (i) => i.model === 'stairs';

/** Runs from bottom to top: { x0, x1, z0, z1, h0, h1, go }, go = the way up: 'back' | 'front' | 'left' | 'right' | null for a landing,
 * which turns with wedge steps round a corner when it has `wind`: { cx, cz, a0, a1, m }. */
export function runsOf({ width: w, depth: d, height: h, options = {} }) {
  const shape = options.shape || 'straight';
  const wound = options.corner === 'winder';
  let runs;
  if (shape === 'u' && wound) {
    const f = (w - 0.1) / 2;
    const at = (n) => (h * n) / (2 * (d - f) + 6 * WEDGE);
    const [a, b] = [d - f, d - f + 3 * WEDGE];
    runs = [
      { x0: 0.05, x1: w / 2, z0: -d / 2 + f, z1: d / 2, h0: 0, h1: at(a), go: 'back' },
      { x0: 0, x1: w / 2, z0: -d / 2, z1: -d / 2 + f, h0: at(a), h1: at(b), go: null, wind: { cx: 0, cz: -d / 2 + f, a0: 0, a1: Math.PI / 2, m: 1 } },
      { x0: -w / 2, x1: 0, z0: -d / 2, z1: -d / 2 + f, h0: at(b), h1: at(b + 3 * WEDGE), go: null, wind: { cx: 0, cz: -d / 2 + f, a0: Math.PI / 2, a1: Math.PI, m: 1 } },
      { x0: -w / 2, x1: -0.05, z0: -d / 2 + f, z1: d / 2, h0: at(b + 3 * WEDGE), h1: h, go: 'front' },
    ];
  } else if (shape === 'u') {
    const f = (w - 0.1) / 2;
    runs = [
      { x0: 0.05, x1: w / 2, z0: -d / 2 + f, z1: d / 2, h0: 0, h1: h / 2, go: 'back' },
      { x0: -w / 2, x1: w / 2, z0: -d / 2, z1: -d / 2 + f, h0: h / 2, h1: h / 2, go: null },
      { x0: -w / 2, x1: -0.05, z0: -d / 2 + f, z1: d / 2, h0: h / 2, h1: h, go: 'front' },
    ];
  } else if (shape === 'l') {
    const f = Math.min(1.05, Math.min(w, d) * 0.42);
    const turn = wound ? 3 * WEDGE : 0;
    const mid = (h * (d - f)) / (d - f + w - f + turn);
    const on = (h * (d - f + turn)) / (d - f + w - f + turn);
    runs = [
      { x0: w / 2 - f, x1: w / 2, z0: -d / 2 + f, z1: d / 2, h0: 0, h1: mid, go: 'back' },
      { x0: w / 2 - f, x1: w / 2, z0: -d / 2, z1: -d / 2 + f, h0: mid, h1: on, go: null, ...(wound ? { wind: { cx: w / 2 - f, cz: -d / 2 + f, a0: 0, a1: Math.PI / 2, m: 1 } } : {}) },
      { x0: -w / 2, x1: w / 2 - f, z0: -d / 2, z1: -d / 2 + f, h0: on, h1: h, go: 'left' },
    ];
  } else runs = [{ x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2, h0: 0, h1: h, go: 'back' }];
  if (options.turn !== 'right') return runs;
  return runs.map((r) => ({ ...r, x0: -r.x1, x1: -r.x0, go: r.go === 'left' ? 'right' : r.go, ...(r.wind ? { wind: { ...r.wind, cx: -r.wind.cx, m: -1 } } : {}) }));
}

const local = (i, x, y) => { const c = Math.cos(i.rotation || 0), s = Math.sin(i.rotation || 0), dx = x - i.x, dy = y - i.y; return [dx * c + dy * s, -dx * s + dy * c]; };
const world = (i, [x, z]) => { const c = Math.cos(i.rotation || 0), s = Math.sin(i.rotation || 0); return { x: i.x + x * c - z * s, y: i.y + x * s + z * c }; };

/** Height of the stairs under a point of the plan, or null beside them. */
export function heightAt(item, x, y) {
  const [lx, lz] = local(item, x, y);
  for (const r of runsOf(item)) {
    if (lx < r.x0 || lx > r.x1 || lz < r.z0 || lz > r.z1) continue;
    const t = r.wind ? Math.max(0, Math.min(1, (Math.atan2(r.wind.cz - lz, (lx - r.wind.cx) * r.wind.m) - r.wind.a0) / (r.wind.a1 - r.wind.a0))) : r.go === 'back' ? (r.z1 - lz) / (r.z1 - r.z0) : r.go === 'front' ? (lz - r.z0) / (r.z1 - r.z0) : r.go === 'left' ? (r.x1 - lx) / (r.x1 - r.x0) : r.go === 'right' ? (lx - r.x0) / (r.x1 - r.x0) : 0;
    return r.h0 + (r.h1 - r.h0) * t;
  }
  return null;
}

/** Room to walk under the last flight, which is boarded underneath as a slope. */
export function beneath(item, x, y) {
  const runs = runsOf(item);
  const r = runs.at(-1);
  if (item.options?.under !== 'closed' || runs.length < 2 || r.h0 <= 0.3) return false;
  const [lx, lz] = local(item, x, y);
  return lx >= r.x0 && lx <= r.x1 && lz >= r.z0 && lz <= r.z1 && heightAt(item, x, y) - SLAB > 1.5;
}

/** The floor above goes on over the first steps, so that this point is under it. */
export function tucked(item, x, y) {
  const lz = local(item, x, y)[1];
  return tuckOf(item) > 0 && lz > item.depth / 2 - tuckOf(item);
}
const tuckOf = ({ options = {}, depth }) => (options.shape === 'l' ? Math.max(0, Math.min(depth / 3, Number(options.tuck) || 0)) : 0);

const STEP = { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] };
/** Where you stand before the first step and after the last one. */
export function endsOf(item, out = 0.45) {
  const runs = runsOf(item);
  const [a, b] = [runs[0], runs.at(-1)];
  const [dx, dz] = STEP[b.go];
  const edge = (r, k, s) => (s < 0 ? r[`${k}0`] - out : s > 0 ? r[`${k}1`] + out : (r[`${k}0`] + r[`${k}1`]) / 2);
  return { bottom: world(item, [(a.x0 + a.x1) / 2, a.z1 + out]), top: world(item, [edge(b, 'x', dx), edge(b, 'z', dz)]) };
}

/** The opening they need in the floor above, as edges { a, b, exit }; exit is where you step off. */
export function openingOf(item) {
  const { width: w, depth: d, options = {} } = item;
  const [W, D] = [w / 2, d / 2];
  const right = options.turn === 'right';
  let pts;
  let exit;
  if (options.shape === 'l') {
    const f = Math.min(1.05, Math.min(w, d) * 0.42);
    pts = [[-W, -D], [W, -D], [W, D - tuckOf(item)], [W - f, D - tuckOf(item)], [W - f, -D + f], [-W, -D + f]];
    exit = 5;
  } else if (options.shape === 'u') { pts = [[-W, -D], [W, -D], [W, D], [0, D], [-W, D]]; exit = 3; } else { pts = [[-W, -D], [W, -D], [W, D], [-W, D]]; exit = 0; }
  const flip = right && options.shape && options.shape !== 'straight';
  return pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; const m = ([x, z]) => world(item, [flip ? -x : x, z]); return { a: m(p), b: m(q), exit: i === exit }; });
}

/** Part list for the catalogue. */
export function stairs(w, d, h, o) {
  const P = [];
  const runs = runsOf({ width: w, depth: d, height: h, options: o });
  const rails = [];
  for (const r of runs) {
    if (r.wind) {
      const { cx, cz, a0, a1, m } = r.wind;
      const far = (a) => { const [u, v] = [Math.cos(a), -Math.sin(a)]; const k = (r.z1 - r.z0) / Math.max(Math.abs(u), Math.abs(v)); return [cx + u * k * m, cz + v * k]; };
      for (let i = 0; i < 3; i++) {
        const [p, q] = [a0 + ((a1 - a0) * i) / 3, a0 + ((a1 - a0) * (i + 1)) / 3];
        // Underneath, in thin slices: near enough to the smooth slope it is plastered to
        for (let j = 0; j < 4; j++) {
          const [u, v] = [p + ((q - p) * j) / 4, p + ((q - p) * (j + 1)) / 4];
          const turn = [Math.PI / 4, (3 * Math.PI) / 4].find((c) => u < c - 0.01 && v > c + 0.01);
          const foot = Math.max(0, r.h0 + ((r.h1 - r.h0) * (i + j / 4)) / 3 - 0.27);
          const head = r.h0 + ((r.h1 - r.h0) * i) / 3 - 0.03;
          if (head > foot + 0.01) P.push({ s: 'ext', m: 'under', plane: 'xz', p: [0, (foot + head) / 2, 0], t: head - foot, pts: [[cx, cz], far(u), ...(turn ? [far(turn)] : []), far(v)], r: 0 });
        }
        const mid = [Math.PI / 4, (3 * Math.PI) / 4].find((c) => p < c - 0.01 && q > c + 0.01);
        const pts = [[cx, cz], far(p), ...(mid ? [far(mid)] : []), far(q)];
        const top = r.h0 + ((r.h1 - r.h0) * (i + 1)) / 3;
        const rise = (r.h1 - r.h0) / 3;
        const low = Math.max(0, top - rise - 0.035);
        P.push({ s: 'ext', m: 'riser', plane: 'xz', p: [0, (low + top - 0.035) / 2, 0], t: top - 0.035 - low, pts, r: 0 }, { s: 'ext', m: 'tread', plane: 'xz', p: [0, top - 0.0175, 0], t: 0.035, pts, r: 0.003 });
      }
      continue;
    }
    if (!r.go) { P.push(box('riser', r.x0, r.x1, r.h0 - 0.2, r.h0 - 0.035, r.z0, r.z1), box('tread', r.x0, r.x1, r.h0 - 0.035, r.h0, r.z0, r.z1, { r: 0.004 })); continue; }
    const alongZ = r.go === 'back' || r.go === 'front';
    const len = alongZ ? r.z1 - r.z0 : r.x1 - r.x0;
    const up = r.h1 - r.h0;
    const n = Math.max(2, Math.round(up / 0.185));
    const sign = r.go === 'back' || r.go === 'left' ? -1 : 1;
    const from = alongZ ? (sign < 0 ? r.z1 : r.z0) : sign < 0 ? r.x1 : r.x0;
    const at = (t) => from + sign * len * t;
    const boarded = o.under === 'closed' && r === runs.at(-1) && r.h0 > 0.3;
    const e = boarded ? 0.026 : 0; // the steps end behind the boards
    const put = (m, t0, t1, y0, y1, extra) => { const [a, b] = [at(t0), at(t1)].sort((p, q) => p - q); P.push(alongZ ? box(m, r.x0 + e, r.x1 - e, y0, y1, a, b, extra) : box(m, a, b, y0, y1, r.z0 + e, r.z1 - e, extra)); };
    for (let i = 0; i < n; i++) {
      const top = r.h0 + (up * (i + 1)) / n;
      put('riser', i / n, (i + 1) / n, Math.max(0, top - up / n - 0.035), top - 0.035);
      put('tread', Math.max(0, i / n - 0.022 / len), (i + 1) / n, top - 0.035, top, { r: 0.006 });
    }
    if (!boarded) {
      // Plastered underneath as one slope, from where it clears the floor
      const y = (t) => r.h0 + up * t;
      const [lo, hi] = alongZ ? [r.x0, r.x1] : [r.z0, r.z1];
      const t0 = Math.max(0, (0.27 - r.h0) / up);
      const pts = [[at(t0), y(t0) - 0.27], [at(1), y(1) - 0.27], [at(1), y(1) - up / n - 0.03], [at(0), y(0) - (r.h0 > 0 ? 0.03 : 0)], ...(t0 > 0 ? [[at(0), 0]] : [])];
      P.push(alongZ ? { s: 'ext', m: 'under', plane: 'zy', p: [(lo + hi) / 2, 0, 0], t: hi - lo - 0.004, pts, r: 0 } : { s: 'ext', m: 'under', plane: 'xy', p: [0, 0, (lo + hi) / 2], t: hi - lo - 0.004, pts, r: 0 });
    }
    if (boarded) {
      // Boarded underneath: a slope along the steps, with sides up to the ceiling of the storey below
      const flat = h - SLAB;
      const y = (t) => r.h0 + up * t;
      const side = (pts, c, t) => P.push(alongZ ? { s: 'ext', m: 'under', plane: 'zy', p: [c, 0, 0], t, pts, r: 0 } : { s: 'ext', m: 'under', plane: 'xy', p: [0, 0, c], t, pts, r: 0 });
      const [lo, hi] = alongZ ? [r.x0, r.x1] : [r.z0, r.z1];
      side([[at(0), y(0) - SLAB], [at(1), y(1) - SLAB], [at(1), y(1) - 0.04], [at(0), y(0) - 0.04]], (lo + hi) / 2, hi - lo);
      put('under', 0, 0.05 / len, 0, y(0) - SLAB + 0.03); // and a wall down from its low end
      if (flat > y(0) - SLAB) for (const c of [lo + 0.012, hi - 0.012]) side([[at(0), y(0) - SLAB], [at(1), y(1) - SLAB], [at(0), flat]], c, 0.024);
    }
    // Which long sides get a handrail: as asked on straight stairs, the inner side where they turn
    const rail = o.rail || 'left';
    const turning = runs.length > 1;
    const inner = (r.x0 + r.x1) / 2 > 0 ? r.x0 : r.x1;
    const outer = inner === r.x0 ? r.x1 : r.x0;
    const lines = rail === 'none' ? [] : rail === 'wall' ? [turning ? (alongZ ? outer : r.z0) : r.x0] : turning ? [alongZ ? inner : r.z1] : [rail !== 'right' && r.x0, rail !== 'left' && r.x1].filter((v) => v !== false);
    for (const c of lines) rails.push({ r, n, alongZ, at, c: c + (alongZ ? Math.sign((r.x0 + r.x1) / 2 - c) : Math.sign((r.z0 + r.z1) / 2 - c)) * (rail === 'wall' ? 0.06 : 0.045), up, wall: rail === 'wall' });
  }
  for (const { r, n, alongZ, at, c, up, wall } of rails) {
    const p = (t, y) => (alongZ ? [c, y, at(t)] : [at(t), y, c]);
    const y = (t) => r.h0 + up * t;
    if (!wall) for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; const [x, , z] = p(t, 0); P.push(cyl('post', x, z, r.h0 + (up * (i + 1)) / n, y(t) + 0.98, 0.018, { over: true })); }
    P.push(tube('rail', [p(0.02, y(0.02) + (wall ? 0.9 : 0.99)), p(0.98, y(0.98) + (wall ? 0.9 : 0.99))], 0.024, { straight: true, over: true }));
  }
  return P;
}
