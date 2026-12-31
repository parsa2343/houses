/** Homes with more than one storey: where stairs can go, and what a new storey starts from. */
import { endsOf, isStairs } from '../furniture/stairs.js';
import { newItem } from '../furniture/catalog.js';
import { corners, doorSweep, overlaps, snapItem, standing } from './fit.js';
import { wallFaces } from './faces.js';
import { detectRooms, pointInPolygon, roomNames } from './rooms.js';

export { SLAB } from '../furniture/stairs.js';

const inOne = (rooms, pts) => rooms.find((r) => pts.every((p) => pointInPolygon(p.x, p.y, r.poly))) || null;

/** Checks stairs against both storeys: inside one room below and one above, with room to step on and off, clear of doors. */
function checker(lower, upper, taken) {
  const [below, above] = [detectRooms(standing(lower)), detectRooms(standing(upper))];
  const sweeps = [lower, upper].flatMap((l) => l.doors.map((d) => { const w = l.walls.find((q) => q.id === d.wallId); return w ? doorSweep(d, w) : []; })).filter((p) => p.length > 2);
  const fits = (item) => {
    const c = corners(item, -0.02);
    const { bottom, top } = endsOf(item);
    const from = inOne(below, [...c, bottom]);
    if (!from || !inOne(above, [...c, top])) return null;
    const step = [[-0.4, -0.4], [0.4, -0.4], [0.4, 0.4], [-0.4, 0.4]].map(([x, y]) => ({ x: bottom.x + x, y: bottom.y + y }));
    if (taken.some((s) => overlaps(c, s) || overlaps(step, s))) return null;
    return sweeps.some((s) => overlaps(c, s)) ? null : from;
  };
  return { below, fits };
}

const SHAPES = [['straight', 0.95, 3.9], ['u', 2.1, 2.9], ['l', 2.4, 2.6], ['straight', 0.9, 3.3], ['u', 1.9, 2.4]];

/** The floor that stairs use up on the storey at their `bottom` or `top`: their own outline and the place where you step on or off. */
export function takenBy(item, end) {
  const { [end]: p } = endsOf(item, 0.5);
  return [corners(item), [[-0.45, -0.45], [0.45, -0.45], [0.45, 0.45], [-0.45, 0.45]].map(([x, y]) => ({ x: p.x + x, y: p.y + y }))];
}

/** The next flight right above `below`, as most houses have it: up and down start side by side. Null where it does not fit. */
export function stackStairs(lower, upper, rise, below, taken = []) {
  const item = { ...newItem('stairs', { x: below.x, y: below.y, width: below.width, depth: below.depth, rotation: below.rotation, options: { ...below.options } }), height: rise };
  return checker(lower, upper, taken).fits(item) ? item : null;
}

/** Stairs that work on both storeys, near `wish` ({x, y, ...}) if that is given, clear of the `taken` outlines. Null when nothing fits.
 * `cost(item)` says what a place spoils, such as rooms it would shut off; 0 is a good place. */
export function placeStairs(lower, upper, rise, wish = null, taken = [], cost = () => 0) {
  const { below, fits } = checker(lower, upper, taken);
  if (wish) {
    const same = { ...wish, height: rise };
    if (fits(same) && cost(same) < 3) return same;
    const near = { ...same, ...snapItem(same, { walls: standing(lower), furniture: [] }, 0.4) };
    if (fits(near) && cost(near) < 3) return near;
    // As drawn, but a little to one side
    const steps = Array.from({ length: 13 }, (_, i) => (i - 6) * 0.06);
    const nudged = steps.flatMap((p) => steps.map((q) => ({ ...same, x: same.x + p, y: same.y + q, d: Math.hypot(p, q) }))).sort((a, b) => a.d - b.d).find((q) => fits(q) && cost(q) < 3);
    if (nudged) { delete nudged.d; return nudged; }
  }
  const names = roomNames(below, lower);
  const list = [];
  const [own, shapes] = [wish && [wish.options.shape, wish.width, wish.depth], [...SHAPES]];
  if (own) shapes.unshift(own);
  shapes.forEach(([shape, width, depth], k) => {
    for (const r of below) {
      const hall = /hall|entr|stair|escal|corrid|couloir|foyer|landing|palier|vestib|passage/i.test(names.get(r.id)) ? 0 : 1.6;
      for (let turn = 0; turn < 4; turn++) for (const way of shape === 'straight' ? ['left'] : ['left', 'right']) {
        for (let x = r.bounds.minX + 0.45; x < r.bounds.maxX - 0.4; x += 0.2) for (let y = r.bounds.minY + 0.45; y < r.bounds.maxY - 0.4; y += 0.2) {
          const item = newItem('stairs', { x, y, width, depth, height: rise, rotation: (turn * Math.PI) / 2, options: { ...(wish?.options.shape === shape ? wish.options : {}), shape, turn: way } });
          const c = corners(item);
          const wall = Math.min(...c.map((p) => Math.min(p.x - r.bounds.minX, r.bounds.maxX - p.x, p.y - r.bounds.minY, r.bounds.maxY - p.y)));
          const s = hall + k * 0.5 + Math.max(0, wall) * 2 + (wish ? Math.hypot(x - wish.x, y - wish.y) * 0.8 + (way === wish.options.turn ? 0 : 0.3) + (Math.abs(item.rotation - wish.rotation) < 0.1 ? 0 : 0.4) : 0);
          if (wall >= -0.02) list.push({ s, item });
        }
      }
    }
  });
  // From the likeliest place on, until none of the rest can be better
  list.sort((a, b) => a.s - b.s);
  let best = null;
  let tried = 0;
  for (const { s, item } of list) {
    if ((best && s >= best.s) || tried > 500) break;
    if (!fits(item)) continue;
    tried++;
    const total = s + cost(item);
    if (!best || total < best.s) best = { s: total, item };
  }
  if (!best) return null;
  const snug = { ...best.item, ...snapItem(best.item, { walls: standing(lower), furniture: [] }, 0.3) };
  return fits(snug) && cost(snug) <= cost(best.item) ? snug : best.item;
}

/** The outer walls alone: what the storey above or below starts from. */
export function outerShell(level, genId) {
  const rooms = detectRooms(level.walls);
  return level.walls.filter((w) => wallFaces(w, rooms).some((f) => f.room === null)).map((w) => ({ ...w, id: genId('w'), photoUrl: null, color: null, paint: [] }));
}

export const stairsOf = (level) => (level?.furniture || []).filter(isStairs);
