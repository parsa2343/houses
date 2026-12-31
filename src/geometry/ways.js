/**
 * Whether every room of a storey can be walked to. The floor is cut into 10 cm squares; those with room for a
 * person join into areas, and areas join where a wall between them has a door, or has space for one.
 */

const CELL = 0.1;
const OFF = 0.4; // from the middle of a wall to where you stand before a door
const HALL = /hall|entr|stair|escal|corrid|couloir|foyer|landing|palier|vestib|passage|mezz/i;
const SHUT = /bed|chamb|bath|bain|toilet|powder|eau|wc|closet|garde|walk-in|dressing|laundry|laveuse|pantry|storage|rangement|garage|mech|furnace/i;
const INSIDE = /closet|garde|walk-in|dressing|pantry|storage|rangement|ensuite|en-suite/i; // may open to a bedroom or kitchen

/**
 * level: { segs: [{ a, b, from, to, wall: { id, vertical, pos } }], at(x, y) -> room number or -1, box }
 * names: of the rooms. Returns areas(solids), where solids are outlines nobody walks through.
 */
export function walker(level, names) {
  const { x0, y0, x1, y1 } = level.box;
  const [nx, ny] = [Math.ceil((x1 - x0) / CELL), Math.ceil((y1 - y0) / CELL)];
  const room = new Int16Array(nx * ny).fill(-1);
  const roomy = new Set();
  const near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const mark = (gap, only) => {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const [x, y] = [x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL];
      const k = level.at(x, y);
      if (k < 0 || !only(k) || near.some(([p, q]) => level.at(x + p * gap, y + q * gap) !== k)) continue;
      room[j * nx + i] = k;
      roomy.add(k);
    }
  };
  mark(0.28, () => true);
  const small = new Set(names.keys());
  for (const k of roomy) small.delete(k);
  if (small.size) mark(0.12, (k) => small.has(k));

  return (solids) => {
    const boxes = solids.map((p) => [Math.min(...p.map((q) => q.x)) - 0.2, Math.max(...p.map((q) => q.x)) + 0.2, Math.min(...p.map((q) => q.y)) - 0.2, Math.max(...p.map((q) => q.y)) + 0.2]);
    const free = (i, j) => { const [x, y] = [x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL]; return !boxes.some(([a, b, c, d]) => x > a && x < b && y > c && y < d); };
    const area = new Int32Array(nx * ny).fill(-1);
    const list = []; // { room, size }
    for (let s = 0; s < area.length; s++) {
      if (area[s] >= 0 || room[s] < 0 || !free(s % nx, Math.floor(s / nx))) continue;
      const id = list.length;
      const todo = [s];
      area[s] = id;
      let size = 0;
      while (todo.length) {
        const c = todo.pop();
        size++;
        const [i, j] = [c % nx, Math.floor(c / nx)];
        for (const [p, q] of near.slice(0, 4)) {
          const [m, n] = [i + p, j + q];
          const t = n * nx + m;
          if (m < 0 || n < 0 || m >= nx || n >= ny || area[t] >= 0 || room[t] !== room[s] || !free(m, n)) continue;
          area[t] = id;
          todo.push(t);
        }
      }
      list.push({ room: room[s], size });
    }
    const find = (x, y, reach = 0.12) => {
      const [i, j] = [Math.floor((x - x0) / CELL), Math.floor((y - y0) / CELL)];
      const r = Math.ceil(reach / CELL);
      let best = -1;
      let far = Infinity;
      for (let n = Math.max(0, j - r); n <= Math.min(ny - 1, j + r); n++) for (let m = Math.max(0, i - r); m <= Math.min(nx - 1, i + r); m++) {
        const d = Math.hypot(m - i, n - j);
        if (area[n * nx + m] >= 0 && d < far) { far = d; best = area[n * nx + m]; }
      }
      return best;
    };
    /** The areas on either side of a wall at `c` along it. */
    const across = (wall, c) => (wall.vertical ? [find(wall.pos - OFF, c), find(wall.pos + OFF, c)] : [find(c, wall.pos - OFF), find(c, wall.pos + OFF)]);
    /** Places where a door would join two areas: [{ from, to, seg, c }] */
    const chances = () => {
      const out = [];
      for (const seg of level.segs) {
        if (seg.a < 0 || seg.b < 0) continue;
        for (let c = seg.from + 0.43; c <= seg.to - 0.43 + 1e-6; c += 0.1) {
          const [p, q] = across(seg.wall, c);
          if (p >= 0 && q >= 0 && p !== q) out.push({ from: p, to: q, seg, c });
        }
      }
      return out;
    };
    /** Areas joined by the doors there are. */
    const doorways = () => level.doors.flatMap((d) => {
      if (d.joins) return main[d.joins[0]] >= 0 && main[d.joins[1]] >= 0 ? [{ from: main[d.joins[0]], to: main[d.joins[1]] }] : [];
      const w = level.walls.find((q) => q.id === d.wallId);
      const vertical = Math.abs(w.x1 - w.x2) < 0.01;
      const [lo, hi] = vertical ? [w.y1, w.y2] : [w.x1, w.x2];
      const mid = lo + (hi - lo) * d.t;
      const out = [];
      for (let c = mid - Math.max(0, d.width / 2 - 0.4); c <= mid + Math.max(0, d.width / 2 - 0.4) + 1e-6; c += 0.2) {
        const [p, q] = across({ vertical, pos: vertical ? w.x1 : w.y1 }, c);
        if (p >= 0 && q >= 0) out.push({ from: p, to: q });
      }
      return out;
    });
    /** How far each area is from `start`, counted in private rooms walked through. Infinity: no way there. */
    const spread = (start, links) => {
      const far = list.map(() => Infinity);
      if (start < 0) return far;
      const by = list.map(() => new Set());
      for (const { from, to } of links) { by[from].add(to); by[to].add(from); }
      far[start] = 0;
      const todo = new Set([start]);
      while (todo.size) {
        const c = [...todo].reduce((a, b) => (far[b] < far[a] ? b : a));
        todo.delete(c);
        const name = names[list[c].room];
        const step = HALL.test(name) || c === start ? 0 : SHUT.test(name) ? 1 : 0.1;
        for (const t of by[c]) if (far[c] + step < far[t] - 1e-9) { far[t] = far[c] + step; todo.add(t); }
      }
      return far;
    };
    /** The main area of each room that has one. */
    const main = names.map((_, k) => list.reduce((b, q, i) => (q.room === k && (b < 0 || q.size > list[b].size) ? i : b), -1));
    return { list, main, find, chances, doorways, spread };
  };
}

/** What a storey loses when its floor has these solids and you arrive at `start`: 0 when every room has a good way in. */
export function lostRooms(areas, names, start) {
  const far = areas.spread(areas.find(start.x, start.y, 0.8), areas.chances());
  return names.reduce((sum, name, k) => {
    const i = areas.main[k];
    if (i < 0 && HALL.test(name)) return sum; // a stairwell that the stairs fill
    const d = i < 0 ? Infinity : far[i];
    return sum + (d === Infinity ? 12 : INSIDE.test(name) ? 0 : d * 1.5);
  }, 0);
}
