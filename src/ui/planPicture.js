/** A labelled drawing of every storey of a house, side by side, for Claude to compare with the pictures. */
import { openingOf } from '../furniture/stairs.js';
import { h } from './dom.js';

export function planPicture(house) {
  const { levels, work } = house;
  const pts = levels.flatMap((l) => l.walls.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]));
  const [x0, x1, y0, y1] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  const [gap, head] = [1.2, 1.1];
  const cols = levels.length > 3 ? Math.ceil(levels.length / 2) : levels.length;
  const rows = Math.ceil(levels.length / cols);
  const [cw, ch] = [x1 - x0 + gap, y1 - y0 + gap + head];
  const k = Math.min(1600 / (cw * cols), 1400 / (ch * rows));
  const c = h('canvas', { width: Math.round(cw * cols * k), height: Math.round(ch * rows * k) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  const size = Math.max(13, Math.min(20, k * 0.24));
  levels.forEach((l, i) => {
    const at = (x, y) => [((i % cols) * cw + gap / 2 + x - x0) * k, (Math.floor(i / cols) * ch + head + y - y0) * k];
    const line = (a, b, width, color, dash = []) => { g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.beginPath(); g.moveTo(...at(...a)); g.lineTo(...at(...b)); g.stroke(); g.setLineDash([]); };
    const say = (s, x, y, px = size, color = '#111') => { g.font = `bold ${px}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = g.measureText(s).width + 6; const [u, v] = at(x, y); g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(u - w / 2, v - px * 0.6, w, px * 1.2); g.fillStyle = color; g.fillText(s, u, v); };
    const part = (w, o) => { const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); const [ux, uy] = [(w.x2 - w.x1) / len, (w.y2 - w.y1) / len]; const m = o.t * len; return [m - o.width / 2, m + o.width / 2].map((u) => [w.x1 + ux * u, w.y1 + uy * u]); };
    for (const w of l.walls) line([w.x1, w.y1], [w.x2, w.y2], Math.max(4, w.thickness * k), '#222');
    const by = new Map(l.walls.map((w) => [w.id, w]));
    for (const d of l.doors) {
      const [a, b] = part(by.get(d.wallId), d);
      line(a, b, Math.max(6, 0.24 * k), '#fff');
      if (d.style === 'open') line(a, b, 1.5, '#888', [6, 6]); else line(a, b, 4, ['french', 'patio'].includes(d.style) ? '#0aa' : '#b5651d', d.style === 'passage' ? [4, 6] : []);
    }
    for (const w of l.windows) { const [a, b] = part(by.get(w.wallId), w); line(a, b, Math.max(5, 0.2 * k), '#3a8fe0'); }
    // Stairs up from this storey, and those that arrive from the one below
    for (const [s, up] of work[i].stairs.map((q) => [q, l.furniture.includes(q)])) {
      for (const e of openingOf(s)) line([e.a.x, e.a.y], [e.b.x, e.b.y], 2, up ? '#c2185b' : '#7b1fa2', up ? [] : [5, 4]);
    }
    if (work[i].stairs.length) { const s = work[i].stairs[0]; const ups = work[i].stairs.some((q) => l.furniture.includes(q)); const downs = work[i].stairs.some((q) => !l.furniture.includes(q)); say(`Stairs ${ups && downs ? 'up and down' : ups ? 'up' : 'down'}`, s.x, s.y, size * 0.9, '#c2185b'); }
    for (const r of work[i].rooms) { const m = l.roomMeta.find((q) => q.name === r.name); if (m) { say(r.name, m.x, m.y - (size / k) * 0.7); say(`${Math.round((r.x1 - r.x0) * 100)} x ${Math.round((r.y1 - r.y0) * 100)}`, m.x, m.y + (size / k) * 0.7, size * 0.85, '#555'); } }
    say(l.name, (x0 + x1) / 2, y0 - 0.75, size * 1.3);
    say('street side', (x0 + x1) / 2, y1 + 0.35, size * 0.85, '#777');
  });
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
export const PLAN_KEY = 'Black: walls. Dashed grey: no wall. Brown: doors. Turquoise: glass doors. Blue: windows. Pink: stairs up. Dashed purple: stairs from below.';
