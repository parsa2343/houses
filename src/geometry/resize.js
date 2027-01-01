/**
 * Resizing a room by moving one of its walls. Only the stretch along the room moves: the rooms behind it grow or
 * shrink by as much, all other walls stay, openings keep their places and furniture against the wall goes along.
 */
import { corners } from './fit.js';
import { clearOutline, detectRooms, isIndoors, roomAt, roomsOf } from './rooms.js';

const NEAR = 0.12; // how far apart wall ends may lie and still meet
const LEAST = 0.6; // what is left of the room that gives way
const SIDES = { x: ['left', 'right'], y: ['top', 'bottom'] };

const ends = (w) => [1, 2].map((n) => ({ w, n, x: w[`x${n}`], y: w[`y${n}`] }));
const lengthOf = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);

/** One side of a room along `k` ('x' or 'y'), `s` = -1 or 1: the walls on it and how far they can move in and out. */
function sideOf(state, rooms, room, k, s) {
  const o = k === 'x' ? 'y' : 'x';
  const pts = clearOutline(room.outer);
  const at = s * Math.max(...pts.map((p) => p[k] * s));
  const on = pts.filter((p) => Math.abs(p[k] - at) < 0.04).map((p) => p[o]);
  const [lo, hi] = [Math.min(...on), Math.max(...on)];
  const along = (w) => Math.abs(w[`${k}1`] - w[`${k}2`]) < 0.03;
  const reach = (w) => [Math.min(w[`${o}1`], w[`${o}2`]), Math.max(w[`${o}1`], w[`${o}2`])];
  const line = state.walls.filter((w) => along(w) && Math.abs(w[`${k}1`] - at) < 0.08 && Math.min(reach(w)[1], hi) - Math.max(reach(w)[0], lo) > NEAR);
  if (hi - lo < 0.3 || !line.length) return null;
  // Alcoves and bays in this side go along with it
  const bay = (p) => (p[k] - at) * s > 0.04 && p[o] > lo + 0.03 && p[o] < hi - 0.03 && room.outer.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.06);
  const bayWall = (w) => !line.includes(w) && ends(w).every((p) => bay(p) || (Math.abs(p[k] - at) < NEAR && p[o] > lo - 0.03 && p[o] < hi + 0.03)) && ends(w).some(bay);

  const opening = (w) => Math.max(0.3, ...[...state.doors, ...state.windows].filter((d) => d.wallId === w.id).map((d) => d.width + 0.1));
  const stairs = [state.furniture, state.levels?.[state.level - 1]?.furniture || []].flatMap((l) => l.filter((f) => f.model === 'stairs')).map((f) => corners(f));
  /** How far this side can go in direction `dir` before something stands in the way, and whether that is a flight of stairs. */
  const reachOf = (dir) => {
    let best = Infinity, why = null;
    const stop = (d, what) => { if (d < best) { best = Math.max(0, d); why = what; } };
    for (const w of state.walls) {
      if (line.includes(w) || bayWall(w)) continue;
      const [a, b] = reach(w);
      if (Math.min(b, hi) - Math.max(a, lo) < 0.02 && !(a > lo + NEAR && b < hi - NEAR)) continue;
      const away = ends(w).map((p) => (p[k] - at) * dir);
      if (Math.max(...away) < 0.05) continue;
      if (along(w)) stop(Math.min(...away) - LEAST, 'wall');
      else if (Math.min(...away) < NEAR) stop(Math.max(...away) - Math.max(LEAST, opening(w)), 'wall'); // gets shorter
      else stop(Math.min(...away) - LEAST, 'wall');
    }
    for (const c of stairs) {
      const [a, b] = [Math.min(...c.map((p) => p[o])), Math.max(...c.map((p) => p[o]))];
      if (Math.min(b, hi) - Math.max(a, lo) < 0.1) continue;
      const away = c.map((p) => (p[k] - at) * dir);
      if (Math.max(...away) > 0.12) stop(Math.min(...away) - 0.06, 'stairs');
    }
    return { most: Math.min(best, 8), why };
  };
  const out = reachOf(s);
  const back = reachOf(-s);
  const beyond = [0.25, 0.5, 0.75].filter((t) => { const p = { [k]: at + s * 0.4, [o]: lo + (hi - lo) * t }; return isIndoors(rooms, p.x, p.y); }).length > 1;
  return { k, o, s, at, lo, hi, line, bay, bayWall, out, back: { ...back, most: Math.max(0, Math.min(back.most, (k === 'x' ? room.width : room.depth) - LEAST)) }, beyond, name: SIDES[k][s < 0 ? 0 : 1] };
}

