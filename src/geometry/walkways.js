/**
 * Ways through a furnished storey: every door and flight of stairs of a room must be reached from every other one.
 * What stands in the way is moved to the nearest place where it does not, and taken out only when there is none.
 */
import { endsOf } from '../furniture/stairs.js';
import { corners, doorSweep, isFlat, overlaps, standing, wallRect } from './fit.js';
import { detectRooms, pointInPolygon, roomNames } from './rooms.js';

const CELL = 0.1;
const BODY = 0.27; // half of what a person needs to pass
const EASY = 0.38; // half of a comfortable walkway
/** Built in, in the order in which they may still be moved: 0 loose, 1 fixed to water or flues, 2 never. */
const firm = (f) => (['stairs', 'pipe'].includes(f.model) || /^half-wall|fireplace/.test(f.model || '') ? 2 : /toilet|tub|shower|vanity|sink|cabinet|counter|island|range|oven|fridge|dishwasher|heater|washer|dryer/.test(f.model || '') ? 1 : 0);
const inTheWay = (f) => f.model !== 'stairs' && !isFlat(f) && f.category !== 'ceiling' && !(f.elevation > 1.85) && !(f.category === 'small' && f.elevation > 0.3) && !(f.category === 'wall' && f.depth < 0.15);

/** Distance from a point to the footprint of a piece, 0 inside it. */
function awayFrom(f, x, y) {
  const [c, s] = [Math.cos(f.rotation || 0), Math.sin(f.rotation || 0)];
  const [dx, dy] = [x - f.x, y - f.y];
  return Math.hypot(Math.max(0, Math.abs(dx * c + dy * s) - f.width / 2), Math.max(0, Math.abs(-dx * s + dy * c) - f.depth / 2));
}
const toEdge = (poly, x, y) => Math.min(...poly.map((p, i) => {
  const q = poly[(i + 1) % poly.length];
  const l = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((x - p.x) * (q.x - p.x) + (y - p.y) * (q.y - p.y)) / l));
  return Math.hypot(x - p.x - t * (q.x - p.x), y - p.y - t * (q.y - p.y));
}));

/** Where you stand before every door, opening and flight of stairs of a room: [{ spots }], any one of which will do. */
function waysIn(level, room, arriving) {
  const out = [];
  const add = (...pts) => { const spots = pts.filter((p) => pointInPolygon(p.x, p.y, room.poly)); if (spots.length) out.push({ spots }); };
  for (const d of level.doors) {
    const w = level.walls.find((q) => q.id === d.wallId);
    if (!w || d.style === 'garage') continue;
    const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
    const [ux, uy] = [(w.x2 - w.x1) / l, (w.y2 - w.y1) / l];
    const off = (w.thickness || 0.15) / 2 + 0.3;
    const wide = Math.max(0, d.width / 2 - 0.35);
    const along = Array.from({ length: Math.floor(wide / 0.2) * 2 + 1 }, (_, i) => (i - Math.floor(wide / 0.2)) * 0.2);
    for (const s of [-1, 1]) add(...along.map((u) => ({ x: w.x1 + ux * (l * d.t + u) - uy * off * s, y: w.y1 + uy * (l * d.t + u) + ux * off * s })));
  }
  for (const f of level.furniture) if (f.model === 'stairs') { add(endsOf(f, 0.35).bottom); }
  for (const f of arriving) { add(endsOf(f, 0.35).top); }
  return out;
}

/** reached(solids) -> which of the ways in can be walked to from the best of them. */
function floorOf(room, ways, body) {
  const { minX, minY, maxX, maxY } = room.bounds;
  const [nx, ny] = [Math.ceil((maxX - minX) / CELL) + 1, Math.ceil((maxY - minY) / CELL) + 1];
  const open = new Uint8Array(nx * ny);
  const at = (i, j) => [minX + i * CELL, minY + j * CELL];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const [x, y] = at(i, j); if (pointInPolygon(x, y, room.poly) && (toEdge(room.poly, x, y) >= body - 0.03 || ways.some((q) => q.spots.some((p) => Math.hypot(p.x - x, p.y - y) < 0.2)))) open[j * nx + i] = 1; }
  return (solids) => {
    const free = open.slice();
    for (const f of solids) {
      const r = Math.hypot(f.width, f.depth) / 2 + body;
      for (let j = Math.max(0, Math.floor((f.y - r - minY) / CELL)); j <= Math.min(ny - 1, Math.ceil((f.y + r - minY) / CELL)); j++) for (let i = Math.max(0, Math.floor((f.x - r - minX) / CELL)); i <= Math.min(nx - 1, Math.ceil((f.x + r - minX) / CELL)); i++) {
        if (free[j * nx + i] && awayFrom(f, ...at(i, j)) < body) free[j * nx + i] = 0;
      }
    }
    const start = (p) => {
      let best = -1, far = 0.25;
      const [ci, cj] = [Math.round((p.x - minX) / CELL), Math.round((p.y - minY) / CELL)];
      for (let j = Math.max(0, cj - 3); j <= Math.min(ny - 1, cj + 3); j++) for (let i = Math.max(0, ci - 3); i <= Math.min(nx - 1, ci + 3); i++) { const [x, y] = at(i, j); const d = Math.hypot(x - p.x, y - p.y); if (free[j * nx + i] && d < far) { far = d; best = j * nx + i; } }
      return best;
    };
    const area = new Int32Array(nx * ny);
    let n = 0;
    const areaOf = (s) => {
      if (area[s]) return area[s];
      n++;
      const todo = [s];
      area[s] = n;
      while (todo.length) {
        const c = todo.pop();
        const [i, j] = [c % nx, Math.floor(c / nx)];
        for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { const t = b * nx + a; if (a >= 0 && b >= 0 && a < nx && b < ny && free[t] && !area[t]) { area[t] = n; todo.push(t); } }
      }
      return n;
    };
    const own = ways.map((w) => new Set(w.spots.map(start).filter((s) => s >= 0).map(areaOf)));
    return Math.max(0, ...Array.from({ length: n }, (_, i) => own.filter((q) => q.has(i + 1)).length));
  };
}

