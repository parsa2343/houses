/**
 * Stairs: straight, or turning once (L) or back on themselves (U). The same runs drive the model, the
 * opening they need in the floor above, and the height you stand at while climbing.
 * Local axes as in parts.js: you step on at the front (+z). `turn` is the way they turn while going up.
 */
import { box, cyl, tube } from './parts.js';

export const SLAB = 0.3; // floor to ceiling thickness between two storeys
export const isStairs = (i) => i.model === 'stairs';

/** Runs from bottom to top: { x0, x1, z0, z1, h0, h1, go }, go = the way up: 'back' | 'front' | 'left' | 'right' | null for a landing. */
export function runsOf({ width: w, depth: d, height: h, options = {} }) {
  const shape = options.shape || 'straight';
  let runs;
  if (shape === 'u') {
    const f = (w - 0.1) / 2;
    runs = [
      { x0: 0.05, x1: w / 2, z0: -d / 2 + f, z1: d / 2, h0: 0, h1: h / 2, go: 'back' },
      { x0: -w / 2, x1: w / 2, z0: -d / 2, z1: -d / 2 + f, h0: h / 2, h1: h / 2, go: null },
      { x0: -w / 2, x1: -0.05, z0: -d / 2 + f, z1: d / 2, h0: h / 2, h1: h, go: 'front' },
    ];
  } else if (shape === 'l') {
    const f = Math.min(1.05, Math.min(w, d) * 0.42);
    const mid = (h * (d - f)) / (d - f + w - f);
    runs = [
      { x0: w / 2 - f, x1: w / 2, z0: -d / 2 + f, z1: d / 2, h0: 0, h1: mid, go: 'back' },
      { x0: w / 2 - f, x1: w / 2, z0: -d / 2, z1: -d / 2 + f, h0: mid, h1: mid, go: null },
      { x0: -w / 2, x1: w / 2 - f, z0: -d / 2, z1: -d / 2 + f, h0: mid, h1: h, go: 'left' },
    ];
  } else runs = [{ x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2, h0: 0, h1: h, go: 'back' }];
  if (options.turn !== 'right') return runs;
  return runs.map((r) => ({ ...r, x0: -r.x1, x1: -r.x0, go: r.go === 'left' ? 'right' : r.go }));
}

const local = (i, x, y) => { const c = Math.cos(i.rotation || 0), s = Math.sin(i.rotation || 0), dx = x - i.x, dy = y - i.y; return [dx * c + dy * s, -dx * s + dy * c]; };
const world = (i, [x, z]) => { const c = Math.cos(i.rotation || 0), s = Math.sin(i.rotation || 0); return { x: i.x + x * c - z * s, y: i.y + x * s + z * c }; };

/** Height of the stairs under a point of the plan, or null beside them. */
export function heightAt(item, x, y) {
  const [lx, lz] = local(item, x, y);
  for (const r of runsOf(item)) {
    if (lx < r.x0 || lx > r.x1 || lz < r.z0 || lz > r.z1) continue;
    const t = r.go === 'back' ? (r.z1 - lz) / (r.z1 - r.z0) : r.go === 'front' ? (lz - r.z0) / (r.z1 - r.z0) : r.go === 'left' ? (r.x1 - lx) / (r.x1 - r.x0) : r.go === 'right' ? (lx - r.x0) / (r.x1 - r.x0) : 0;
    return r.h0 + (r.h1 - r.h0) * t;
  }
  return null;
}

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
    pts = [[-W, -D], [W, -D], [W, D], [W - f, D], [W - f, -D + f], [-W, -D + f]];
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
    if (!r.go) { P.push(box('riser', r.x0, r.x1, r.h0 - 0.2, r.h0 - 0.035, r.z0, r.z1), box('tread', r.x0, r.x1, r.h0 - 0.035, r.h0, r.z0, r.z1, { r: 0.004 })); continue; }
    const alongZ = r.go === 'back' || r.go === 'front';
    const len = alongZ ? r.z1 - r.z0 : r.x1 - r.x0;
    const up = r.h1 - r.h0;
    const n = Math.max(2, Math.round(up / 0.185));
    const sign = r.go === 'back' || r.go === 'left' ? -1 : 1;
    const from = alongZ ? (sign < 0 ? r.z1 : r.z0) : sign < 0 ? r.x1 : r.x0;
    const at = (t) => from + sign * len * t;
    const put = (m, t0, t1, y0, y1, extra) => { const [a, b] = [at(t0), at(t1)].sort((p, q) => p - q); P.push(alongZ ? box(m, r.x0, r.x1, y0, y1, a, b, extra) : box(m, a, b, y0, y1, r.z0, r.z1, extra)); };
    for (let i = 0; i < n; i++) {
      const top = r.h0 + (up * (i + 1)) / n;
      put('riser', i / n, (i + 1) / n, Math.max(0, top - up / n - 0.16), top - 0.035);
      put('tread', Math.max(0, i / n - 0.022 / len), (i + 1) / n, top - 0.035, top, { r: 0.006 });
    }
    // Which long sides get a handrail: as asked on straight stairs, the inner side where they turn
    const rail = o.rail || 'left';
    const turning = runs.length > 1;
    const inner = (r.x0 + r.x1) / 2 > 0 ? r.x0 : r.x1;
    const lines = rail === 'none' ? [] : turning ? [alongZ ? inner : r.z1] : [rail !== 'right' && r.x0, rail !== 'left' && r.x1].filter((v) => v !== false);
    for (const c of lines) rails.push({ r, n, alongZ, at, c: c + (alongZ ? Math.sign((r.x0 + r.x1) / 2 - c) : -1) * 0.045, up });
  }
  for (const { r, n, alongZ, at, c, up } of rails) {
    const p = (t, y) => (alongZ ? [c, y, at(t)] : [at(t), y, c]);
    const y = (t) => r.h0 + up * t;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; const [x, , z] = p(t, 0); P.push(cyl('post', x, z, r.h0 + (up * (i + 1)) / n, y(t) + 0.98, 0.018, { over: true })); }
    P.push(tube('rail', [p(0.02, y(0.02) + 0.99), p(0.98, y(0.98) + 0.99)], 0.024, { straight: true, over: true }));
  }
  return P;
}
