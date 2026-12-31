/**
 * Leaves: thin curved blades from a base point to a tip, folded along the midrib and bowed along their length.
 * The same surface gives the mesh, the plan symbol and the exact bounds.
 */

/** Half width along the leaf, base to tip, as a share of the widest place. */
const OUTLINE = {
  oval: [0, 0.55, 0.88, 1, 0.97, 0.84, 0.58, 0.24, 0],
  fiddle: [0.1, 0.52, 0.64, 0.62, 0.74, 0.93, 1, 0.84, 0],
  lance: [0.06, 0.5, 0.84, 1, 0.94, 0.78, 0.54, 0.26, 0],
  blade: [0.55, 0.7, 0.84, 0.95, 1, 0.98, 0.84, 0.52, 0],
  paddle: [0.12, 0.72, 0.95, 1, 0.98, 0.9, 0.72, 0.42, 0],
  heart: [0.5, 0.9, 1, 0.95, 0.82, 0.63, 0.4, 0.17, 0],
  monstera: [0.55, 0.92, 1, 0.97, 0.88, 0.72, 0.5, 0.24, 0],
};
export const LEAF_SHAPES = Object.keys(OUTLINE);
/** Column of the leaf picture: side veins, fine parallel veins, bands, nearly plain. */
const LOOK = { oval: 0, fiddle: 0, heart: 0, monstera: 0, paddle: 1, blade: 2, lance: 3 };

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

const widthAt = (shape, t) => {
  const o = OUTLINE[shape] || OUTLINE.oval;
  const x = Math.max(0, Math.min(1, t)) * (o.length - 1);
  const i = Math.min(o.length - 2, Math.floor(x));
  const f = x - i;
  if (i === o.length - 2) return o[i] * Math.sqrt(Math.max(0, 1 - f * f)); // a rounded tip
  const [a, b, c, d] = [o[Math.max(0, i - 1)], o[i], o[i + 1], o[i + 2]];
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
};

/** Point of the leaf at x (-1..1 across) and t (0..1 along). */
function surface(p) {
  const run = add(p.to, p.p, -1);
  const L = Math.hypot(...run) || 1e-4;
  const T = unit(run);
  let S = cross(T, p.up || [0, 1, 0]);
  if (Math.hypot(...S) < 0.05) S = cross(T, [1, 0, 0.3]);
  S = unit(S);
  const N = cross(S, T);
  const phase = (p.p[0] * 37 + p.p[1] * 53 + p.p[2] * 71) % 6.28;
  const { arch = 0.1, fold = 0.18, shape = 'oval', w } = p;
  const back = shape === 'heart' || shape === 'monstera' ? 0.16 : 0;
  const wave = shape === 'blade' || shape === 'lance' ? 0.01 : 0.035;
  return (x, t) => {
    const half = (w / 2) * widthAt(shape, t);
    const along = t - back * x * x * (1 - t) ** 3;
    const bow = 4 * along * (1 - along) * arch * L;
    const lift = fold * Math.abs(x) * half + wave * w * x * x * Math.sin(t * 11 + phase + (x > 0 ? 1.7 : 0));
    return add(add(add(p.p, T, along * L), S, x * half), N, bow + lift);
  };
}

const steps = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);

/** Triangles as flat arrays: positions, picture coordinates and an index. */
export function leafMesh(p) {
  const at = surface(p);
  const L = Math.hypot(p.to[0] - p.p[0], p.to[1] - p.p[1], p.to[2] - p.p[2]);
  const nu = p.w > 0.07 ? 6 : 2;
  const nv = L > 0.4 ? 16 : L > 0.13 ? 10 : 4;
  const pos = [];
  const uv = [];
  const idx = [];
  const col = LOOK[p.shape] ?? 0;
  const row = (p.tone ?? 0) % 4;
  const put = (x, t) => { pos.push(...at(x, t)); uv.push((col + 0.5 + x * 0.47) / 4, (row + 0.03 + t * 0.94) / 4); return pos.length / 3 - 1; };
  const patch = (xs, ts, f) => {
    const g = ts.map((t) => xs.map((x) => put(...f(x, t))));
    for (let j = 0; j < ts.length - 1; j++) for (let i = 0; i < xs.length - 1; i++) idx.push(g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j][i], g[j + 1][i + 1], g[j + 1][i]);
  };
  const cuts = p.shape === 'monstera' ? 6 : p.shape === 'paddle' && p.torn ? 5 : 0;
  if (!cuts) { patch(steps(nu).map((v) => v * 2 - 1), steps(nv), (x, t) => [x, t]); return { pos, uv, idx }; }
  // The blade is whole beside the midrib and parts into lobes towards the edge
  const inner = p.shape === 'monstera' ? 0.34 : 0.2;
  const gap = p.shape === 'monstera' ? 0.42 : 0.1;
  patch([-inner, 0, inner], steps(cuts * 3), (x, t) => [x, t]);
  for (const side of [-1, 1]) for (let k = 0; k < cuts; k++) {
    patch(steps(4), steps(3), (e, a) => {
      const last = k === cuts - 1;
      const c = 2 * a - 1;
      const open = gap * e ** 0.6;
      const mid = (k + 0.5) / cuts;
      // Lobes sweep towards the tip; the first and last keep the leaf's own outline
      const t = mid + (c / 2 / cuts) * (1 - (last && c > 0 ? 0 : k === 0 && c < 0 ? 0 : open)) + (last ? 0 : 0.05 * e * e);
      return [side * (inner + (1 - inner) * e * (1 - (p.shape === 'monstera' ? 0.1 : 0.03) * c * c * e)), Math.min(1, t)];
    });
    if (side < 0) for (let i = idx.length - 72; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  }
  return { pos, uv, idx };
}

/** Points that bound the leaf. */
export function leafPoints(p) {
  const { pos } = leafMesh(p);
  return Array.from({ length: pos.length / 3 }, (_, i) => pos.slice(i * 3, i * 3 + 3));
}
