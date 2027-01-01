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
  // Two corners that each sit exactly on a wall are meant to be two, however close: a wall steps aside there
  const exact = (x, y, own) => segs.some((s) => { if (s === own) return false; const u = (x - s.w.x1) * s.ux + (y - s.w.y1) * s.uy; return u > -0.006 && u < s.len + 0.006 && Math.abs(cross(s.ux, s.uy, x - s.w.x1, y - s.w.y1)) < 0.006; });
  const nodeAt = (x, y, firm = false) => {
    let best = -1;
    let bd = SNAP;
    nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bd && !(firm && n.firm && d > 0.03)) { bd = d; best = i; }
    });
    if (best >= 0) return best;
    nodes.push({ x, y, firm });
    return nodes.length - 1;
  };
  // Endpoints first, so shared corners win over near-miss crossings.
  for (const s of segs) { nodeAt(s.w.x1, s.w.y1, exact(s.w.x1, s.w.y1, s)); nodeAt(s.w.x2, s.w.y2, exact(s.w.x2, s.w.y2, s)); }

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

/** Every enclosed face of a wall graph, as loops of half edges with the inside on one side. */
function facesOf({ nodes, edges }) {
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

  const faces = [];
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
    if (loop.length >= 3 && polygonArea(outer) >= MIN_AREA * 0.8) faces.push({ loop, outer });
  }
  return faces;
}

const MAX_GAP = 3.8;
const DOORWAY = 1.6;

/**
 * Straight lines that close a plan where its walls stop short: at a window, a doorway or an open passage.
 * They bound rooms (so every space gets a floor and a name) but nothing is built on them.
 * Inside a closed room only a doorway-sized gap that parts it into two real rooms counts, so a half wall leaves it whole.
 * @returns {Array<{id,x1,y1,x2,y2,thickness,gap:true,from,to}>} from: the wall that stops; to: the wall it reaches
 */
