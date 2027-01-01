/** Building a storey up room by room: a new room beside one that is there, and taking a room out again. */
import { detectRooms, pointInPolygon } from './rooms.js';
import { corners } from './fit.js';

const OUTER = 0.2;
const INNER = 0.12;
const r3 = (v) => Math.round(v * 1000) / 1000;
const QUIET = /closet|garde|walk-in|hall|stair|escal|corrid|couloir|storage|rangement|garage|laundry|pantry|cellar|cave/i;

/** The walls that stand on a line: [{ w, from, to }]. k: 'x' for upright walls. */
const onLine = (walls, k, pos, tol) => walls.filter((w) => Math.abs(w[`${k}1`] - w[`${k}2`]) < 0.02 && Math.abs(w[`${k}1`] - pos) < tol).map((w) => { const o = k === 'x' ? 'y' : 'x'; return { w, from: Math.min(w[`${o}1`], w[`${o}2`]), to: Math.max(w[`${o}1`], w[`${o}2`]) }; });

/** What is left of a stretch after others are taken off it. */
function rest([from, to], covered) {
  let parts = [[from, to]];
  for (const q of covered) parts = parts.flatMap(([a, b]) => (q.to <= a || q.from >= b ? [[a, b]] : [[a, q.from], [q.to, b]].filter(([c, d]) => d - c > 0.02)));
  return parts.filter(([a, b]) => b - a > 0.02);
}

/**
 * Adds a room of a clear width and depth. Its place: beside the room `next` on `side` (left, right, top, bottom), its
 * edge level with the `line` start, middle or end of that room; or in an empty storey, its top left corner `at` a point.
 * join: 'door', 'open' or 'wall'. Returns { x, y } inside the new room, or { error }.
 */
