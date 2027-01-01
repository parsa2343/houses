/**
 * Room sizes as a listing prints them, and a fit that gives a laid-out house those sizes. Claude arranges the
 * rooms; the arithmetic is done here, because a drawn rectangle is only ever roughly the size it should be.
 */
const FT = 0.3048;
const LISTED = 40; // how much more a listed size counts than walls that would like to stand on each other
const FEET = String.raw`(?:'|ft\.?|feet|foot|pi(?:eds?)?\.?)`;
const INCH = String.raw`(?:"|in\.?|inch(?:es)?|po(?:uces?)?\.?)`;
const PART = new RegExp(String.raw`^(\d+(?:\.\d+)?)\s*(${FEET})?\s*(?:(\d+(?:\.\d+)?)\s*(?:${INCH})?)?`);

/** "12.4 X 10.6 P", "12 ft ,4 in X 10 ft", "12'4\" x 10'6\"" or "3.76 m x 3.2 m" as { a, b, rough } in metres. Null when it is no size. */
export function readSize(raw, unit = 'ft') {
  const s = String(raw ?? '').toLowerCase().replace(/[’′]/g, "'").replace(/''|[”″]/g, '"').replace(/(\d),(\d)/g, '$1.$2').replace(/,/g, ' ');
  const parts = s.replace(/^[^\d]*/, '').split(/\s*(?:[x×*]|\bby\b|\bpar\b)\s*(?=\d)/);
  if (parts.length < 2) return null;
  const both = parts.slice(0, 2).join(' ');
  const cm = /\d\s*cm\b/.test(both);
  const metric = cm || /\d\s*(?:m|met(?:er|re)s?|mètres?)\b/.test(both) || (unit === 'm' && !new RegExp(String.raw`\d\s*(?:${FEET}|${INCH}|p\b)`).test(both));
  const [a, b] = parts.slice(0, 2).map((p) => {
    if (metric) return parseFloat(p) / (cm ? 100 : 1);
    const m = p.match(PART);
    if (!m) return NaN;
    if (m[3]) return (+m[1] + +m[3] / 12) * FT;
    // Quebec tables write 12 ft 4 in as 12.4 and 13 ft 11 in as 13.11
    const [ft, inch = '0'] = m[1].split('.');
    return (+inch < 12 ? +ft + +inch / 12 : +m[1]) * FT;
  });
  return [a, b].every((v) => v > 0.6 && v < 25) ? { a, b, rough: /irr/.test(s) } : null;
}

/** Rows { storey, name, size } with their sizes read; bare numbers are metres when they are all small. */
export function readTable(rows) {
  const list = (Array.isArray(rows) ? rows : []).slice(0, 60).filter((r) => r && typeof r === 'object').map((r) => ({ storey: String(r.storey ?? '').slice(0, 40), name: String(r.name ?? '').slice(0, 60), size: String(r.size ?? '').slice(0, 60) }));
  const bare = list.map((r) => r.size.match(/^\s*(\d+[.,]?\d*)\s*[x×]\s*(\d+[.,]?\d*)\s*$/i)).filter(Boolean).flatMap((m) => [m[1], m[2]].map((v) => parseFloat(v.replace(',', '.')))).sort((p, q) => p - q);
  const unit = bare.length && bare[Math.floor(bare.length * 0.75)] < 6.5 ? 'm' : 'ft';
  return list.map((r) => ({ ...r, ...readSize(r.size, unit) })).filter((r) => r.a);
}

/**
 * Moves the grid lines of all storeys so that rooms with a `listed` size get it inside their walls, rooms
 * without keep their proportion, and storeys that shared an outer wall still do.
 * `storeys` is [{ rooms: [{ rects, listed }] }]; the rects are changed in place.
 * Returns per storey [x, y], each mapping an old position to the new one.
 */