export function closeGaps(walls) {
  const extra = [];
  const no = new Set(); // doorways that part nothing
  // Which walls touch no other wall: often a line of furniture that a traced picture took for a wall
  const base = buildWallGraph(walls);
  const at = new Map();
  for (const e of base.edges) for (const n of [e.a, e.b]) { if (!at.has(n)) at.set(n, new Set()); at.get(n).add(e.wall.id); }
  const joined = new Set();
  for (const ids of at.values()) if (ids.size > 1) for (const id of ids) joined.add(id);

  for (const pass of ['joined', 'any', 'straight']) {
    for (let guard = 0; guard < 80; guard++) {
      const graph = buildWallGraph([...walls, ...extra]);
      const { nodes, edges } = graph;
      const covered = facesOf(graph).map((f) => f.outer);
      const keyOf = (p, q) => [p.x, p.y, q.x, q.y].map((v) => v.toFixed(2)).join();
      const deg = new Map();
      for (const e of edges) for (const n of [e.a, e.b]) deg.set(n, (deg.get(n) || 0) + 1);
      const ends = [];
      for (const e of edges) for (const [n, m] of [[e.a, e.b], [e.b, e.a]]) {
        if (deg.get(n) !== 1 || e.wall.gap || (pass === 'joined' && !joined.has(e.wall.id))) continue;
        const l = Math.hypot(nodes[n].x - nodes[m].x, nodes[n].y - nodes[m].y) || 1;
        ends.push({ n, e, p: nodes[n], d: { x: (nodes[n].x - nodes[m].x) / l, y: (nodes[n].y - nodes[m].y) / l } });
      }
      let best = null;
      const offer = (p, q, wall, to, max = MAX_GAP) => {
        const len = Math.hypot(q.x - p.x, q.y - p.y);
        if (len < SNAP || len > max || (best && len >= best.len)) return;
        const inside = covered.some((c) => pointInPolygon((p.x + q.x) / 2, (p.y + q.y) / 2, c));
        if (inside && (pass === 'straight' || len > DOORWAY || no.has(keyOf(p, q)))) return;
        best = { len, p, q, wall, to, inside };
      };
      for (const { n, e, p, d } of ends) {
        if (pass === 'straight') {
          // The open side of a U: two ends facing the same way
          for (const o of ends) {
            if (o.n === n || o.d.x * d.x + o.d.y * d.y < 0.95) continue;
            const l = Math.hypot(o.p.x - p.x, o.p.y - p.y) || 1;
            if (Math.abs((o.p.x - p.x) * d.x + (o.p.y - p.y) * d.y) / l < 0.3) offer(p, o.p, e.wall, o.e.wall, 6);
          }
          continue;
        }
        // Straight on from the end of the wall, to the first wall or wall end in the way
        let hit = null;
        for (const o of edges) {
          if (o === e) continue;
          const A = nodes[o.a];
          const B = nodes[o.b];
          for (const N of [A, B]) {
            const s = (N.x - p.x) * d.x + (N.y - p.y) * d.y;
            if (s > 0.05 && Math.abs(cross(d.x, d.y, N.x - p.x, N.y - p.y)) < 0.25 && (!hit || s < hit.s - 0.12)) hit = { s, q: N, to: o.wall, end: true };
          }
          const den = cross(d.x, d.y, B.x - A.x, B.y - A.y);
          if (Math.abs(den) < 1e-4) continue;
          const s = cross(A.x - p.x, A.y - p.y, B.x - A.x, B.y - A.y) / den;
          const t = cross(A.x - p.x, A.y - p.y, d.x, d.y) / den;
          if (s > 0.05 && t >= 0 && t <= 1 && (!hit || s < hit.s - (hit.end ? -0.12 : 0.02))) hit = { s, q: { x: p.x + d.x * s, y: p.y + d.y * s }, to: o.wall };
        }
        if (hit) offer(p, hit.q, e.wall, hit.to);
      }
      if (!best) break;
      const line = { id: `gap${extra.length}`, gap: true, x1: best.p.x, y1: best.p.y, x2: best.q.x, y2: best.q.y, thickness: best.wall.thickness || 0.18, from: best.wall.id, to: best.to.id };
      if (best.inside) {
        const parts = facesOf(buildWallGraph([...walls, ...extra, line])).map((f) => polygonArea(f.outer));
        const before = covered.map(polygonArea);
        const fresh = parts.filter((a) => !before.some((b) => Math.abs(a - b) < 0.02));
        if (fresh.length < 2 || Math.min(...fresh) < 1.5) { no.add(keyOf(best.p, best.q)); continue; }
      }
      extra.push(line);
    }
  }
  return extra;
}

/** An outline without its bay windows, and those: [{ pts, a, b }], a and b being where each one meets its wall. */
export function withoutBays(outer) {
  const n = outer.length;
  const slant = (p, q) => Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > 0.08;
  const turn = Math.sign(outer.reduce((s, p, i) => { const q = outer[(i + 1) % n]; return s + p.x * q.y - q.x * p.y; }, 0));
  const gone = new Set();
  const bays = [];
  for (let i = 0; i < n; i++) {
    if (!slant(outer[i], outer[(i + 1) % n]) || slant(outer[(i + n - 1) % n], outer[i])) continue;
    for (let k = 3; k <= 7 && k < n - 2; k++) {
      const [a, b] = [outer[i], outer[(i + k) % n]];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const pts = Array.from({ length: k + 1 }, (_, m) => outer[(i + m) % n]);
      if (slant(a, b) || d < 0.8 || !slant(pts[k - 1], b)) continue;
      const out = pts.slice(1, -1).map((p) => -turn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / d);
      if (Math.min(...out) < 0.05 || Math.max(...out) > d) continue;
      for (let m = 1; m < k; m++) gone.add((i + m) % n);
      bays.push({ pts, a, b });
      break;
    }
  }
  return { outer: outer.filter((_, i) => !gone.has(i)), bays };
}

