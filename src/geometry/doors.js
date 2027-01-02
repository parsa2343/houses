/** Door widths as they are made, and how a door is given one on the wall it stands in. */
export const WIDTHS = [0.61, 0.66, 0.71, 0.76, 0.81, 0.86, 0.91];
/** What each kind has when nothing else is known, and the least it may have before it is widened. */
const USUAL = { single: 0.81, french: 0.81, barn: 0.81, double: 1.52, closet: 1.22, bifold: 0.91, patio: 1.83, garage: 2.44 };
const LEAST = { single: 0.76, french: 0.76, barn: 0.76, double: 1.22, closet: 1.22, bifold: 0.76 };
export const usualWidth = (style) => USUAL[style] || 0.81;
export const isPlain = (style) => style === 'open' || style === 'passage';

const r3 = (v) => Math.round(v * 1000) / 1000;
const lengthOf = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);

/** The clear stretch [from, to] of a wall round a point: between the walls that meet it and its other openings. */
export function clearAt(level, wall, u, self) {
  const len = lengthOf(wall);
  const [ux, uy] = [(wall.x2 - wall.x1) / len, (wall.y2 - wall.y1) / len];
  let [from, to] = [0.03, len - 0.03];
  const block = (a, b) => { if ((a + b) / 2 <= u) from = Math.max(from, b); else to = Math.min(to, a); };
  for (const w of level.walls) {
    if (w === wall || level.doors.some((d) => d.wallId === w.id && d.style === 'open')) continue;
    for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) {
      const [dx, dy] = [x - wall.x1, y - wall.y1];
      const at = dx * ux + dy * uy;
      if (Math.abs(dy * ux - dx * uy) > (wall.thickness || 0.12) / 2 + 0.06 || at < -0.1 || at > len + 0.1) continue;
      const lw = lengthOf(w) || 1;
      if (Math.abs(((w.x2 - w.x1) * ux + (w.y2 - w.y1) * uy) / lw) > 0.95) continue; // runs on in line
      const half = (w.thickness || 0.12) / 2 + 0.01;
      block(at - half, at + half);
    }
  }
  // Where this wall ends against the side of another
  for (const [x, y, end] of [[wall.x1, wall.y1, 0], [wall.x2, wall.y2, 1]]) for (const w of level.walls) {
    const lw = lengthOf(w);
    if (w === wall || lw < 0.05 || level.doors.some((d) => d.wallId === w.id && d.style === 'open')) continue;
    const [vx, vy] = [(w.x2 - w.x1) / lw, (w.y2 - w.y1) / lw];
    const at = (x - w.x1) * vx + (y - w.y1) * vy;
    if (Math.abs(vx * ux + vy * uy) > 0.95 || at < 0 || at > lw || Math.abs((y - w.y1) * vx - (x - w.x1) * vy) > 0.06) continue;
    const half = (w.thickness || 0.12) / 2 + 0.01;
    if (end) to = Math.min(to, len - half); else from = Math.max(from, half);
  }
  for (const o of [...level.doors, ...(level.windows || [])]) if (o !== self && o.wallId === wall.id) block(o.t * len - o.width / 2 - 0.05, o.t * len + o.width / 2 + 0.05);
  return [from, to, len];
}

/** Gives a door this width, moved along its wall as far as it must. False, and nothing changed, where the wall has no room. */
export function setWidth(level, door, width) {
  const wall = level.walls.find((w) => w.id === door.wallId);
  if (!wall) return false;
  const u = door.t * lengthOf(wall);
  const [from, to, len] = clearAt(level, wall, u, door);
  if (to - from < width) return false;
  door.width = r3(width);
  door.t = Math.max(from + width / 2, Math.min(to - width / 2, u)) / len;
  return true;
}

/** Widens every door that is narrower than doors are made, except one whose width somebody chose. */
export function standardDoors(level) {
  for (const d of level.doors) {
    const least = LEAST[d.style || 'single'];
    if (!least || d.sized || d.width >= least - 0.006) continue;
    const pair = d.style === 'double' || d.style === 'closet';
    if ([usualWidth(d.style), least].some((w) => setWidth(level, d, w))) continue;
    // A pair that does not fit becomes one door of full width
    if (d.style === 'double' && d.width < 1 && setWidth(level, d, 0.81)) { d.style = 'single'; continue; }
    const wall = level.walls.find((w) => w.id === d.wallId);
    if (!wall) continue;
    const [from, to, len] = clearAt(level, wall, d.t * lengthOf(wall), d);
    const room = to - from;
    if (room <= d.width + 0.02) continue;
    if (d.style === 'closet' && room < 1) d.style = room < 0.9 ? 'single' : 'bifold';
    const w = pair && d.style !== 'single' ? room : WIDTHS.findLast((q) => q <= room) || room;
    if (w > d.width) Object.assign(d, { width: r3(w), t: Math.max(from + w / 2, Math.min(to - w / 2, d.t * len)) / len });
  }
  return level;
}