export function fitSizes(storeys, wall = 0.12, outer = 0.2) {
  const listed = storeys.flatMap((s) => s.rooms.filter((r) => r.listed));
  if (!listed.length) return storeys.map(() => [(v) => v, (v) => v]);
  const box = (r) => ({ x0: Math.min(...r.rects.map((q) => q.x0)), x1: Math.max(...r.rects.map((q) => q.x1)), y0: Math.min(...r.rects.map((q) => q.y0)), y1: Math.max(...r.rects.map((q) => q.y1)) });
  // The table does not say which way round a size goes: take the one nearer to the drawing
  for (const r of listed) {
    const b = box(r);
    const [w, d] = [b.x1 - b.x0, b.y1 - b.y0];
    const { a, b: c } = r.listed;
    const off = (p, q) => Math.abs(Math.log(w / d / (p / q)));
    r.want = off(a, c) <= off(c, a) ? [a, c] : [c, a];
    // On a traced plan the walls are known. A size that is far from them was measured on into the next room
    if (r.exact) {
      const out = r.want.map((v, k) => Math.abs(v / ([w, d][k] - wall) - 1));
      r.want = r.want.map((v, k) => (out[k] < (out[1 - k] < 0.12 ? 0.12 : 0.04) ? v : null));
    }
  }
  const scale = listed.some((r) => r.exact) ? 1 : listed.map((r) => { const b = box(r); return Math.sqrt((r.want[0] * r.want[1]) / ((b.x1 - b.x0) * (b.y1 - b.y0))); }).sort((p, q) => p - q)[Math.floor(listed.length / 2)];

  /** Whether nothing of the home lies beyond a side of a room, though other parts of it reach further out. */
  const bare = (s, r, axis, dir) => {
    const b = box(r);
    const [lo, hi, u, v] = axis ? ['y0', 'y1', 'x0', 'x1'] : ['x0', 'x1', 'y0', 'y1'];
    const end = dir < 0 ? lo : hi;
    const q = r.rects.filter((p) => Math.abs(p[end] - b[end]) < 0.01).sort((p, k) => k[v] - k[u] - p[v] + p[u])[0];
    const at = b[end] + dir * 0.15;
    const over = (p) => p[lo] < at && p[hi] > at && Math.min(p[v], q[v]) - Math.max(p[u], q[u]) > 0.1;
    return ![...storeys[s].rooms.flatMap((o) => o.rects), ...(storeys[s].blocks || [])].some(over);
  };

  const solve = (axis) => {
    const [lo, hi] = [`${'xy'[axis]}0`, `${'xy'[axis]}1`];
    const lines = storeys.map((s) => [...new Set(s.rooms.flatMap((r) => r.rects.flatMap((q) => [q[lo], q[hi]])))].sort((p, q) => p - q));
    const vars = []; // per storey its first line, then the gaps between lines
    const terms = [];
    const first = lines.map((l) => { const at = vars.length; vars.push({ v: l[0] * scale, min: -Infinity }); for (let i = 0; i + 1 < l.length; i++) vars.push({ v: (l[i + 1] - l[i]) * scale, min: 0 }); return at; });
    const add = (plus, minus, target, w) => terms.push({ on: [...plus.map((i) => [i, 1]), ...minus.map((i) => [i, -1])], target, w });
    lines.forEach((l, s) => {
      for (let i = 0; i + 1 < l.length; i++) add([first[s] + 1 + i], [], vars[first[s] + 1 + i].v, 0.02);
      for (const r of storeys[s].rooms) {
        const b = box(r);
        const [i0, i1] = [l.indexOf(b[lo]), l.indexOf(b[hi])];
        const gaps = Array.from({ length: i1 - i0 }, (_, k) => first[s] + 1 + i0 + k);
        if (gaps.length === 1) vars[gaps[0]].min = Math.min(vars[gaps[0]].v, 0.75);
        const edge = ((i0 === 0 || bare(s, r, axis, -1) ? outer : wall) + (i1 === l.length - 1 || bare(s, r, axis, 1) ? outer : wall)) / 2;
        if (r.want?.[axis]) add(gaps, [], r.want[axis] + edge, (r.rects.length > 1 || r.listed.rough ? 0.35 : 1) * LISTED);
      }
    });
    add([first[0]], [], vars[first[0]].v, 50);
    // Outer walls that stood on each other go on doing so, as far as the listed sizes allow
    const upTo = (s, i) => Array.from({ length: i + 1 }, (_, k) => first[s] + k);
    for (let s = 1; s < lines.length; s++) for (const i of [0, lines[s].length - 1]) for (let t = s - 1; t >= 0; t--) {
      const j = [0, lines[t].length - 1].find((k) => Math.abs(lines[t][k] - lines[s][i]) < 0.17);
      if (j !== undefined) { add(upTo(s, i), upTo(t, j), 0, 0.08); break; }
      if (!t && i === 0) add([first[s]], [], vars[first[s]].v, 0.05);
    }
    const uses = vars.map((_, i) => terms.flatMap((t) => { const c = t.on.filter(([k]) => k === i).reduce((p, [, q]) => p + q, 0); return c ? [{ t, c }] : []; }));
    for (const t of terms) t.now = t.on.reduce((p, [k, c]) => p + vars[k].v * c, 0);
    for (let n = 0; n < 4000; n++) {
      let most = 0;
      vars.forEach((q, i) => {
        let [up, down] = [0, 0];
        for (const { t, c } of uses[i]) { up += t.w * c * (t.target - t.now); down += t.w * c * c; }
        if (!down) return;
        const v = Math.max(q.min, q.v + up / down);
        const by = v - q.v;
        if (!by) return;
        q.v = v;
        for (const { t, c } of uses[i]) t.now += by * c;
        most = Math.max(most, Math.abs(by));
      });
      if (most < 1e-6) break;
    }
    return lines.map((l, s) => {
      const to = [];
      l.forEach((_, i) => to.push(i ? to[i - 1] + vars[first[s] + i].v : vars[first[s]].v));
      return (v) => {
        if (v <= l[0]) return to[0] + (v - l[0]);
        if (v >= l.at(-1)) return to.at(-1) + (v - l.at(-1));
        const i = l.findIndex((q, k) => v <= l[k + 1]);
        return to[i] + ((to[i + 1] - to[i]) * (v - l[i])) / (l[i + 1] - l[i]);
      };
    });
  };
  const [xs, ys] = [solve(0), solve(1)];
  storeys.forEach((s, i) => { for (const r of s.rooms) for (const q of r.rects) Object.assign(q, { x0: xs[i](q.x0), x1: xs[i](q.x1), y0: ys[i](q.y0), y1: ys[i](q.y1) }); });
  for (const s of storeys) ownLines(s.rooms, wall, outer);
  return storeys.map((_, i) => [xs[i], ys[i]]);
}

