/**
 * Finds rooms in a wall plan.
 * Walls are centrelines with thickness. They are split where they meet, dangling ends are pruned, and
 * each enclosed face becomes a room with its clear inner outline (wall faces, not centrelines).
 */

const SNAP = 0.14;
const MIN_AREA = 0.7;

const cross = (ax, ay, bx, by) => ax * by - ay * bx;

export function polygonArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i].x * q.y - q.x * p[i].y;
  }
  return a / 2;
}

export function pointInPolygon(x, y, p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i].y > y !== p[j].y > y && x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) inside = !inside;
  }
  return inside;
}

/** Wall cut positions (metres along each wall) and the planar graph they form. */
export function buildWallGraph(walls) {
  const segs = walls
    .map((w) => ({ w, len: Math.hypot(w.x2 - w.x1, w.y2 - w.y1) }))
    .filter((s) => s.len > 0.08)
    .map((s) => ({ ...s, ux: (s.w.x2 - s.w.x1) / s.len, uy: (s.w.y2 - s.w.y1) / s.len, cuts: [0, s.len] }));

  const nodes = [];
  const nodeAt = (x, y) => {
    let best = -1;
    let bd = SNAP;
    nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0) return best;
    nodes.push({ x, y });
    return nodes.length - 1;
  };
  // Endpoints first, so shared corners win over near-miss crossings.
  for (const s of segs) { nodeAt(s.w.x1, s.w.y1); nodeAt(s.w.x2, s.w.y2); }

  for (let i = 0; i < segs.length; i++) {
    for (let j = 0; j < segs.length; j++) {
      if (i === j) continue;
      const a = segs[i];
      const b = segs[j];
      for (const [x, y] of [[b.w.x1, b.w.y1], [b.w.x2, b.w.y2]]) {
        const u = (x - a.w.x1) * a.ux + (y - a.w.y1) * a.uy;
        const off = Math.abs(cross(a.ux, a.uy, x - a.w.x1, y - a.w.y1));
        const reach = Math.max(SNAP, (a.w.thickness || 0.18) / 2 + 0.06);
        if (off < reach && u > 0.02 && u < a.len - 0.02) a.cuts.push(u);
      }
      if (j > i) {
        const den = cross(a.ux, a.uy, b.ux, b.uy);
        if (Math.abs(den) < 0.05) continue;
        const dx = b.w.x1 - a.w.x1;
        const dy = b.w.y1 - a.w.y1;
        const u = cross(dx, dy, b.ux, b.uy) / den;
        const v = cross(dx, dy, a.ux, a.uy) / den;
        if (u > 0.02 && u < a.len - 0.02 && v > 0.02 && v < b.len - 0.02) { a.cuts.push(u); b.cuts.push(v); }
      }
    }
  }

  const edges = [];
  const seen = new Set();
  for (const s of segs) {
    s.cuts.sort((p, q) => p - q);
    s.cuts = s.cuts.filter((c, i, arr) => i === 0 || c - arr[i - 1] > 0.05 || i === arr.length - 1);
    let prev = null;
    for (const u of s.cuts) {
      const n = nodeAt(s.w.x1 + s.ux * u, s.w.y1 + s.uy * u);
      if (prev && prev.n !== n) {
        const key = [prev.n, n].sort((p, q) => p - q).join('-');
        if (!seen.has(key)) {
          seen.add(key);
          edges.push({ a: prev.n, b: n, wall: s.w, u0: prev.u, u1: u });
        }
      }
      if (!prev || prev.n !== n) prev = { n, u };
    }
  }
  return { nodes, edges, cuts: new Map(segs.map((s) => [s.w.id, s.cuts])) };
}

const lineHit = (p, d, q, e) => {
  const den = cross(d.x, d.y, e.x, e.y);
  if (Math.abs(den) < 1e-3) return null;
  const t = cross(q.x - p.x, q.y - p.y, e.x, e.y) / den;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
};

function innerOutline(loop) {
  const n = loop.length;
  const sides = loop.map((e) => {
    const len = Math.hypot(e.to.x - e.from.x, e.to.y - e.from.y) || 1;
    const d = { x: (e.to.x - e.from.x) / len, y: (e.to.y - e.from.y) / len };
    const o = (e.wall.thickness || 0.18) / 2;
    // Loops run with positive area, so the interior is on the (-dy, dx) side.
    return { d, p: { x: e.from.x - d.y * o, y: e.from.y + d.x * o }, end: { x: e.to.x - d.y * o, y: e.to.y + d.x * o } };
  });
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = sides[(i + n - 1) % n];
    const b = sides[i];
    const h = lineHit(a.p, a.d, b.p, b.d);
    if (h) pts.push(h);
    else {
      pts.push(a.end);
      if (Math.hypot(a.end.x - b.p.x, a.end.y - b.p.y) > 0.003) pts.push(b.p);
    }
  }
  // Drop collinear points left by T-junctions.
  return pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length];
    const b = pts[(i + 1) % pts.length];
    return Math.abs(cross(p.x - a.x, p.y - a.y, b.x - p.x, b.y - p.y)) > 1e-4;
  });
}

