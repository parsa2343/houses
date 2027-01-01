/** Doors and windows in the outer walls of a storey, and which way is out. */
import { facing } from './faces.js';

/** Where an opening of `level` lies and its way out (nx, nz), or null when it does not lead outside. */
export function wayOut(o, walls, rooms) {
  const w = walls.find((q) => q.id === o.wallId);
  if (!w || o.style === 'open') return null;
  const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
  const at = facing(w, rooms);
  const side = [1, -1].find((s) => at(s, o.t * l) === null);
  const room = side && at(-side, o.t * l);
  if (!side || room === null) return null;
  return { d: o, room, wall: w, x: w.x1 + (w.x2 - w.x1) * o.t, z: w.y1 + (w.y2 - w.y1) * o.t, nx: (-(w.y2 - w.y1) / l) * side, nz: ((w.x2 - w.x1) / l) * side };
}
export const waysOut = ({ walls, doors, rooms }) => doors.map((d) => wayOut(d, walls, rooms)).filter(Boolean);

/** The side of the plan a way out looks to. The front is at the bottom of the plan. */
export const sideOf = ({ nx, nz }) => (Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? 'right' : 'left') : nz > 0 ? 'front' : 'back');