/** What is left of a rectangle without another one. */
const without = (q, c) => {
  const [x0, x1, y0, y1] = [Math.max(q.x0, c.x0), Math.min(q.x1, c.x1), Math.max(q.y0, c.y0), Math.min(q.y1, c.y1)];
  if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6) return [q];
  return [{ ...q, y1: y0 }, { ...q, y0: y1 }, { x0: q.x0, x1: x0, y0, y1 }, { x0: x1, x1: q.x1, y0, y1 }].filter((r) => r.x1 - r.x0 > 1e-6 && r.y1 - r.y0 > 1e-6);
};

/**
 * Rooms in a row share a wall line, though their listed sizes differ. Such a room gets a wall of its own there,
 * and the room without a listed size on the other side gives or takes the difference.
 */
function ownLines(rooms, wall, outer) {
  const at = (x, y) => rooms.find((r) => r.rects.some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1));
  for (const r of rooms) {
    if (!r.want || r.rects.length > 1) continue;
    const q = r.rects[0];
    for (const [axis, lo, hi, u, v] of [[0, 'x0', 'x1', 'y0', 'y1'], [1, 'y0', 'y1', 'x0', 'x1']]) {
      if (!r.want[axis]) continue;
      const beyond = (side) => Array.from({ length: 24 }, (_, i) => { const [a, b] = [side === hi ? q[hi] + 0.05 : q[lo] - 0.05, q[u] + ((q[v] - q[u]) * (i + 0.5)) / 24]; return axis ? at(b, a) : at(a, b); });
      const sides = [hi, lo].map((side) => ({ side, next: beyond(side) }));
      const half = ({ next }) => (next.some(Boolean) ? wall : outer) / 2;
      const miss = r.want[axis] + half(sides[0]) + half(sides[1]) - (q[hi] - q[lo]);
      if (Math.abs(miss) < 0.005) continue;
      const free = sides.find(({ side, next }) => next.every((n) => n && !n.want) && [...new Set(next)].every((n) => n.rects.every((p) => miss < 0 || p[v] <= q[u] || p[u] >= q[v] || (side === hi ? p[lo] < q[hi] - 0.01 || p[hi] > q[hi] + miss + 0.6 : p[hi] > q[lo] + 0.01 || p[lo] < q[lo] - miss - 0.6))));
      if (!free) continue;
      const was = q[free.side];
      const now = free.side === hi ? was + miss : was - miss;
      const strip = { [lo]: Math.min(was, now), [hi]: Math.max(was, now), [u]: q[u], [v]: q[v] };
      if (miss > 0) for (const n of rooms) { if (n !== r) n.rects = n.rects.flatMap((p) => without(p, strip)); }
      else [...new Set(free.next)].forEach((n) => {
        for (const p of [...n.rects]) if (Math.abs(p[free.side === hi ? lo : hi] - was) < 0.01 && p[v] > q[u] && p[u] < q[v]) n.rects.push({ ...strip, [u]: Math.max(p[u], q[u]), [v]: Math.min(p[v], q[v]) });
      });
      q[free.side] = now;
    }
  }
}
