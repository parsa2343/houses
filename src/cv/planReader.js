/**
 * Reads a floor plan picture: walls first, then the doors, windows and passages where the walls stop.
 * Works on grey pixels alone, so any drawing style with walls darker than the page can be read.
 */
import { closeGaps, detectRooms, polygonArea, sidesOf } from '../geometry/rooms.js';
import { genId } from '../state/store.js';
import { detectWalls, greyOf } from './wallDetector.js';

const TYPICAL_DOOR = 0.78; // metres, jamb to jamb

/** Walls that run close beside another: the two outlines of one wall read as two. */
const twins = (walls) => walls.filter((w) => walls.some((o) => {
  if (o === w) return false;
  const flat = Math.abs(w.y1 - w.y2) < 0.01;
  if (flat !== Math.abs(o.y1 - o.y2) < 0.01) return false;
  const [u, v] = flat ? ['x', 'y'] : ['y', 'x'];
  const both = Math.min(Math.max(w[`${u}1`], w[`${u}2`]), Math.max(o[`${u}1`], o[`${u}2`])) - Math.max(Math.min(w[`${u}1`], w[`${u}2`]), Math.min(o[`${u}1`], o[`${u}2`]));
  return Math.abs(w[`${v}1`] - o[`${v}1`]) < 0.42 && both > 0.8;
})).length;

/** Share of the walls' extent that ends up in rooms, less a little for every wall that leads nowhere. */
function score(walls) {
  if (walls.length < 3) return 0;
  const xs = walls.flatMap((w) => [w.x1, w.x2]);
  const ys = walls.flatMap((w) => [w.y1, w.y2]);
  const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) || 1;
  const rooms = detectRooms(walls);
  const used = new Set(rooms.flatMap((r) => r.edges.map((e) => e.wallId)));
  return rooms.reduce((a, r) => a + Math.abs(polygonArea(r.outer)), 0) / box - (walls.length - used.size) * 0.012 - twins(walls) * 0.06;
}

export function readPlan(image, options) {
  return readPlanPixels(greyOf(image, 760), greyOf(image, 1600), options);
}

/** @returns {{walls, doors, windows, pixelsPerMeter, rooms, added}} */
export function readPlanPixels(small, fine, { threshold = 145, auto = true, fixedScale = false, ...rest }) {
  // White lines on a dark sheet: read the negative
  const rim = [];
  for (let x = 0; x < small.w; x += 3) rim.push(small.lum[x], small.lum[(small.h - 1) * small.w + x]);
  for (let y = 0; y < small.h; y += 3) rim.push(small.lum[y * small.w], small.lum[y * small.w + small.w - 1]);
  const middle = [...small.lum].filter((v, i) => i % 101 === 0).sort((a, b) => a - b);
  if (rim.sort((a, b) => a - b)[rim.length >> 1] < 110 && middle[middle.length >> 1] < 110) {
    const negative = (g) => ({ ...g, lum: g.lum.map((v) => 255 - v) });
    small = negative(small);
    fine = negative(fine);
  }
  let best = null;
  const attempt = (o) => {
    const { walls, closets } = detectWalls(small, { ...rest, ...o });
    const s = score(walls);
    if (!best || s > best.s + 0.03) best = { s, walls, closets };
    return walls;
  };
  const hollow = twins(attempt({ threshold })) > 3;
  if (auto && hollow) {
    // Walls drawn as two lines: fill between them, unless that makes a poor plan
    const plain = best;
    best = null;
    for (const t of [145, 200]) attempt({ threshold: t, outline: true });
    if (best.s < 0.6) best = plain;
  } else if (auto) {
    for (const t of [100, 185, 210]) attempt({ threshold: t });
    if (best.s < 0.6) for (const t of [145, 200]) attempt({ threshold: t, outline: true });
  }
  const px = rest.pixelsPerMeter;
  const plan = fillOpenings(best.walls, lookAt(fine, px), best.closets);
  // Doors come in few sizes, so they tell the scale until the user measures something
  let factor = 1;
  if (!fixedScale && plan.swings.length) {
    const w = plan.swings.sort((a, b) => a - b)[Math.floor(plan.swings.length / 2)];
    factor = Math.max(0.35, Math.min(3, TYPICAL_DOOR / w));
    for (const wall of plan.walls) for (const k of ['x1', 'y1', 'x2', 'y2']) wall[k] *= factor;
    for (const wall of plan.walls) wall.thickness = Math.max(0.08, Math.min(0.4, wall.thickness * factor));
    for (const o of [...plan.doors, ...plan.windows]) o.width *= factor;
  }
  for (const o of plan.doors) if (o.style === 'single' && o.width > 1.25) o.style = 'double';
  for (const o of plan.windows) if (o.width > 2.6) { o.height = 1.5; o.sillHeight = 0.75; }
  return { walls: plan.walls, doors: plan.doors, windows: plan.windows, pixelsPerMeter: px / factor, scaled: factor !== 1, rooms: detectRooms(plan.walls), added: plan.added };
}