/**
 * Moves furniture of a storey out of the ways. `arriving`: stairs of the storey below.
 * Returns { moved, out }: names of pieces that got another place, and of those that had to go.
 */
export function clearWays(level, arriving = []) {
  const rooms = detectRooms(level.walls);
  const names = roomNames(rooms, level);
  const walls = standing(level);
  const sweeps = level.doors.flatMap((d) => { const w = level.walls.find((q) => q.id === d.wallId); return w ? doorSweep(d, w) : []; }).filter((p) => p.length > 2);
  const flights = [...level.furniture.filter((f) => f.model === 'stairs'), ...arriving];
  const [moved, out] = [new Set(), []];
  for (const room of rooms) {
    if (Math.min(room.width, room.depth) < 0.9) continue;
    const ways = waysIn(level, room, arriving);
    if (!ways.length) continue;
    if (ways.length === 1) ways.push({ spots: [room.center, ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => ({ x: room.center.x + a * room.width * 0.2, y: room.center.y + b * room.depth * 0.2 }))] }); // one door: at least into the room
    const mine = () => level.furniture.filter((f) => inTheWay(f) && pointInPolygon(f.x, f.y, room.outer));
    for (const [body, reach] of [[BODY, 1.8], [EASY, 0.5]]) {
      const reached = floorOf(room, ways, body);
      const fixed = [...flights.filter((f) => pointInPolygon(f.x, f.y, room.outer)), ...mine().filter((f) => firm(f) === 2)];
      const most = reached(fixed); // what the bare room allows
      for (let go = 0; go < 6; go++) {
        const all = mine().filter((f) => firm(f) < 2);
        const now = reached([...fixed, ...all]);
        if (now >= most) break;
        // The loosest and smallest piece whose place makes the difference
        const loose = [...all].sort((a, b) => firm(a) - firm(b) || a.width * a.depth - b.width * b.depth);
        const gain = (f) => reached([...fixed, ...all.filter((q) => q !== f)]) - now;
        let done = false;
        const helps = loose.map((f) => ({ f, g: gain(f) })).filter((q) => q.g > 0).sort((a, b) => firm(a.f) - firm(b.f) || b.g - a.g);
        for (const { f } of helps) {
          const others = all.filter((q) => q !== f);
          const goal = Math.max(now + 1, Math.min(most, reached([...fixed, ...others])));
          const on = level.furniture.filter((q) => q !== f && ((q.elevation > 0.2 && q.category === 'small' && awayFrom(f, q.x, q.y) === 0) || (q.category === 'wall' && q.elevation >= f.height - 0.1 && awayFrom(f, q.x, q.y) < 0.12))); // and the mirror over it
          const clash = (q) => { const c = corners(q, -0.02); return !c.every((p) => pointInPolygon(p.x, p.y, room.outer)) || walls.some((w) => overlaps(c, wallRect(w))) || others.some((o) => overlaps(c, corners(o, -0.02))) || flights.some((o) => overlaps(c, corners(o, -0.02))) || sweeps.some((s) => overlaps(c, s)); };
          // What has its back to a wall slides along it. Only loose pieces may leave it, and only to free a way
          const back = { x: f.x + Math.sin(f.rotation || 0) * (f.depth / 2 + 0.06), y: f.y - Math.cos(f.rotation || 0) * (f.depth / 2 + 0.06) };
          const atWall = !pointInPolygon(back.x, back.y, room.poly);
          const ahead = Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8);
          const along = [f.rotation || 0, (f.rotation || 0) + Math.PI];
          let spot = null;
          for (const dirs of atWall ? [along, ...(firm(f) === 0 && body === BODY ? [ahead] : [])] : [ahead]) for (let d = 0.05; d <= reach && !spot; d += 0.05) for (const a of dirs) {
            const q = { ...f, x: f.x + Math.cos(a) * d, y: f.y + Math.sin(a) * d };
            if (!clash(q) && reached([...fixed, ...others, q]) >= goal) { spot = q; break; }
          }
          if (spot) { for (const q of on) { q.x += spot.x - f.x; q.y += spot.y - f.y; } Object.assign(f, { x: spot.x, y: spot.y }); moved.add(`${f.name.toLowerCase()} (${names.get(room.id)})`); done = true; break; }
        }
        if (done) continue;
        // Only something small is worth taking out for it; a bed or sofa that fills its room stays
        const gone = body === BODY && helps.find((q) => firm(q.f) === 0 && q.f.width * q.f.depth < 0.8)?.f;
        if (!gone) break;
        level.furniture = level.furniture.filter((q) => q !== gone && !(q.elevation > 0.2 && q.category === 'small' && awayFrom(gone, q.x, q.y) === 0));
        out.push(`${gone.name.toLowerCase()} (${names.get(room.id)})`);
      }
    }
  }
  return { moved: [...moved], out };
}