/** Both sides of a room that can move, best first: one with a room behind it leaves the outside of the home as it is. */
const sidesFor = (state, rooms, room, k, by, which) => [1, -1].map((s) => sideOf(state, rooms, room, k, s)).filter((q) => q && (!which || q.name === which))
  .map((q) => ({ ...q, can: by > 0 ? q.out : q.back }))
  .sort((a, b) => (b.can.most >= Math.abs(by)) - (a.can.most >= Math.abs(by)) || b.beyond - a.beyond || b.can.most - a.can.most);

const PARTS = ['walls', 'doors', 'windows', 'furniture', 'roomMeta'];

/**
 * Gives a room a new clear width (k 'x') or depth (k 'y'), in metres. `which` names the wall to move, else the best one.
 * Changes the state and returns { by, want, side, why, at }: how much was done, which wall moved, what was in the way,
 * and a point inside the resized room. by is 0 when nothing could move, and the state is then as it was.
 */
export function resizeRoom(state, room, k, size, { which = null, newId }) {
  const rooms = roomsOf(state);
  const now = k === 'x' ? room.width : room.depth;
  const want = size - now;
  const none = { by: 0, want, side: which, why: 'angle', at: room.center };
  if (Math.abs(want) < 0.0005) return { ...none, why: null };
  const sides = sidesFor(state, rooms, room, k, want, which);
  if (sides.length) Object.assign(none, { side: sides[0].name, why: sides[0].can.why || 'wall' });
  // Tried on a copy first: every room must still be there, and this one must have come out as asked
  for (const part of [1, 0.5]) for (const { name } of sides) {
    const copy = { ...state, spawn: state.spawn && { ...state.spawn } };
    for (const q of PARTS) copy[q] = (state[q] || []).map((e) => ({ ...e }));
    const side = sideOf(copy, rooms, room, k, name === SIDES[k][0] ? -1 : 1);
    const can = want > 0 ? side.out : side.back;
    const by = Math.sign(want) * Math.min(Math.abs(want), can.most) * part;
    if (Math.abs(by) < 0.005) continue;
    const at = moveSide(copy, side, by, newId);
    const after = detectRooms(copy.walls);
    const made = roomAt(after, at.x, at.y);
    if (!made || after.length !== rooms.length || Math.abs((k === 'x' ? made.width : made.depth) - now - by) > 0.006) continue;
    for (const q of [...PARTS, 'spawn']) if (state[q]) state[q] = copy[q];
    return { by, want, side: name, why: Math.abs(by - want) > 0.0005 ? can.why || 'wall' : null, at };
  }
  return none;
}