/** Questions about the drawing at a point in the plan, in metres. */
function lookAt({ lum, w, h, scale, origW, origH }, pixelsPerMeter) {
  // A line is darker than what lies around it, on white and on a patterned floor alike
  const R = 5;
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += lum[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; } }
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
    const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    ink[y * w + x] = lum[y * w + x] < mean - 9 || lum[y * w + x] < 110 ? 1 : 0;
  }
  const k = pixelsPerMeter * scale;
  const near = (x, y, r) => {
    const px = Math.round(x * k + (origW * scale) / 2);
    const py = Math.round(y * k + (origH * scale) / 2);
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (px + i >= 0 && px + i < w && py + j >= 0 && py + j < h && ink[(py + j) * w + px + i]) return true;
    return false;
  };
  return {
    /** The door drawn in an opening from a to b: which jamb it hangs on and which side it opens to. */
    swing(a, b, n, t) {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      let found = null;
      const arc = (H, L, side, off, inset, r) => {
        const u = { x: (L.x - H.x) / len, y: (L.y - H.y) / len };
        const c = { x: H.x + n.x * t * off + u.x * inset * len, y: H.y + n.y * t * off + u.y * inset * len };
        let hit = 0;
        let miss = 0;
        for (let i = 0; i <= 24; i++) {
          const q = ((14 + i * 2.6) * Math.PI) / 180;
          const at = (f) => [c.x + (u.x * Math.cos(q) + n.x * side * Math.sin(q)) * len * f, c.y + (u.y * Math.cos(q) + n.y * side * Math.sin(q)) * len * f];
          if (near(...at(r), 1)) hit++;
          // A pattern or a dark patch has ink everywhere; an arc has none just inside it
          if (near(...at(r * 0.84), 1)) miss++;
        }
        return (hit - miss * 0.6) / 25;
      };
      for (const [hinge, H, L] of [['start', a, b], ['end', b, a]]) for (const side of [1, -1]) for (const off of [0, 0.5, -0.5]) for (const inset of [0, 0.05]) for (let r = 0.76; r <= 1.12; r += 0.03) {
        const s = arc(H, L, side, off, inset, r);
        if (s > 0.55 && (!found || s > found.s)) found = { s, hinge, side };
      }
      // Two leaves that meet in the middle
      if (!found) for (const side of [1, -1]) for (const off of [0, 0.5, -0.5]) for (let r = 0.4; r <= 0.56; r += 0.02) {
        const s = Math.min(arc(a, b, side, off, 0, r), arc(b, a, side, off, 0, r));
        if (s > 0.5 && (!found || s > found.s)) found = { s, hinge: 'start', side, double: true };
      }
      return found;
    },
    /** How much of the opening has a line drawn along it: glass, a track or a threshold. */
    line(a, b, n, t) {
      let on = 0;
      for (let i = 1; i < 30; i++) {
        const x = a.x + ((b.x - a.x) * i) / 30;
        const y = a.y + ((b.y - a.y) * i) / 30;
        for (let o = -0.6; o <= 0.6; o += 0.1) if (near(x + n.x * t * o, y + n.y * t * o, 0)) { on++; break; }
      }
      return on / 29;
    },
  };
}

