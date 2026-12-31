/**
 * The two sides of a wall, room by room. Paint on one side is stored on the wall as
 * paint: [{ side: 1 | -1, t, color }] and covers that side as far as the room it faces at t (0 to 1 along the wall).
 * Side 1 lies to the left of the wall's own normal (-uy, ux).
 */

import { pointInPolygon } from './rooms.js';

const dirOf = (w) => { const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return { l, ux: (w.x2 - w.x1) / l, uy: (w.y2 - w.y1) / l }; };

/** The side of a wall that (x, y) lies on, and how far along it. */
export function pointOnWall(w, x, y) {
  const { l, ux, uy } = dirOf(w);
  const [dx, dy] = [x - w.x1, y - w.y1];
  return { side: dx * -uy + dy * ux >= 0 ? 1 : -1, u: Math.max(0, Math.min(l, dx * ux + dy * uy)) };
}

/** (side, u) -> id of the room that part of the wall faces, or null for outside. */
export function facing(w, rooms) {
  const { ux, uy } = dirOf(w);
  const runs = rooms.flatMap((r) => r.edges.filter((e) => e.wallId === w.id).map((e) => ({ id: r.id, side: e.nx * -uy + e.ny * ux > 0 ? -1 : 1, a: Math.min(e.u0, e.u1), b: Math.max(e.u0, e.u1) })));
  // A partition that ends in the open is no edge of the room it stands in
  const within = (side, u) => {
    const d = side * ((w.thickness || 0.18) / 2 + 0.03);
    const [x, y] = [w.x1 + ux * u - uy * d, w.y1 + uy * u + ux * d];
    return rooms.find((r) => pointInPolygon(x, y, r.poly))?.id ?? null;
  };
  return (side, u) => runs.find((q) => q.side === side && u >= q.a - 0.01 && u <= q.b + 0.01)?.id ?? within(side, u);
}

/** Every part of a wall that can have its own paint: [{ side, room, u }]. */
export function wallFaces(w, rooms) {
  const { l } = dirOf(w);
  const at = facing(w, rooms);
  const n = Math.max(20, Math.round(l / 0.05));
  const out = [];
  for (const side of [1, -1]) {
    const runs = [];
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) * l) / n;
      const room = at(side, u);
      if (runs.at(-1)?.room === room) runs.at(-1).b = u; else runs.push({ side, room, a: u, b: u });
    }
    // Only the thickness of another wall lies in the shortest runs
    for (const r of runs.sort((p, q) => q.b - q.a - (p.b - p.a))) if ((r.b - r.a > 0.3 || runs.length === 1) && !out.some((f) => f.side === side && f.room === r.room)) out.push({ side, room: r.room, u: (r.a + r.b) / 2 });
  }
  return out;
}

/** (side, u) -> the colour painted there, or null. */
export function paintOf(w, rooms) {
  if (!w.paint?.length) return () => null;
  const { l } = dirOf(w);
  const at = facing(w, rooms);
  return (side, u) => { const room = at(side, u); return w.paint.find((p) => p.side === side && at(side, p.t * l) === room)?.color ?? null; };
}

/** Paints one face; null takes its paint off. */
export function paintFace(w, rooms, { side, u }, color) {
  const { l } = dirOf(w);
  const at = facing(w, rooms);
  const room = at(side, u);
  w.paint = (w.paint || []).filter((p) => p.side !== side || at(side, p.t * l) !== room);
  if (color) w.paint.push({ side, t: u / l, color });
}