/** Moves one side by `by` (more is a larger room) and returns a point that is then inside the room, next to it. */
function moveSide(state, { k, o, s, at, lo, hi, line, bay, bayWall }, by, newId) {
  const shift = by * s;
  // Where every opening is, to put it back in the same place on a wall that gets another length
  const openings = [...state.doors, ...state.windows];
  const placeOf = new Map(openings.map((d) => { const w = state.walls.find((q) => q.id === d.wallId); return [d, w && { x: w.x1 + (w.x2 - w.x1) * d.t, y: w.y1 + (w.y2 - w.y1) * d.t }]; }));
  const moved = new Set(line);
  const bays = new Set(state.walls.filter(bayWall));

  // 1. Cut the walls of this side loose from what runs on past the room
  for (const w of line) {
    const up = w[`${o}2`] > w[`${o}1`];
    const [a, b] = up ? [1, 2] : [2, 1]; // end nearest lo, end nearest hi
    for (const [n, edge, dir] of [[a, lo, -1], [b, hi, 1]]) {
      if ((w[`${o}${n}`] - edge) * dir <= NEAR) continue;
      const rest = { ...w, id: newId('w'), paint: (w.paint || []).map((p) => ({ ...p })) };
      rest[`${o}${n === 1 ? 2 : 1}`] = edge;
      w[`${o}${n}`] = edge;
      state.walls.push(rest);
      for (const d of openings) if (d.wallId === w.id && (placeOf.get(d)[o] - edge) * dir > 0) d.wallId = rest.id;
    }
  }

  // 2. Everything that ends at this side between its corners goes along; alcoves go whole
  const others = state.walls.filter((w) => !moved.has(w));
  const corner = (v) => (Math.abs(v - lo) <= NEAR ? lo : Math.abs(v - hi) <= NEAR ? hi : null);
  const square = (w) => Math.abs(w[`${o}1`] - w[`${o}2`]) < 0.03;
  const turns = [];
  for (const w of others) for (const p of ends(w)) {
    const touching = Math.abs(p[k] - at) < NEAR && p[o] > lo - NEAR && p[o] < hi + NEAR;
    if (bays.has(w) || bay(p)) { if (bays.has(w) || touching || bay(p)) turns.push(p); } else if (touching && (corner(p[o]) === null || (!square(w) && Math.abs(w[`${k}1`] - w[`${k}2`]) > 0.03))) turns.push(p);
  }
  for (const p of turns) p.w[`${k}${p.n}`] += shift;

  // 3. At the two corners: a wall reaches from the old place to the new one, or a loose end is taken back
  const [from, to] = [Math.min(at, at + shift), Math.max(at, at + shift)];
  for (const v of [lo, hi]) {
    const flat = others.filter((w) => square(w) && Math.abs(w[`${o}1`] - v) <= NEAR);
    const span = (w) => [Math.min(w[`${k}1`], w[`${k}2`]), Math.max(w[`${k}1`], w[`${k}2`])];
    const ending = flat.flatMap(ends).filter((p) => Math.abs(p[k] - at) < NEAR);
    const mine = ending.find((p) => (p.w[`${k}${3 - p.n}`] - at) * s < 0); // the wall of the room itself
    const theirs = ending.find((p) => (p.w[`${k}${3 - p.n}`] - at) * s > 0);
    const through = flat.some((w) => span(w)[0] < at - NEAR && span(w)[1] > at + NEAR);
    const stays = others.some((w) => Math.abs(w[`${k}1`] - w[`${k}2`]) < 0.03 && Math.abs(w[`${k}1`] - at) < NEAR && ends(w).some((p) => Math.abs(p[o] - v) <= NEAR));
    if (through) continue;
    const giving = by > 0 ? mine : theirs; // reaches for the new place
    const covering = by > 0 ? theirs : mine; // lies along the strip already
    if (covering) { if (!stays && !giving) covering.w[`${k}${covering.n}`] += shift; } else if (giving) giving.w[`${k}${giving.n}`] += shift;
    else if (stays) state.walls.push({ ...line[0], id: newId('w'), paint: [], photoUrl: null, [`${k}1`]: from, [`${k}2`]: to, [`${o}1`]: v, [`${o}2`]: v });
  }
  for (const w of moved) { w[`${k}1`] += shift; w[`${k}2`] += shift; }

  // 4. Openings keep their place, or the nearest one that is left
  for (const d of openings) {
    const w = state.walls.find((q) => q.id === d.wallId);
    const p = placeOf.get(d);
    if (!w || !p) continue;
    const l = lengthOf(w) || 1;
    const along = moved.has(w) || bays.has(w) ? { ...p, [k]: p[k] + shift } : p;
    const u = ((along.x - w.x1) * (w.x2 - w.x1) + (along.y - w.y1) * (w.y2 - w.y1)) / l;
    const half = Math.min(l / 2, d.width / 2 + 0.05);
    d.t = Math.max(half, Math.min(l - half, u)) / l;
  }

  // 5. Names, the starting point and furniture
  const swept = (p) => p[o] > lo && p[o] < hi && (p[k] - at) * Math.sign(shift) > -0.01 && (p[k] - at - shift) * Math.sign(shift) < 0.2;
  for (const p of [...(state.roomMeta || []), ...(state.spawn ? [state.spawn] : [])]) if (swept(p)) p[k] = at + shift + Math.sign(shift) * 0.25;
  const half = (line[0].thickness || 0.12) / 2;
  const went = [];
  const boxes = state.furniture.map((f) => { const c = corners(f); return { f, a: Math.min(...c.map((p) => p[k])), b: Math.max(...c.map((p) => p[k])) }; });
  for (const { f, a, b } of boxes) {
    if (f.model === 'stairs' || f[o] < lo || f[o] > hi) continue;
    const ahead = (f[k] - at) * Math.sign(shift) > 0;
    const gap = (shift > 0 ? (ahead ? a - at : at - b) : (ahead ? at - b : a - at)) - half;
    const go = gap < 0.15 && gap > -0.3 ? shift : ahead && gap < Math.abs(shift) ? Math.sign(shift) * (Math.abs(shift) - gap) : 0;
    if (go) went.push({ f, go, c: [a, b], was: { x: f.x, y: f.y } });
  }
  for (const { f } of boxes) {
    const under = !went.some((q) => q.f === f) && f.elevation > 0 && went.find((q) => !q.f.elevation && f[k] > q.c[0] && f[k] < q.c[1] && Math.abs(f[o] - q.was[o]) < Math.max(q.f.width, q.f.depth) / 2);
    if (under) went.push({ f, go: under.go, c: [0, 0], was: { x: f.x, y: f.y } });
  }
  for (const q of went) q.f[k] += q.go;
  return { [k]: at + shift - s * 0.25, [o]: (lo + hi) / 2 };
}