export function addRoom(level, { name, width, depth, next = null, at: corner = null, side = 'right', line = 'start', join = 'door', height = 2.44, newId }) {
  const rooms = detectRooms(level.walls);
  const from = next && rooms.find((r) => r.id === next);
  const across = side === 'left' || side === 'right'; // the shared wall stands upright
  const [k, o] = across ? ['x', 'y'] : ['y', 'x'];
  const s = side === 'left' || side === 'top' ? -1 : 1;
  const size = { x: width, y: depth };
  let clear; // the room between its wall faces
  let shared = null;
  if (from) {
    const B = { x: [from.bounds.minX, from.bounds.maxX], y: [from.bounds.minY, from.bounds.maxY] };
    const face = B[k][s < 0 ? 0 : 1];
    const near = onLine(level.walls, k, face + s * 0.08, 0.1).filter((q) => q.to > B[o][0] + 0.1 && q.from < B[o][1] - 0.1);
    const own = near.sort((a, b) => b.to - b.from - (a.to - a.from))[0];
    if (!own) return { error: 'That side has no straight wall. Choose another side.' };
    shared = own.w[`${k}1`];
    const t = own.w.thickness || INNER;
    const a = shared + (s * t) / 2;
    const want = line === 'start' ? B[o][0] : line === 'end' ? B[o][1] - size[o] : (B[o][0] + B[o][1] - size[o]) / 2;
    const at = (v) => ({ [k]: s > 0 ? [a, a + size[k]] : [a - size[k], a], [o]: [v, v + size[o]] });
    const hits = (c) => rooms.some((r) => r !== from && Math.min(c.x[1], r.bounds.maxX) - Math.max(c.x[0], r.bounds.minX) > 0.02 && Math.min(c.y[1], r.bounds.maxY) - Math.max(c.y[0], r.bounds.minY) > 0.02 && crosses(c, r.poly)) || crosses(c, from.poly);
    // Something is there already: along the side until it fits, as long as the two still touch
    const shifts = Array.from({ length: 400 }, (_, i) => (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.05);
    const go = shifts.find((d) => Math.min(want + d + size[o], B[o][1]) - Math.max(want + d, B[o][0]) > Math.min(0.9, size[o] - 0.05, B[o][1] - B[o][0] - 0.05) && !hits(at(want + d)));
    if (go === undefined) return { error: `There is no room for ${r3(width)} by ${r3(depth)} m on that side. Choose another side.` };
    clear = at(want + go);
  } else {
    if (rooms.length) return { error: 'Choose the room it stands next to.' };
    const [x, y] = corner ? [corner.x, corner.y] : [-width / 2, -depth / 2];
    clear = { x: [x, x + width], y: [y, y + depth] };
  }
  const key = (v) => r3(v);
  // Each side: on a wall that is there already if one stands within a hand's width, else a wall of its own
  const line4 = [['x', 0], ['x', 1], ['y', 0], ['y', 1]].map(([u, e]) => {
    const v = u === 'x' ? 'y' : 'x';
    const out = e ? 1 : -1;
    const face = clear[u][e];
    const there = onLine(level.walls, u, face, 0.14).filter((q) => q.to > clear[v][0] + 0.02 && q.from < clear[v][1] - 0.02 && Math.abs(q.w[`${u}1`] - out * (q.w.thickness / 2) - face) < 0.035);
    return { u, v, e, pos: there[0] ? there[0].w[`${u}1`] : face + (out * OUTER) / 2, there };
  });
  const posOf = (u, e) => line4.find((q) => q.u === u && q.e === e).pos;
  const made = [];
  for (const q of line4) {
    const span = [posOf(q.v, 0), posOf(q.v, 1)];
    for (const [a, b] of rest(span, q.there.length ? onLine(level.walls, q.u, q.pos, 0.02) : [])) made.push({ id: newId('w'), [`${q.u}1`]: key(q.pos), [`${q.u}2`]: key(q.pos), [`${q.v}1`]: key(a), [`${q.v}2`]: key(b), thickness: q.there[0]?.w.thickness || OUTER, height, photoUrl: null, color: null, paint: [] });
  }
  const before = rooms.length;
  const walls = [...level.walls, ...made];
  const middle = { x: (clear.x[0] + clear.x[1]) / 2, y: (clear.y[0] + clear.y[1]) / 2 };
  const after = detectRooms(walls);
  if (after.length !== before + 1 || !after.some((r) => pointInPolygon(middle.x, middle.y, r.poly))) return { error: 'The room does not close there. Choose another side or line it up differently.' };
  level.walls = walls;
  level.roomMeta = [...level.roomMeta, { ...middle, name: name || 'Room' }];
  // Windows that now look into the new room, and the way between the two
  const sharedBit = from && { lo: Math.max(clear[o][0], from.bounds[across ? 'minY' : 'minX']), hi: Math.min(clear[o][1], from.bounds[across ? 'maxY' : 'maxX']) };
  const spot = (w, d) => w[`${o}1`] + (w[`${o}2`] - w[`${o}1`]) * d.t;
  for (const q of line4) for (const { w } of q.there) level.windows = level.windows.filter((d) => { const at = w[`${q.v}1`] + (w[`${q.v}2`] - w[`${q.v}1`]) * d.t; return d.wallId !== w.id || at < clear[q.v][0] || at > clear[q.v][1]; });
  if (from && join !== 'wall') {
    const edge = Math.min(0.08, (sharedBit.hi - sharedBit.lo) * 0.06);
    const [lo, hi] = [sharedBit.lo + edge, sharedBit.hi - edge];
    const open = join === 'open';
    const w = level.walls.filter((q) => Math.abs(q[`${k}1`] - shared) < 0.02 && Math.abs(q[`${k}2`] - shared) < 0.02).find((q) => Math.min(q[`${o}1`], q[`${o}2`]) <= lo + 0.01 && Math.max(q[`${o}1`], q[`${o}2`]) >= hi - 0.01);
    if (w && hi - lo > 0.4) {
      const wide = open ? hi - lo : Math.min(0.82, hi - lo);
      const len = Math.abs(w[`${o}2`] - w[`${o}1`]);
      const taken = level.doors.filter((d) => d.wallId === w.id).map((d) => [spot(w, d) - d.width / 2, spot(w, d) + d.width / 2]);
      const fits = (c) => taken.every(([a, b]) => c + wide / 2 < a || c - wide / 2 > b);
      let c = (lo + hi) / 2;
      if (!fits(c)) for (let d = lo + wide / 2; d <= hi - wide / 2 + 0.001; d += 0.05) if (fits(d)) { c = d; break; }
      if (fits(c)) level.doors = [...level.doors, { id: newId('d'), wallId: w.id, t: Math.abs(c - w[`${o}1`]) / len, width: r3(wide), height: open ? height : 2.03, style: open ? 'open' : 'single', swingDir: 1, hingeSide: 'start' }];
    }
  } else if (!from) {
    const w = made.find((q) => q.y1 === q.y2 && q.y1 > 0);
    level.doors = [...level.doors, { id: newId('d'), wallId: w.id, t: 0.5, width: Math.min(0.92, width - 0.2), height: 2.1, style: 'single', swingDir: -1, hingeSide: 'start' }];
  }
  // Daylight: a window in the longest new outer wall
  const glass = made.filter((w) => !level.doors.some((d) => d.wallId === w.id)).map((w) => ({ w, l: Math.hypot(w.x2 - w.x1, w.y2 - w.y1) })).sort((a, b) => b.l - a.l)[0];
  if (glass?.l > 1 && !QUIET.test(name || '')) level.windows = [...level.windows, { id: newId('win'), wallId: glass.w.id, t: 0.5, width: r3(Math.min(1.5, glass.l * 0.5)), height: 1.25, sillHeight: 0.9 }];
  if (!from) level.spawn = { ...middle, angle: width >= depth ? 0 : Math.PI / 2 };
  return middle;
}

/** Whether a box reaches into an outline by more than a hair. */
function crosses({ x, y }, poly) {
  const [nx, ny] = [Math.max(2, Math.ceil((x[1] - x[0]) / 0.2)), Math.max(2, Math.ceil((y[1] - y[0]) / 0.2))];
  const e = 0.03;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) if (pointInPolygon(x[0] + e + ((x[1] - x[0] - 2 * e) * i) / nx, y[0] + e + ((y[1] - y[0] - 2 * e) * j) / ny, poly)) return true;
  return false;
}

