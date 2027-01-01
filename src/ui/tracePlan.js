/** Reads floor plan pictures with Claude: the plan with rulers goes out, its trace is drawn back over it and checked once more. */
import { addRows, readTrace, retracePrompt, scaleOf, snapTrace, stackTraced, toStoreys, tracePrompt } from '../cv/planTrace.js';
import { greyOf } from '../cv/wallDetector.js';
import { h } from './dom.js';
import { stopsAll } from './matchRooms.js';

const RIM = 46; // room for the rulers
const COLORS = ['#e6550d', '#3182bd', '#31a354', '#756bb1', '#d6a400', '#c51b8a', '#1b9e9e', '#8c564b'];

/** The plan with rulers and a faint grid in thousandths of its longer side; with `trace`, what was read from it on top. */
function sheet(img, trace = null) {
  const [W, H] = [img.naturalWidth || img.width, img.naturalHeight || img.height];
  const k = Math.min(1, 1450 / Math.max(W, H), 1450 / Math.max(W, H)) * (Math.max(W, H) < 900 ? 1450 / Math.max(W, H) : 1);
  const [w, d] = [Math.round(W * k), Math.round(H * k)];
  const u = Math.max(w, d) / 1000;
  const c = h('canvas', { width: w + RIM, height: d + RIM });
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.globalAlpha = trace ? 0.45 : 1;
  g.drawImage(img, RIM, RIM, w, d);
  g.globalAlpha = 1;
  g.font = '600 15px sans-serif';
  g.textBaseline = 'middle';
  for (const [long, across] of [[w, false], [d, true]]) for (let v = 0; v * u <= long + 1; v += 50) {
    const p = RIM + v * u;
    g.strokeStyle = v % 100 ? 'rgba(255,0,140,0.16)' : 'rgba(255,0,140,0.34)';
    g.lineWidth = 1;
    g.beginPath();
    if (across) { g.moveTo(RIM - 8, p); g.lineTo(c.width, p); } else { g.moveTo(p, RIM - 8); g.lineTo(p, c.height); }
    g.stroke();
    g.fillStyle = '#b0005f';
    g.textAlign = across ? 'right' : 'center';
    if (across) g.fillText(String(v), RIM - 9, Math.max(RIM, p)); else g.fillText(String(v), Math.max(p, RIM + 4), RIM - 18);
  }
  if (!trace) return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
  const X = (v) => RIM + v * u;
  const line = (a, b, color, width) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(X(a.x), X(a.y)); g.lineTo(X(b.x), X(b.y)); g.stroke(); };
  for (const s of trace.storeys) {
    s.rooms.forEach((r, i) => { g.fillStyle = `${COLORS[i % COLORS.length]}55`; for (const q of r.rects) g.fillRect(X(q.x0), X(q.y0), (q.x1 - q.x0) * u, (q.y1 - q.y0) * u); });
    for (const b of s.balconies) { g.fillStyle = 'rgba(0,160,60,0.25)'; g.fillRect(X(b.rect.x0), X(b.rect.y0), (b.rect.x1 - b.rect.x0) * u, (b.rect.y1 - b.rect.y0) * u); }
    for (const q of s.solids) { g.strokeStyle = '#d00000'; g.lineWidth = 2; g.strokeRect(X(q.x0), X(q.y0), (q.x1 - q.x0) * u, (q.y1 - q.y0) * u); line({ x: q.x0, y: q.y0 }, { x: q.x1, y: q.y1 }, '#d00000', 2); line({ x: q.x1, y: q.y0 }, { x: q.x0, y: q.y1 }, '#d00000', 2); }
    for (const q of s.windows) line(q.a, q.b, '#1f6fe0', 6);
    for (const q of s.doors) {
      line(q.a, q.b, '#8a3d00', 6);
      if (q.to) line({ x: (q.a.x + q.b.x) / 2, y: (q.a.y + q.b.y) / 2 }, q.to, '#8a3d00', 2);
      const p = q.hinge === 'b' ? q.b : q.a;
      g.fillStyle = '#8a3d00'; g.beginPath(); g.arc(X(p.x), X(p.y), 8, 0, 7); g.fill();
    }
    g.setLineDash([6, 4]);
    g.font = '11px sans-serif';
    g.textAlign = 'left';
    for (const f of s.furniture) { g.strokeStyle = '#444'; g.lineWidth = 1.2; g.strokeRect(X(f.box.x0), X(f.box.y0), (f.box.x1 - f.box.x0) * u, (f.box.y1 - f.box.y0) * u); g.fillStyle = '#222'; g.fillText(`${f.model} ${f.rot || 0}`, X(f.box.x0) + 2, X(f.box.y0) + 8); }
    g.setLineDash([]);
    g.font = 'bold 17px sans-serif';
    g.textAlign = 'center';
    for (const r of s.rooms) { const q = r.rects[0]; g.lineWidth = 4; g.strokeStyle = '#fff'; g.strokeText(r.name, X((q.x0 + q.x1) / 2), X((q.y0 + q.y1) / 2)); g.fillStyle = '#000'; g.fillText(r.name, X((q.x0 + q.x1) / 2), X((q.y0 + q.y1) / 2)); }
  }
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
}

/**
 * plans: [{ img }]. Returns { storeys, why } for houseFrom, storeys from the lowest up, or null when nothing could be read.
 * why: what the scale comes from: listing, printed, area or objects.
 */
export async function tracePlans(sample, plans, { notes, table, facts, most, signal, onstage = () => {} }) {
  const all = [];
  let why = null;
  for (const [n, { img }] of plans.entries()) {
    const which = plans.length > 1 ? ` ${n + 1} of ${plans.length}` : '';
    onstage(`Tracing floor plan${which}`, n / plans.length);
    const grey = greyOf(img, 1600);
    let trace = null;
    let answer = null;
    for (let go = 0; go < 2 && !trace; go++) {
      try {
        answer = await sample.json(tracePrompt({ notes, table, facts }), { images: [await sheet(img)], modelTier: 'complex', signal });
        trace = readTrace(answer);
      } catch (e) { if (signal?.aborted) return null; if (stopsAll(e)) throw e; console.warn('Tracing:', e?.code || '', e?.message); }
      if (signal?.aborted) return null;
    }
    if (!trace) continue;
    snapTrace(trace, grey);
    if (most > 1) try {
      onstage(`Checking the walls and doors of plan${which || ' once more'}`, (n + 0.6) / plans.length);
      const better = readTrace(await sample.json(retracePrompt(answer?.storeys ? answer : answer?.data ?? answer), { images: [await sheet(img), await sheet(img, trace)], modelTier: 'complex', signal }));
      const count = (t) => t.storeys.reduce((k, s) => k + s.rooms.length, 0);
      if (better && count(better) >= count(trace) * 0.7) trace = snapTrace(better, grey);
    } catch (e) { if (signal?.aborted) return null; console.warn('Checking the trace:', e?.code || '', e?.message); }
    if (signal?.aborted) return null;
    const scale = scaleOf(addRows(trace, table), table);
    why ??= scale.why;
    all.push(...toStoreys(trace, scale.cm));
  }
  return all.length ? { storeys: stackTraced(all), why } : null;
}