/** Turns the places where walls stop into doors, windows and open passages. */
export function fillOpenings(source, look, tracks = []) {
  let walls = source.map((w) => ({ ...w }));
  const rooms = detectRooms(walls);
  const used = new Set(rooms.flatMap((r) => r.gaps.map((g) => g.id)));
  const spots = [];
  const swings = [];
  const alias = new Map();
  const real = (id) => { while (alias.has(id)) id = alias.get(id); return walls.find((w) => w.id === id); };

  for (const g of closeGaps(walls)) {
    if (!used.has(g.id)) continue;
    const full = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
    const u = { x: (g.x2 - g.x1) / full, y: (g.y2 - g.y1) / full };
    const n = { x: -u.y, y: u.x };
    const to = real(g.to);
    const from = real(g.from);
    if (!to || !from) continue;
    const dir = (w) => { const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; return { x: (w.x2 - w.x1) / l, y: (w.y2 - w.y1) / l }; };
    const across = Math.abs(dir(to).x * u.x + dir(to).y * u.y) < 0.5;
    // The gap runs to the middle of a wall it meets side on; the opening stops at that wall's face
    const a = { x: g.x1, y: g.y1 };
    const b = across ? { x: g.x2 - (u.x * to.thickness) / 2, y: g.y2 - (u.y * to.thickness) / 2 } : { x: g.x2, y: g.y2 };
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    if (width < 0.05) continue;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const outside = sidesOf(rooms, mid.x, mid.y, n.x, n.y, 0.35).includes(null);
    const swing = width < 2.6 && look.swing(a, b, n, g.thickness);
    const line = look.line(a, b, n, g.thickness);
    let kind;
    if (swing) kind = 'door';
    else if (width < 0.28) kind = 'wall';
    else if (outside) kind = width > 1.25 || line > 0.7 ? 'window' : 'door';
    else kind = line > 0.75 && width > 0.5 ? 'closet' : 'passage';
    if (kind === 'passage') continue;

    // Carry the wall on across the opening, joined with the wall beyond when they are in line
    const start = Math.hypot(from.x1 - g.x1, from.y1 - g.y1) < Math.hypot(from.x2 - g.x1, from.y2 - g.y1);
    const off = Math.abs((g.x2 - g.x1) * dir(from).y - (g.y2 - g.y1) * dir(from).x);
    let host = from;
    if (off < 0.1 && Math.abs(dir(from).x * u.x + dir(from).y * u.y) > 0.9) {
      const end = across || from === to ? { x: g.x2, y: g.y2 } : Math.hypot(to.x1 - g.x2, to.y1 - g.y2) > Math.hypot(to.x2 - g.x2, to.y2 - g.y2) ? { x: to.x1, y: to.y1 } : { x: to.x2, y: to.y2 };
      const d = dir(from);
      const s = (end.x - from.x1) * d.x + (end.y - from.y1) * d.y;
      const p = { x: from.x1 + d.x * s, y: from.y1 + d.y * s };
      if (start) { from.x1 = p.x; from.y1 = p.y; } else { from.x2 = p.x; from.y2 = p.y; }
      if (!across && from !== to) { from.thickness = Math.max(from.thickness, to.thickness); alias.set(to.id, from.id); walls = walls.filter((w) => w !== to); }
    } else { host = { ...from, id: genId('w'), x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2 }; walls.push(host); }
    if (kind === 'wall') continue;
    if (swing && !swing.double) swings.push(width);
    spots.push({ host: host.id, mid, width, kind, swing, u, n });
  }

  const doors = [];
  const windows = [];
  for (const s of spots) {
    const w = real(s.host);
    const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const d = { x: (w.x2 - w.x1) / l, y: (w.y2 - w.y1) / l };
    const t = Math.max(0, Math.min(1, ((s.mid.x - w.x1) * d.x + (s.mid.y - w.y1) * d.y) / l));
    const same = d.x * s.u.x + d.y * s.u.y > 0;
    if (s.kind === 'window') windows.push({ id: genId('win'), wallId: w.id, t, width: s.width });
    else doors.push({
      id: genId('d'), wallId: w.id, t, width: s.width, style: s.kind === 'closet' ? 'closet' : s.swing?.double ? 'double' : 'single',
      hingeSide: s.swing ? ((s.swing.hinge === 'start') === same ? 'start' : 'end') : 'start',
      swingDir: s.swing ? s.swing.side * (same ? 1 : -1) : 1,
    });
  }
  for (const c of [...tracks, ...closetFronts(walls, look)]) {
    // Only where it closes off a space of its own
    if (detectRooms([...walls, c]).length <= detectRooms(walls).length) continue;
    walls.push(c);
    doors.push({ id: genId('d'), wallId: c.id, t: 0.5, width: Math.hypot(c.x2 - c.x1, c.y2 - c.y1) - c.thickness - 0.14, style: 'closet', hingeSide: 'start', swingDir: 1 });
  }
  return { walls, doors, windows, swings, added: letIn(walls, doors) };
}

