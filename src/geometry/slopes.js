/**
 * Sloped ceilings of the top storey. `settings.attic` is { knee, angle, ridge: 'x' | 'y', skylights: [{ x, y }] }: the
 * ceiling starts at the knee height on two opposite walls and rises to the ridge, or to a flat middle part at
 * the height of the walls. A window taller than its low wall gets a dormer; walls that stand out beyond the low
 * wall round a window make a dormer you can walk into, such as a nook for a desk.
 */
import { pointInPolygon } from './rooms.js';

export const SKYLIGHT = { along: 0.78, up: 1.1 };

export function atticOf({ walls, windows }, i, count, settings) {
  const set = settings.attic;
  if (!set || i !== count - 1 || walls.length < 3) return null;
  const alongX = set.ridge !== 'y';
  const [u, v] = alongX ? ['x', 'y'] : ['y', 'x'];
  const span = (k) => { const l = walls.flatMap((w) => [w[`${k}1`], w[`${k}2`]]); return [Math.min(...l), Math.max(...l)]; };
  // The low walls are the longest lines on either side; what lies beyond them is an alcove
  const ends = span(v);
  const mean = (ends[0] + ends[1]) / 2;
  const lineOf = (s) => {
    const sums = new Map();
    for (const w of walls) if (Math.abs(w[`${v}1`] - w[`${v}2`]) < 0.05 && (w[`${v}1`] - mean) * s > 0) { const k = [...sums.keys()].find((q) => Math.abs(q - w[`${v}1`]) < 0.06) ?? w[`${v}1`]; sums.set(k, (sums.get(k) || 0) + Math.abs(w[`${u}1`] - w[`${u}2`])); }
    return [...sums].sort((p, q) => q[1] - p[1])[0]?.[0] ?? ends[s < 0 ? 0 : 1];
  };
  const [lo, hi] = [lineOf(-1), lineOf(1)];
  const [u0, u1] = span(u);
  const knee = Math.max(0.3, set.knee ?? 1.2);
  const pitch = Math.tan((Math.max(15, Math.min(60, set.angle ?? 35)) * Math.PI) / 180);
  const half = (hi - lo) / 2;
  const H = Math.min(Math.max(...walls.map((w) => w.height || settings.wallHeight || 2.8)), knee + half * pitch);
  if (H <= knee + 0.05) return null;
  const reach = Math.min(half, (H - knee) / pitch);
  const P = (a, b) => (alongX ? { x: a, y: b } : { x: b, y: a });
  const edge = (s) => (s < 0 ? lo : hi);
  const raw = (b) => knee + Math.min(b - lo, hi - b) * pitch;
  const dormers = windows.map((w) => {
    const wall = walls.find((q) => q.id === w.wallId);
    if (!wall || Math.abs(wall[`${v}1`] - wall[`${v}2`]) > 0.05) return null;
    const s = Math.abs(wall[`${v}1`] - lo) < 0.3 ? -1 : Math.abs(wall[`${v}1`] - hi) < 0.3 ? 1 : wall[`${v}1`] < lo ? -1 : wall[`${v}1`] > hi ? 1 : 0;
    const out = Math.max(0, (wall[`${v}1`] - edge(s || 1)) * (s || 1));
    const top = Math.min(H, (w.sillHeight ?? 0.9) + (w.height || 1.35) + 0.14);
    if (!s || top <= knee + 0.05) return null;
    if (out > 0.3) {
      const t = (wall.thickness || 0.2) / 2;
      return { s, a: Math.min(wall[`${u}1`], wall[`${u}2`]) + t, b: Math.max(wall[`${u}1`], wall[`${u}2`]) - t, top, deep: (top - knee) / pitch, out };
    }
    const c = wall[`${u}1`] + (wall[`${u}2`] - wall[`${u}1`]) * w.t;
    return { s, a: Math.max(u0, c - w.width / 2 - 0.16), b: Math.min(u1, c + w.width / 2 + 0.16), top, deep: (top - knee) / pitch, out: 0 };
  }).filter(Boolean);
  const inDormer = (a, b) => dormers.find((d) => { const g = d.out && (b - edge(d.s)) * d.s > -0.12 ? 0.25 : 0; return a > d.a - g && a < d.b + g && (b - edge(d.s)) * -d.s < d.deep; });
  const at = (x, y, cap = H) => { const [a, b] = alongX ? [x, y] : [y, x]; const d = inDormer(a, b); return d ? d.top : Math.min(cap, raw(b)); };
  const rect = (a0, a1, b0, b1) => [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)];
  const skylights = (set.skylights || []).map((q) => {
    const [a, b] = alongX ? [q.x, q.y] : [q.y, q.x];
    const s = b < (lo + hi) / 2 ? -1 : 1;
    const deep = Math.min(SKYLIGHT.up, (reach - 0.3) * Math.hypot(1, pitch)) / Math.hypot(1, pitch);
    if (deep < 0.3) return null;
    const c = edge(s) - s * Math.max(0.15 + deep / 2, Math.min(reach - 0.12 - deep / 2, Math.abs(b - edge(s))));
    const m = Math.max(u0 + 0.7, Math.min(u1 - 0.7, a));
    const [a0, a1] = [m - SKYLIGHT.along / 2, m + SKYLIGHT.along / 2];
    return dormers.some((d) => d.s === s && a1 > d.a - 0.05 && a0 < d.b + 0.05) ? null : { s, a0, a1, b0: c - deep / 2, b1: c + deep / 2, pts: rect(a0, a1, c - deep / 2, c + deep / 2) };
  }).filter(Boolean);
  // The ceiling in flat pieces: { pts, y(x, y), holes }
  const parts = [];
  const o = 0.004;
  for (const s of [-1, 1]) {
    const e = edge(s);
    const band = (a0, a1, d0, d1) => { if (a1 - a0 > 0.01 && d1 - d0 > 0.01) parts.push({ pts: rect(a0 - o, a1 + o, e - s * d0, e - s * (d1 + o)), y: (p) => raw(p[v]), holes: skylights.filter((k) => k.s === s).map((k) => k.pts) }); };
    let a = u0 - 0.3;
    for (const d of dormers.filter((q) => q.s === s).sort((p, q) => p.a - q.a)) {
      band(a, d.a, -0.3, reach);
      parts.push({ pts: rect(d.a, d.b, e + s * (0.3 + d.out), e - s * (d.deep + o)), y: () => d.top, holes: [] });
      band(d.a, d.b, d.deep, reach);
      a = d.b;
    }
    band(a, u1 + 0.3, -0.3, reach);
  }
  if (half - reach > 0.01) parts.push({ pts: rect(u0 - 0.3, u1 + 0.3, lo + reach, hi - reach), y: () => H, holes: [] });
  const cheeks = dormers.flatMap((d) => [d.a, d.b].map((a) => { const [p, q] = [P(a, edge(d.s)), P(a, edge(d.s) - d.s * d.deep)]; return [[p.x, knee, p.y], [p.x, d.top, p.y], [q.x, d.top, q.y]]; }));
  /** Where the ceiling bends along a wall, as distances from its start. */
  const bends = (w, ridge = false) => {
    const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
    const list = [];
    const cross = (k, value) => { const d = w[`${k}2`] - w[`${k}1`]; if (Math.abs(d) > 0.05) { const t = (value - w[`${k}1`]) / d; if (t * l > 0.02 && t * l < l - 0.02) list.push(t * l); } };
    if (ridge) cross(v, (lo + hi) / 2); else { cross(v, lo + reach); cross(v, hi - reach); }
    for (const d of dormers) if ([1, 2].some((k) => (w[`${v}${k}`] - edge(d.s)) * -d.s < d.deep)) { cross(u, d.a); cross(u, d.b); }
    return list.sort((a, b) => a - b);
  };
  return { H, knee, pitch, alongX, lo, hi, u0, u1, reach, at, raw, P, edge, dormers, skylights, parts, cheeks, bends, middle: (lo + hi) / 2, holds: (pts, poly) => pts.every((p) => pointInPolygon(p.x, p.y, poly)) };
}
