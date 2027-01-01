/** Gives several rooms their sizes at once, moving for each the wall that disturbs the others least. */
import { commonOf, turned } from '../cv/pasteSizes.js';
import { roomAt, roomsOf } from './rooms.js';
import { resizeRoom } from './resize.js';

const PARTS = ['walls', 'doors', 'windows', 'furniture', 'roomMeta', 'spawn'];
const copyOf = (s) => ({ ...s, ...Object.fromEntries(PARTS.map((k) => [k, Array.isArray(s[k]) ? s[k].map((e) => ({ ...e })) : s[k] && { ...s[k] }])) });

/**
 * pairs: [{ room, a, b }], the rooms as they are now with their sizes in metres either way round.
 * Changes the state. Returns { scaled, rooms: [{ want: [w, d], got: [w, d], open: [bool, bool] }] }: open tells that
 * the size runs on into the next room without a wall, so nothing was moved for it.
 */
export function applySizes(state, pairs, { newId, rescale = null }) {
  const at = pairs.map((p) => ({ ...p.room.center }));
  const find = (s, i) => roomAt(roomsOf(s), at[i].x, at[i].y);
  const wants = pairs.map(({ room, a, b }) => turned({ a, b }, room.width, room.depth));
  // A plan without printed sizes is off by the same everywhere: that is the scale, not the rooms
  const ratios = pairs.flatMap(({ room }, i) => [wants[i][0] / room.width, wants[i][1] / room.depth]);
  const { ratio, share, count } = commonOf(ratios);
  const scaled = rescale && count >= 4 && share >= 0.55 && Math.abs(ratio - 1) > 0.003 ? ratio : 1;
  if (scaled !== 1) { rescale(scaled); for (const p of at) { p.x *= scaled; p.y *= scaled; } }

  const sizeOf = (r) => [r.width, r.depth];
  const gone = (s, r, k) => { // a side across this direction that is open to the next room
    const v = k === 0 ? 'x' : 'y';
    const [lo, hi] = [Math.min(...r.poly.map((p) => p[v])), Math.max(...r.poly.map((p) => p[v]))];
    return s.doors.some((d) => { if (d.style !== 'open') return false; const w = s.walls.find((q) => q.id === d.wallId); if (!w || Math.abs(w[`${v}1`] - w[`${v}2`]) > 0.03) return false; const o = v === 'x' ? 'y' : 'x'; const m = (w[`${o}1`] + w[`${o}2`]) / 2; return [lo, hi].some((e) => Math.abs(w[`${v}1`] - e) < 0.15) && r.outer.some((p) => p[o] < m) && r.outer.some((p) => p[o] > m); });
  };
  const open = pairs.map((_, i) => { const r = find(state, i); return [0, 1].map((k) => Boolean(r) && Math.abs(sizeOf(r)[k] / wants[i][k] - 1) > 0.12 && gone(state, r, k)); });
  for (const [i, q] of open.entries()) { const r = find(state, i); if (r) for (const k of [0, 1]) if (q[1 - k] && Math.abs(sizeOf(r)[k] / wants[i][k] - 1) > 0.04) q[k] = true; } // measured another way altogether
  const errors = (s, where) => { const rooms = roomsOf(s); return pairs.map((_, i) => { const r = roomAt(rooms, where[i].x, where[i].y); return r ? [0, 1].reduce((n, k) => n + (open[i][k] ? 0 : Math.abs(sizeOf(r)[k] - wants[i][k])), 0) : 50; }); };
  const sum = (v) => v.reduce((p, q) => p + q, 0);
  let now = sum(errors(state, at));
  for (let pass = 0; pass < 4 && now > 0.01; pass++) {
    const before = now;
    for (let i = 0; i < pairs.length; i++) for (const k of [0, 1]) {
      const r = find(state, i);
      if (!r || open[i][k] || Math.abs(sizeOf(r)[k] - wants[i][k]) < 0.002) continue;
      let best = null;
      for (const which of k ? ['top', 'bottom'] : ['left', 'right']) {
        const s = copyOf(state);
        const d = resizeRoom(s, r, k ? 'y' : 'x', wants[i][k], { which, newId });
        if (!d.by) continue;
        const where = at.map((p, j) => (j === i ? d.at : p));
        const rooms = roomsOf(s);
        // No two sizes may land in one room, and every point must still be in its own
        if (new Set(where.map((p) => roomAt(rooms, p.x, p.y)?.id)).size !== pairs.length) continue;
        const e = sum(errors(s, where));
        if (e < now - 0.002 && (!best || e < best.e)) best = { s, e, where };
      }
      if (!best) continue;
      for (const q of PARTS) if (state[q]) state[q] = best.s[q];
      now = best.e;
      const rooms = roomsOf(state);
      best.where.forEach((p, j) => { const q = roomAt(rooms, p.x, p.y); const c = roomAt(rooms, q.center.x, q.center.y)?.id === q.id ? q.center : p; at[j] = { x: c.x, y: c.y }; });
    }
    if (before - now < 0.002) break;
  }
  return { scaled, rooms: pairs.map((_, i) => { const r = find(state, i); return { want: wants[i], got: r ? sizeOf(r) : null, open: open[i], at: at[i] }; }) };
}