/** Closets open to a room: a wall that stops short, with folding doors drawn from its end to the next wall. */
function closetFronts(walls, look) {
  const out = [];
  const open = detectRooms(walls).flatMap((r) => r.gaps);
  const touching = (w, x, y) => walls.some((o) => { if (o === w) return false; const l = Math.hypot(o.x2 - o.x1, o.y2 - o.y1); const s = ((x - o.x1) * (o.x2 - o.x1) + (y - o.y1) * (o.y2 - o.y1)) / l; return s > -0.12 && s < l + 0.12 && Math.abs((x - o.x1) * (o.y2 - o.y1) - (y - o.y1) * (o.x2 - o.x1)) / l < 0.14; });
  for (const w of walls) for (const [x, y, ox, oy] of [[w.x1, w.y1, w.x2, w.y2], [w.x2, w.y2, w.x1, w.y1]]) {
    if (touching(w, x, y) || open.some((g) => Math.hypot(g.x1 - x, g.y1 - y) < 0.15 || Math.hypot(g.x2 - x, g.y2 - y) < 0.15)) continue;
    const l = Math.hypot(x - ox, y - oy);
    const d = [(x - ox) / l, (y - oy) / l];
    // The doors may sit in line with the end of the wall or half its thickness back
    for (const [dx, dy] of [d, [-d[1], d[0]], [d[1], -d[0]]]) for (const back of dx === d[0] && dy === d[1] ? [0] : [w.thickness / 2, 0]) {
      const p = { x: x - d[0] * back, y: y - d[1] * back };
      let hit = null;
      for (const o of walls) {
        if (o === w) continue;
        const [ex, ey] = [o.x2 - o.x1, o.y2 - o.y1];
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-6) continue;
        const s = ((o.x1 - p.x) * ey - (o.y1 - p.y) * ex) / den;
        const t = ((o.x1 - p.x) * dy - (o.y1 - p.y) * dx) / den;
        const slack = 0.15 / (Math.hypot(ex, ey) || 1);
        if (s > 0.1 && t > -slack && t < 1 + slack && (!hit || s < hit.s)) hit = { s, o };
      }
      if (!hit || hit.s < 0.6 || hit.s > 2.4) continue;
      const q = { x: p.x + dx * hit.s, y: p.y + dy * hit.s };
      const n = { x: -dy, y: dx };
      const a = { x: p.x + (dx * w.thickness) / 2, y: p.y + (dy * w.thickness) / 2 };
      const b = { x: q.x - (dx * hit.o.thickness) / 2, y: q.y - (dy * hit.o.thickness) / 2 };
      if (look.line(a, b, n, w.thickness) < 0.9) continue;
      out.push({ id: genId('w'), x1: x, y1: y, x2: x + dx * hit.s, y2: y + dy * hit.s, thickness: Math.max(0.1, w.thickness), height: w.height });
      break;
    }
  }
  return out;
}

/** A room with no way in gets a door to the room it shares most wall with. Returns how many were added. */
function letIn(walls, doors) {
  let added = 0;
  const rooms = detectRooms(walls);
  const reached = new Set();
  const link = (a, b) => { if (a) reached.add(a.id); if (b) reached.add(b.id); };
  for (const d of doors) {
    const w = walls.find((x) => x.id === d.wallId);
    const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const [ux, uy] = [(w.x2 - w.x1) / l, (w.y2 - w.y1) / l];
    link(...sidesOf(rooms, w.x1 + ux * l * d.t, w.y1 + uy * l * d.t, -uy, ux, 0.35));
  }
  for (const r of rooms) if (r.gaps.some((g) => Math.hypot(g.x2 - g.x1, g.y2 - g.y1) > 0.6)) reached.add(r.id);
  for (const r of rooms) {
    if (reached.has(r.id) || r.area < 2 || rooms.length < 2) continue;
    let best = null;
    for (const e of r.edges) {
      const other = rooms.find((o) => o !== r && sidesOf([o], e.mx, e.my, e.nx, e.ny, 0.35)[0]);
      const len = Math.abs(e.u1 - e.u0);
      if (other && len > 1 && (!best || len > best.len)) best = { len, e };
    }
    if (!best) continue;
    const w = walls.find((x) => x.id === best.e.wallId);
    doors.push({ id: genId('d'), wallId: w.id, t: (best.e.u0 + best.e.u1) / 2 / Math.hypot(w.x2 - w.x1, w.y2 - w.y1), width: 0.78, style: 'single', hingeSide: 'start', swingDir: 1 });
    reached.add(r.id);
    added++;
  }
  return added;
}