// ------------------------------------------------------------- real doors

export const STYLES = ['single', 'french', 'double', 'closet', 'bifold', 'barn'];
const SWINGS = ['single', 'french', 'double'];
/** Doors that can stand in for one another: hinged ones, or those of a cupboard or a rail. */
export const family = (style) => (SWINGS.includes(style) || style === 'glass' ? 'swing' : style);

const KINDS = ['shaker', 'raised', 'planks', 'glass', 'frost', 'mirror', 'louver'];
const num = (v, lo, hi, or) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(lo, Math.min(hi, Number(v))) : or);
const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const hex = (v, or) => (/^#[0-9a-f]{6}$/i.test(v) ? v : or);
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);

/** A door's design with everything in bounds, whoever wrote it. */
export function cleanDesign(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const s = (v) => num(v, 0, 1, 0);
  const face = {};
  const panels = list(raw.face?.panels, 24).filter(Array.isArray).map(([l, t, r, b, kind, o]) => {
    const at = [Math.min(s(l), s(r)), Math.min(s(t), s(b)), Math.max(s(l), s(r)), Math.max(s(t), s(b))].map((v) => Math.max(0.01, Math.min(0.99, v)));
    const extra = {};
    if (Array.isArray(o?.grid)) extra.grid = [0, 1].map((i) => Math.round(num(o.grid[i], 1, 8, 1)));
    if (o?.arch) extra.arch = num(o.arch, 0, 0.4, 0);
    return [...at.map(r3), KINDS.includes(kind) ? kind : 'shaker', ...(Object.keys(extra).length ? [extra] : [])];
  }).filter(([l, t, r, b]) => r - l > 0.02 && b - t > 0.01);
  // Panels that overlap cannot be cut into one face
  face.panels = panels.filter(([l, t, r, b], i) => !panels.slice(0, i).some((q) => l < q[2] - 0.002 && r > q[0] + 0.002 && t < q[3] - 0.002 && b > q[1] + 0.002));
  face.lines = list(raw.face?.lines, 60).filter(Array.isArray).map((q) => [0, 1, 2, 3].map((i) => r3(s(q[i]))));
  face.boards = list(raw.face?.boards, 30).filter(Array.isArray).map((q) => [...[0, 1, 2, 3].map((i) => r3(s(q[i]))), num(q[4], 1, 40, 10), num(q[5], 0.2, 6, 1.4)]);
  for (const k of Object.keys(face)) if (!face[k].length) delete face[k];
  const size = (v, lo, hi, or) => { const n = Number(v); return num(n > 10 ? n / 100 : n, lo, hi, or); };
  const style = STYLES.includes(raw.style) ? raw.style : 'single';
  const url = /^https?:\/\/[^\s"'<>]+$/.test(raw.url) ? raw.url : '';
  return {
    id: text(raw.id, 40), name: text(raw.name, 60) || 'Door', brand: text(raw.brand, 40), shop: text(raw.shop, 40), price: text(raw.price, 24), url, style,
    width: size(raw.width, 0.45, 3.2, usualWidth(style)), height: size(raw.height, 1.7, 3, 2.03),
    face, kind: ['painted', 'gloss', 'wood', 'metal'].includes(raw.kind) ? raw.kind : 'painted', color: hex(raw.color, '#efebe3'),
    ...(['lever', 'knob', 'pull', 'long', 'flush', 'none'].includes(raw.handle) ? { handle: raw.handle } : {}),
    ...(hex(raw.handleColor) ? { handleColor: raw.handleColor } : {}), ...(raw.lock ? { lock: true } : {}),
  };
}

/** Hangs a real door in an opening of the house. What the opening is stays, as far as the door allows it. */
export function hangDoor(level, door, design) {
  const was = door.style || 'single';
  const pair = was === 'double' && family(design.style) === 'swing';
  door.design = design;
  door.style = pair ? 'double' : design.style;
  const swing = family(design.style) === 'swing';
  if (swing && door.style !== 'double' && door.width >= 0.755 && door.width <= 1) return;
  if (pair) return;
  const wish = [design.width, ...(swing || design.style === 'barn' ? [0.81, 0.76] : design.style === 'closet' ? [1.22] : [0.91, 0.76])];
  if (!(door.width > 1 && design.style === 'closet') || door.width > 2.5) wish.some((w) => setWidth(level, door, w));
}
