/**
 * Furniture is described as plain data: a list of parts in metres, origin on the floor at the
 * centre of the footprint, +x right, +y up, +z towards the front. The same list drives the 3D mesh,
 * the 2D plan symbol and the tests.
 *
 * Part shapes (m = material slot, p = centre, rot = degrees):
 *   box  {d:[w,h,d], r, puff}      r rounds edges, puff 0..1 domes the top like a cushion
 *   cyl  {d:[w,h,d], taper, r}     vertical; taper = bottom width / top width
 *   sph  {d:[w,h,d], half}         ellipsoid, or its upper half
 *   tor  {d:[w,tube,d]}            flat ring
 *   tube {pts:[[x,y,z]..], rad, closed}
 *   ext  {pts:[[x,y]..], t, plane:'xy'|'xz'|'zy', smooth}   outline with thickness t
 *   lathe{pts:[[radius,y]..], sz}  revolved profile
 *   loft {axis, secs:[[t,a,b,w,h,r]..], end, smooth}   skin over rounded-rectangle sections: t along the axis,
 *        (a,b) centre and w x h size across it. Axis y: a=x b=z; axis x: a=z b=y; axis z: a=x b=y.
 *   pillow{d:[w,h,d], pinch}       stuffed cushion, thin along its shortest side, with a seam and pointed corners
 *   box also takes bulge 0..1: every face swells like upholstery, within the same overall size
 *   leaf {p: base, to: tip, w, up, arch, fold, shape, tone}   curved blade with veins (see leaf.js); arch bows it, fold
 *        creases it along the midrib, up is the side that faces the light
 */

import { LEAF_SHAPES, leafPoints } from './leaf.js';

export const SHAPES = ['box', 'cyl', 'sph', 'tor', 'tube', 'ext', 'lathe', 'loft', 'pillow', 'leaf'];

export const MATERIALS = {
  linen: 'Linen', boucle: 'Bouclé', velvet: 'Velvet', leather: 'Leather', cotton: 'Cotton', wood: 'Wood',
  painted: 'Painted', gloss: 'High gloss', metal: 'Metal', plastic: 'Plastic', marble: 'Marble', stone: 'Stone',
  ceramic: 'Ceramic', glass: 'Glass', mirror: 'Mirror', rattan: 'Rattan', rug: 'Woven pile', foliage: 'Stalk', leaf: 'Leaf', bark: 'Bark', soil: 'Soil',
  light: 'Light', screen: 'Screen', art: 'Art',
};

export const box = (m, x0, x1, y0, y1, z0, z1, extra = {}) => ({
  s: 'box', m, p: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], d: [Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)], ...extra,
});
export const cyl = (m, x, z, y0, y1, dia, extra = {}) => ({
  s: 'cyl', m, p: [x, (y0 + y1) / 2, z], d: [dia, y1 - y0, extra.dz ?? dia], ...extra,
});
export const tube = (m, pts, rad, extra = {}) => ({ s: 'tube', m, pts, rad, ...extra });

const num = (v, lo, hi, dflt) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, +v)) : dflt);
const vec = (a, n, lo, hi, dflt) => Array.from({ length: n }, (_, i) => num(a?.[i], lo, hi, dflt));

/** Rough axis-aligned bounds, exact for unrotated parts. */
export function partsBounds(parts) {
  const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const add = (x, y, z) => {
    b.minX = Math.min(b.minX, x); b.maxX = Math.max(b.maxX, x);
    b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y);
    b.minZ = Math.min(b.minZ, z); b.maxZ = Math.max(b.maxZ, z);
  };
  for (const p of parts) for (const c of partPoints(p)) add(...c);
  return b;
}

export function partSize(p) {
  if (p.s === 'tor') return [p.d[0], p.d[1], p.d[2] ?? p.d[0]];
  if (p.s === 'lathe') {
    const r = Math.max(...p.pts.map((q) => q[0]));
    const ys = p.pts.map((q) => q[1]);
    return [r * 2, Math.max(...ys) - Math.min(...ys), r * 2 * (p.sz ?? 1)];
  }
  return p.d;
}