function visualCentre(poly) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  let best = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, d: -1 };
  for (let i = 1; i < 20; i++) {
    for (let j = 1; j < 20; j++) {
      const x = minX + ((maxX - minX) * i) / 20;
      const y = minY + ((maxY - minY) * j) / 20;
      if (!pointInPolygon(x, y, poly)) continue;
      let d = Infinity;
      poly.forEach((p, k) => {
        const q = poly[(k + 1) % poly.length];
        const l2 = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((x - p.x) * (q.x - p.x) + (y - p.y) * (q.y - p.y)) / l2));
        d = Math.min(d, Math.hypot(x - p.x - t * (q.x - p.x), y - p.y - t * (q.y - p.y)));
      });
      if (d > best.d + 0.02) best = { x, y, d };
    }
  }
  return { x: best.x, y: best.y };
}

/**
 * @returns {Array<{id,poly,center,area,width,depth,bounds,edges,outer}>}
 * poly: clear inner outline; outer: centreline outline; width/depth: clear extent along x/y;
 * edges: [{wallId,u0,u1,nx,ny,mx,my}] with the normal pointing out of the room.
 */
export function detectRooms(walls = []) {
  const { nodes, edges } = buildWallGraph(walls);
  let live = edges.slice();
  for (;;) {
    const deg = new Map();
    for (const e of live) { deg.set(e.a, (deg.get(e.a) || 0) + 1); deg.set(e.b, (deg.get(e.b) || 0) + 1); }
    const next = live.filter((e) => deg.get(e.a) > 1 && deg.get(e.b) > 1);
    if (next.length === live.length) break;
    live = next;
  }

  const half = [];
  for (const e of live) {
    half.push({ e, from: e.a, to: e.b }, { e, from: e.b, to: e.a });
  }
  const out = new Map();
  for (const h of half) {
    h.angle = Math.atan2(nodes[h.to].y - nodes[h.from].y, nodes[h.to].x - nodes[h.from].x);
    if (!out.has(h.from)) out.set(h.from, []);
    out.get(h.from).push(h);
  }
  for (const list of out.values()) list.sort((a, b) => a.angle - b.angle);

  const rooms = [];
  const used = new Set();
  for (const start of half) {
    if (used.has(start)) continue;
    const loop = [];
    let h = start;
    while (h && !used.has(h) && loop.length < 500) {
      used.add(h);
      loop.push(h);
      const list = out.get(h.to);
      const back = list.findIndex((x) => x.to === h.from && x.e === h.e);
      h = list[(back + list.length - 1) % list.length];
    }
    const outer = loop.map((l) => nodes[l.from]);
    if (loop.length < 3 || polygonArea(outer) < MIN_AREA) continue;

    const sides = loop.map((l) => ({ from: nodes[l.from], to: nodes[l.to], wall: l.e.wall }));
    const poly = innerOutline(sides);
    const area = Math.abs(polygonArea(poly));
    if (poly.length < 3 || area < MIN_AREA * 0.6) continue;
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    const center = visualCentre(poly);
    rooms.push({
      id: loop.map((l) => l.e.wall.id).filter((v, i, a) => a.indexOf(v) === i).sort().join('|') + `@${center.x.toFixed(1)},${center.y.toFixed(1)}`,
      poly,
      outer: outer.map((p) => ({ x: p.x, y: p.y })),
      center,
      area,
      width: bounds.maxX - bounds.minX,
      depth: bounds.maxY - bounds.minY,
      bounds,
      edges: loop.map((l) => {
        const a = nodes[l.from];
        const b = nodes[l.to];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        return {
          wallId: l.e.wall.id, u0: l.e.u0, u1: l.e.u1,
          nx: (b.y - a.y) / len, ny: -(b.x - a.x) / len,
          mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2,
        };
      }),
    });
  }
  rooms.sort((a, b) => b.area - a.area);
  return rooms;
}

export const roomAt = (rooms, x, y) => rooms.find((r) => pointInPolygon(x, y, r.poly)) || null;

let memoKey = null;
let memo = [];
/** Rooms of the current plan, recomputed only when a wall changes. */
export function roomsOf(state) {
  const key = state.walls.map((w) => [w.x1, w.y1, w.x2, w.y2, w.thickness].join()).join('|');
  if (key !== memoKey) { memoKey = key; memo = detectRooms(state.walls); }
  return memo;
}

/** Display names: the saved name, or "Room 1..n". */
export function roomNames(rooms, state) {
  return new Map(rooms.map((r, i) => [r.id, (state.roomMeta || []).find((m) => m.name && pointInPolygon(m.x, m.y, r.poly))?.name || `Room ${i + 1}`]));
}

/** True when a point lies in some room, walls counted up to their centreline. */
export const isIndoors = (rooms, x, y) => rooms.some((r) => pointInPolygon(x, y, r.outer));

/** The rooms on either side of an opening; null stands for outside. (x, y) is its centre, (nx, ny) the wall's normal. */
export function sidesOf(rooms, x, y, nx, ny, reach = 0.3) {
  return [1, -1].map((s) => rooms.find((r) => pointInPolygon(x + nx * reach * s, y + ny * reach * s, r.outer)) || null);
}

/** Next standing point that stays in the home: the full step, else a slide along one axis, else none. */
export function keepIndoors(rooms, from, to) {
  if (!rooms.length || isIndoors(rooms, to.x, to.z) || !isIndoors(rooms, from.x, from.z)) return to;
  for (const q of [{ x: to.x, z: from.z }, { x: from.x, z: to.z }]) if (isIndoors(rooms, q.x, q.z)) return q;
  return { x: from.x, z: from.z };
}