/** An outline without bay windows and alcoves. */
export function clearOutline(poly) {
  let pts = withoutBays(poly).outer;
  const turn = Math.sign(polygonArea(pts));
  for (let i = 0; i < pts.length && pts.length > 6; i++) {
    const [o, a, p, q, b, z] = Array.from({ length: 6 }, (_, m) => pts[(i + m) % pts.length]);
    for (const [u, v] of [['x', 'y'], ['y', 'x']]) {
      if ([o, b, z].some((t) => Math.abs(t[v] - a[v]) > 0.03) || Math.abs(p[v] - q[v]) > 0.03 || Math.abs(p[u] - a[u]) > 0.03 || Math.abs(q[u] - b[u]) > 0.03) continue;
      const out = -turn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
      if (out <= 0 || Math.abs(p[v] - a[v]) > 1.6 || Math.abs(b[u] - a[u]) > Math.abs(z[u] - o[u]) * 0.6) continue;
      const gone = new Set([a, p, q, b]);
      pts = pts.filter((t) => !gone.has(t));
      i = -1;
      break;
    }
  }
  return pts;
}

/** Clear size along x and y the way listings give it: bay windows and alcoves in a wall do not count. */
export function clearSize(poly) {
  const pts = clearOutline(poly);
  const span = (k) => Math.max(...pts.map((t) => t[k])) - Math.min(...pts.map((t) => t[k]));
  return { width: span('x'), depth: span('y') };
}

/**
 * @returns {Array<{id,poly,center,area,width,depth,bounds,edges,gaps,outer}>}
 * poly: clear inner outline; outer: centreline outline; width/depth: clear extent along x/y without bays and alcoves;
 * edges: [{wallId,u0,u1,nx,ny,mx,my}] with the normal pointing out of the room; gaps: open stretches of its outline.
 */
export function detectRooms(walls = []) {
  // A solid block, such as a column, bounds no room, and no room lies inside the walls around it
  const blocks = walls.filter((w) => w.solid);
  if (blocks.length) walls = walls.filter((w) => !w.solid);
  const graph = buildWallGraph([...walls, ...closeGaps(walls)]);
  const { nodes } = graph;
  const rooms = [];
  for (const { loop, outer } of facesOf(graph)) {
    const sides = loop.map((l) => ({ from: nodes[l.from], to: nodes[l.to], wall: l.e.wall }));
    const poly = innerOutline(sides);
    const area = Math.abs(polygonArea(poly));
    if (poly.length < 3 || area < MIN_AREA * 0.6 || blocks.some((b) => pointInPolygon((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, outer))) continue;
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    const center = visualCentre(poly);
    rooms.push({
      id: loop.filter((l) => !l.e.wall.gap).map((l) => l.e.wall.id).filter((v, i, a) => a.indexOf(v) === i).sort().join('|') + `@${center.x.toFixed(1)},${center.y.toFixed(1)}`,
      poly,
      outer: outer.map((p) => ({ x: p.x, y: p.y })),
      center,
      area,
      ...clearSize(poly),
      bounds,
      gaps: loop.filter((l) => l.e.wall.gap).map((l) => l.e.wall),
      edges: loop.filter((l) => !l.e.wall.gap).map((l) => {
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

/** What is known of a room beyond its walls: { guess: no photo showed it, sized: its size was measured }. */
export const knownOf = (room, { roomMeta }) => roomMeta.find((m) => pointInPolygon(m.x, m.y, room.poly)) || {};

/** Display names: the saved name, or "Room 1..n". */
export function roomNames(rooms, state) {
  return new Map(rooms.map((r, i) => [r.id, (state.roomMeta || []).find((m) => m.name && pointInPolygon(m.x, m.y, r.poly))?.name || `Room ${i + 1}`]));
}

/** The room you chose: one whose floor was clicked, else the one in view. */
export const chosenRoom = (rooms, { selected, focusRoom }) => rooms.find((r) => r.id === (selected?.type === 'floor' ? selected.id : focusRoom)) || null;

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