export function rotatePoint([x, y, z], rot) {
  if (!rot) return [x, y, z];
  const [a, b, c] = rot.map((v) => (v * Math.PI) / 180);
  // Same order as THREE.Euler 'XYZ': apply z, then y, then x.
  [x, y] = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c)];
  [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
  [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  return [x, y, z];
}

/** (along the axis, across, across) to (x, y, z). */
export const loftPoint = (axis, t, a, b) => (axis === 'x' ? [t, b, a] : axis === 'z' ? [a, b, t] : [a, t, b]);

/** Hull points of a part in item space (box corners, or the outline for tubes and extrusions). */
export function partPoints(p) {
  const o = p.p || [0, 0, 0];
  const place = (q) => { const r = rotatePoint(q, p.rot); return [r[0] + o[0], r[1] + o[1], r[2] + o[2]]; };
  if (p.s === 'leaf') return leafPoints(p);
  if (p.s === 'tube') {
    return p.pts.flatMap(([x, y, z]) => [[x - p.rad, y - p.rad, z - p.rad], [x + p.rad, y + p.rad, z + p.rad]]).map(place);
  }
  if (p.s === 'ext') {
    const h = p.t / 2;
    return p.pts.flatMap(([a, b]) => [-h, h].map((t) => (p.plane === 'xz' ? [a, t, b] : p.plane === 'zy' ? [t, b, a] : [a, b, t]))).map(place);
  }
  if (p.s === 'lathe') {
    const r = Math.max(...p.pts.map((q) => q[0]));
    return p.pts.flatMap(([, y]) => [[-r, y, -r * (p.sz ?? 1)], [r, y, r * (p.sz ?? 1)]]).map(place);
  }
  if (p.s === 'loft') {
    return p.secs.flatMap(([t, a, b, w, h]) => [-0.5, 0.5].flatMap((i) => [-0.5, 0.5].map((j) => loftPoint(p.axis, t, a + i * w, b + j * h)))).map(place);
  }
  const [w, h, d] = partSize(p).map((v) => v / 2);
  const out = [];
  for (const x of [-w, w]) for (const y of [-h, h]) for (const z of [-d, d]) out.push(place([x, y, z]));
  return out;
}

/** Convex hull of a part's footprint, for the 2D plan symbol: {poly:[[x,z]..], top, round, m} */
export function footprint(p) {
  let pts;
  const round = p.s === 'cyl' || p.s === 'sph' || p.s === 'tor' || p.s === 'lathe';
  if (round && !p.rot?.some((v) => v % 180)) {
    const [w, , d] = partSize(p);
    pts = Array.from({ length: 20 }, (_, i) => [p.p?.[0] + 0 || 0, p.p?.[2] + 0 || 0].map((c, k) => c + (k ? (d / 2) * Math.sin((i * Math.PI) / 10) : (w / 2) * Math.cos((i * Math.PI) / 10))));
  } else pts = partPoints(p).map(([x, , z]) => [x, z]);
  const top = Math.max(...partPoints(p).map((q) => q[1]));
  pts = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const q of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); }
    h.pop();
    return h;
  };
  return { poly: [...half(pts), ...half(pts.reverse())], top, m: p.m };
}

/**
 * Checks and normalises an untrusted model description (from Claude or pasted JSON, in centimetres)
 * into a custom furniture spec in metres. Throws with a readable message when it cannot be used.
 */