/** Takes a room out: the walls only it has, its name and its furniture. Walls shared with other rooms stay. */
export function removeRoom(level, id, newId) {
  const rooms = detectRooms(level.walls);
  const room = rooms.find((r) => r.id === id);
  if (!room) return false;
  level.furniture = level.furniture.filter((f) => !pointInPolygon(f.x, f.y, room.outer) || corners(f).every((p) => !pointInPolygon(p.x, p.y, room.poly)));
  level.roomMeta = level.roomMeta.filter((m) => !pointInPolygon(m.x, m.y, room.poly));
  const walls = [];
  for (const w of level.walls) {
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
    const runs = (r) => r.edges.filter((e) => e.wallId === w.id).map((e) => ({ from: Math.min(e.u0, e.u1), to: Math.max(e.u0, e.u1) }));
    const mine = runs(room);
    const gone = mine.flatMap((q) => rest([q.from, q.to], rooms.filter((r) => r !== room).flatMap(runs)).map(([from, to]) => ({ from, to })));
    if (!gone.length) { walls.push(w); continue; }
    const keep = rest([0, len], gone);
    keep.forEach(([a, b], i) => {
      const at = (u) => [r3(w.x1 + ((w.x2 - w.x1) * u) / len), r3(w.y1 + ((w.y2 - w.y1) * u) / len)];
      const [[x1, y1], [x2, y2]] = [at(a), at(b)];
      const part = { ...w, id: i ? newId('w') : w.id, x1, y1, x2, y2 };
      walls.push(part);
      for (const kind of ['doors', 'windows']) level[kind] = level[kind].map((d) => { const u = d.t * len; return d.wallId === w.id && !d.cut && u > a && u < b ? { ...d, wallId: part.id, t: (u - a) / (b - a), cut: true } : d; });
    });
    for (const kind of ['doors', 'windows']) level[kind] = level[kind].filter((d) => d.wallId !== w.id || d.cut).map(({ cut, ...d }) => d);
  }
  level.walls = walls;
  return true;
}
