/** Furniture footprints: overlap checks, wall snapping, clearances and automatic placement. */

import { pointInPolygon } from './rooms.js';

const EPS = 0.006;

export function corners(item, grow = 0) {
  const c = Math.cos(item.rotation || 0);
  const s = Math.sin(item.rotation || 0);
  const w = item.width / 2 + grow;
  const d = item.depth / 2 + grow;
  return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, y]) => ({ x: item.x + x * c - y * s, y: item.y + x * s + y * c }));
}

/** Convex polygon overlap (separating axis), ignoring contact up to EPS. */
export function overlaps(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const l = Math.hypot(q.x - p.x, q.y - p.y);
      if (l < 1e-6) continue;
      const nx = (q.y - p.y) / l;
      const ny = -(q.x - p.x) / l;
      const span = (pts) => {
        let lo = Infinity, hi = -Infinity;
        for (const t of pts) { const v = t.x * nx + t.y * ny; lo = Math.min(lo, v); hi = Math.max(hi, v); }
        return [lo, hi];
      };
      const [a0, a1] = span(a);
      const [b0, b1] = span(b);
      if (a1 - b0 < EPS || b1 - a0 < EPS) return false;
    }
  }
  return true;
}

/** The walls that are there: a line two rooms share with no wall on it (style 'open') stops nothing. */
export const standing = ({ walls, doors }) => (doors?.some((d) => d.style === 'open') ? walls.filter((w) => !doors.some((d) => d.style === 'open' && d.wallId === w.id && d.width >= Math.hypot(w.x2 - w.x1, w.y2 - w.y1) - 0.1)) : walls);

export function wallRect(w, u0 = 0, u1 = null) {
  const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
  const ux = (w.x2 - w.x1) / len;
  const uy = (w.y2 - w.y1) / len;
  const t = (w.thickness || 0.18) / 2;
  const e = u1 ?? len;
  const at = (u, o) => ({ x: w.x1 + ux * u - uy * o, y: w.y1 + uy * u + ux * o });
  return [at(u0, -t), at(e, -t), at(e, t), at(u0, t)];
}

/** Pieces that never block anything: rugs lie under furniture. */
export const isFlat = (i) => i.category === 'rug' || i.height <= 0.03;
const vertical = (i) => [i.elevation || 0, (i.elevation || 0) + i.height];
const vOverlap = (a, b) => {
  const [a0, a1] = vertical(a);
  const [b0, b1] = vertical(b);
  return a1 - b0 > EPS && b1 - a0 > EPS;
};

/** Floor area a hinged door sweeps, as a coarse polygon fan. */
export function doorSweep(door, wall) {
  if (['closet', 'barn', 'bifold', 'passage', 'patio', 'garage', 'open'].includes(door.style)) return [];
  const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) || 1;
  const ux = (wall.x2 - wall.x1) / len;
  const uy = (wall.y2 - wall.y1) / len;
  const c = door.t * len;
  const side = door.swingDir || 1;
  const fan = (hingeU, dir, r) => {
    const pts = [{ x: wall.x1 + ux * hingeU, y: wall.y1 + uy * hingeU }];
    for (let i = 0; i <= 5; i++) {
      const a = (i / 5) * (Math.PI / 2);
      const u = Math.cos(a) * r * dir;
      const n = Math.sin(a) * r * side;
      pts.push({ x: pts[0].x + ux * u - uy * n, y: pts[0].y + uy * u + ux * n });
    }
    return pts;
  };
  const h = door.width / 2;
  if (door.style === 'double') return [fan(c - h, 1, h), fan(c + h, -1, h)];
  return [door.hingeSide === 'end' ? fan(c + h, -1, door.width) : fan(c - h, 1, door.width)];
}

/** Everything wrong with where an item stands. Returns [{kind:'wall'|'item'|'door', text, id}] */
export function findConflicts(item, state) {
  const box = corners(item);
  const out = [];
  for (const w of standing(state)) {
    if (overlaps(box, wallRect(w))) { out.push({ kind: 'wall', id: w.id, text: 'Runs into a wall' }); break; }
  }
  if (isFlat(item)) return out;
  for (const o of state.furniture) {
    if (o.id === item.id || isFlat(o) || !vOverlap(item, o)) continue;
    // Chairs tuck under tables: a seat may share floor with a table whose top clears it.
    if (tucks(item, o) || tucks(o, item)) continue;
    if (overlaps(box, corners(o))) out.push({ kind: 'item', id: o.id, text: `Overlaps ${o.name}` });
  }
  if ((item.elevation || 0) < 0.3) {
    for (const d of state.doors) {
      const w = state.walls.find((x) => x.id === d.wallId);
      if (w && doorSweep(d, w).some((f) => overlaps(box, f))) { out.push({ kind: 'door', id: d.id, text: 'Blocks a door from opening' }); break; }
    }
  }
  return out;
}
const tucks = (seat, table) => seat.category === 'seat' && table.category === 'table' && table.height > 0.6;