export function normaliseSpec(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('That is not a furniture model.');
  const list = Array.isArray(raw.parts) ? raw.parts : null;
  if (!list?.length) throw new Error('The model has no parts.');
  if (list.length > 400) throw new Error('The model has too many parts (400 at most).');
  const cm = 0.01;
  const slots = {};
  for (const [k, v] of Object.entries(raw.materials || raw.slots || {}).slice(0, 14)) {
    const kind = Object.hasOwn(MATERIALS, v?.kind) ? v.kind : 'painted';
    const color = /^#[0-9a-f]{6}$/i.test(v?.color) ? v.color.toLowerCase() : '#b8b0a4';
    slots[String(k).slice(0, 24)] = { kind, color, label: String(v?.label || k).slice(0, 28) };
  }
  if (!Object.keys(slots).length) slots.main = { kind: 'painted', color: '#b8b0a4', label: 'Main' };
  const first = Object.keys(slots)[0];
  const parts = [];
  for (const q of list) {
    if (!q || !SHAPES.includes(q.s)) continue;
    const o = { s: q.s, m: Object.hasOwn(slots, q.m) ? q.m : first, p: vec(q.p, 3, -600, 600, 0).map((v) => v * cm) };
    if (Array.isArray(q.rot)) o.rot = vec(q.rot, 3, -360, 360, 0);
    if (q.s === 'tube') {
      o.pts = (Array.isArray(q.pts) ? q.pts : []).slice(0, 60).map((a) => vec(a, 3, -600, 600, 0).map((v) => v * cm));
      if (o.pts.length < 2) continue;
      o.rad = num(q.rad, 0.1, 60, 1) * cm;
      o.closed = Boolean(q.closed);
      o.straight = Boolean(q.straight);
    } else if (q.s === 'ext') {
      o.pts = (Array.isArray(q.pts) ? q.pts : []).slice(0, 80).map((a) => vec(a, 2, -600, 600, 0).map((v) => v * cm));
      if (o.pts.length < 3) continue;
      o.t = num(q.t, 0.1, 600, 2) * cm;
      o.plane = ['xy', 'xz', 'zy'].includes(q.plane) ? q.plane : 'xy';
      o.smooth = Boolean(q.smooth);
      if (q.r !== undefined) o.r = num(q.r, 0, 20, 0.3) * cm;
      if (Array.isArray(q.hole) && q.hole.length > 2) o.hole = q.hole.slice(0, 80).map((a) => vec(a, 2, -600, 600, 0).map((v) => v * cm));
    } else if (q.s === 'lathe') {
      o.pts = (Array.isArray(q.pts) ? q.pts : []).slice(0, 60).map((a) => [num(a?.[0], 0, 400, 0) * cm, num(a?.[1], -600, 600, 0) * cm]);
      if (o.pts.length < 2 || Math.max(...o.pts.map((a) => a[0])) <= 0) continue;
      o.sz = num(q.sz, 0.05, 20, 1);
      o.smooth = q.smooth !== false;
    } else if (q.s === 'loft') {
      o.axis = ['x', 'y', 'z'].includes(q.axis) ? q.axis : 'y';
      o.secs = (Array.isArray(q.secs) ? q.secs : []).slice(0, 40).map((a) => [...vec(a, 3, -600, 600, 0), num(a?.[3], 0.05, 600, 1), num(a?.[4], 0.05, 600, 1), num(a?.[5], 0, 300, 0.3)].map((v) => v * cm)).sort((a, b) => a[0] - b[0]);
      if (o.secs.length < 2 || o.secs.at(-1)[0] - o.secs[0][0] < 1e-4) continue;
      o.end = num(q.end, 0, 60, 0) * cm;
      if (q.smooth === false) o.smooth = false;
    } else if (q.s === 'leaf') {
      o.to = vec(q.to, 3, -600, 600, 0).map((v) => v * cm);
      if (Math.hypot(...o.to.map((v, i) => v - o.p[i])) < 0.005) continue;
      delete o.rot;
      o.w = num(q.w, 0.2, 200, 6) * cm;
      o.up = vec(q.up || [0, 1, 0], 3, -1, 1, 0);
      o.arch = num(q.arch, -0.6, 0.6, 0.1);
      o.fold = num(q.fold, 0, 1, 0.18);
      o.shape = LEAF_SHAPES.includes(q.shape) ? q.shape : 'oval';
      o.tone = Math.round(num(q.tone, 0, 3, parts.length % 4));
      if (q.torn) o.torn = true;
    } else {
      o.d = vec(q.d, 3, 0.1, 1000, 1).map((v) => v * cm);
      if (q.r !== undefined) o.r = num(q.r, 0, 100, 0.4) * cm;
      if (q.puff !== undefined) o.puff = num(q.puff, 0, 1, 0);
      if (q.taper !== undefined) o.taper = num(q.taper, 0.05, 8, 1);
      if (q.half) o.half = true;
      if (q.bulge !== undefined) o.bulge = num(q.bulge, 0, 1, 0);
      if (q.pinch !== undefined) o.pinch = num(q.pinch, 0, 1, 0.5);
    }
    parts.push(o);
  }
  if (!parts.length) throw new Error('None of the parts could be read.');
  // Wall-hung pieces are often described at their mounting height: bring them down to y = 0.
  const low = partsBounds(parts).minY;
  if (low > 0.3) for (const q of parts) { q.p[1] -= low; if (q.to) q.to[1] -= low; }
  const b = partsBounds(parts);
  const natural = { width: b.maxX - b.minX, depth: b.maxZ - b.minZ, height: b.maxY - b.minY };
  const size = (k, short) => {
    const v = num(raw[k] ?? raw[short] ?? raw.size?.[k], 0.5, 1000, null);
    return v === null ? Math.max(0.01, natural[k]) : v * cm;
  };
  return {
    name: String(raw.name || 'Custom piece').slice(0, 48),
    width: size('width', 'w'),
    depth: size('depth', 'd'),
    height: size('height', 'h'),
    elevation: num(raw.elevation, 0, 500, 0) * cm,
    slots,
    parts,
  };
}