/** Free distance from each side of the item to the nearest wall face or neighbour. */
export function clearances(item, state, max = 12) {
  const rects = standing(state).map((w) => wallRect(w));
  for (const o of state.furniture) {
    if (o.id !== item.id && !isFlat(o) && vOverlap(item, o)) rects.push(corners(o));
  }
  const c = Math.cos(item.rotation || 0);
  const s = Math.sin(item.rotation || 0);
  const sides = [
    ['right', 1, 0, item.width / 2, item.depth / 2],
    ['left', -1, 0, item.width / 2, item.depth / 2],
    ['front', 0, 1, item.depth / 2, item.width / 2],
    ['back', 0, -1, item.depth / 2, item.width / 2],
  ];
  const out = [];
  for (const [side, lx, ly, reach, span] of sides) {
    const dx = lx * c - ly * s;
    const dy = lx * s + ly * c;
    let best = null;
    for (const k of [-0.9, -0.45, 0, 0.45, 0.9]) {
      const ox = item.x + dx * reach - dy * span * k;
      const oy = item.y + dy * reach + dx * span * k;
      for (const r of rects) {
        for (let i = 0; i < r.length; i++) {
          const p = r[i];
          const q = r[(i + 1) % r.length];
          const ex = q.x - p.x;
          const ey = q.y - p.y;
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((p.x - ox) * ey - (p.y - oy) * ex) / den;
          const v = ((p.x - ox) * dy - (p.y - oy) * dx) / den;
          if (t > -0.02 && t < max && v >= 0 && v <= 1 && (!best || t < best.dist)) {
            best = { side, dist: Math.max(0, t), x1: ox, y1: oy, x2: ox + dx * t, y2: oy + dy * t };
          }
        }
      }
    }
    if (best) out.push(best);
  }
  return out;
}

/** Nudges a dragged item so its nearest side sits flush against a close wall or neighbour. */
export function snapItem(item, state, tol = 0.12) {
  const pos = { x: item.x, y: item.y };
  for (const axis of [['left', 'right'], ['back', 'front']]) {
    const near = clearances({ ...item, ...pos }, state, tol + 0.01)
      .filter((c) => axis.includes(c.side) && c.dist < tol && c.dist > 0)
      .sort((a, b) => a.dist - b.dist)[0];
    if (near) { pos.x += near.x2 - near.x1; pos.y += near.y2 - near.y1; }
    else {
      // Slightly inside a wall: push back out.
      for (const w of standing(state)) {
        const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
        const nx = -(w.y2 - w.y1) / len;
        const ny = (w.x2 - w.x1) / len;
        const trial = { ...item, ...pos };
        const cs = corners(trial);
        if (!overlaps(cs, wallRect(w))) continue;
        const side = Math.sign((pos.x - w.x1) * nx + (pos.y - w.y1) * ny) || 1;
        const depth = Math.min(...cs.map((p) => ((p.x - w.x1) * nx + (p.y - w.y1) * ny) * side));
        const push = (w.thickness || 0.18) / 2 - depth;
        if (push > 0 && push < 0.6) { pos.x += nx * side * push; pos.y += ny * side * push; }
      }
    }
  }
  return pos;
}

const insideRoom = (item, room) => corners(item, -0.01).every((p) => pointInPolygon(p.x, p.y, room.poly));

/** First free spot in a room: along a wall for `wall` pieces, near the middle for the rest. */
export function placeInRoom(item, room, state, how = 'wall') {
  const ok = (t) => insideRoom(t, room) && findConflicts(t, state).length === 0;
  const tries = [];
  if (how === 'wall') {
    const sides = room.poly
      .map((p, i) => ({ p, q: room.poly[(i + 1) % room.poly.length] }))
      .map((s) => ({ ...s, len: Math.hypot(s.q.x - s.p.x, s.q.y - s.p.y) }))
      .sort((a, b) => b.len - a.len);
    for (const { p, q, len } of sides) {
      const ux = (q.x - p.x) / len;
      const uy = (q.y - p.y) / len;
      const nx = -uy;
      const ny = ux; // into the room
      const rotation = Math.atan2(-nx, ny);
      const n = Math.max(1, Math.floor((len - item.width) / 0.1));
      const us = Array.from({ length: n + 1 }, (_, i) => item.width / 2 + ((len - item.width) * i) / n)
        .sort((a, b) => Math.abs(a - len / 2) - Math.abs(b - len / 2));
      for (const u of us) {
        const o = item.depth / 2 + 0.002;
        tries.push({ x: p.x + ux * u + nx * o, y: p.y + uy * u + ny * o, rotation });
      }
    }
  }
  const { bounds: b, center } = room;
  const grid = [];
  for (let x = b.minX + 0.1; x < b.maxX; x += 0.15) for (let y = b.minY + 0.1; y < b.maxY; y += 0.15) grid.push({ x, y });
  grid.sort((p, q) => Math.hypot(p.x - center.x, p.y - center.y) - Math.hypot(q.x - center.x, q.y - center.y));
  for (const rotation of [0, Math.PI / 2]) for (const g of [center, ...grid]) tries.push({ ...g, rotation });
  for (const t of tries) if (ok({ ...item, ...t })) return { ...t, fits: true };
  return { x: center.x, y: center.y, rotation: 0, fits: false };
}
