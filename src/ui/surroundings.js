/** What is around the home: house or apartment, pictures of the view, and the balcony as they show it. */
import { applyBalconies, applyWindows, cutsPrompt, joinPlaces, placePrompt, readCuts, readPlace, SIDES } from '../cv/place.js';
import { detectRooms } from '../geometry/rooms.js';
import { sideOf, wayOut } from '../geometry/outer.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { MODELS, newItem } from '../furniture/catalog.js';
import { claudeSample } from '../platform.js';
import { hasOutside } from '../scene/outside.js';
import { getAsset, putAsset } from '../state/assets.js';
import { genId } from '../state/store.js';
import { field, h, loadImage, readFile, select, toast } from './dom.js';
import { track } from './progress.js';
import { numberedSheets } from './sheets.js';

export const MOST_VIEWS = 8;
const A_LOOK = 12; // pictures Claude sees in one go
const LOOKS = { front: 'Front (bottom of the plan)', back: 'Back (top of the plan)', left: 'Left', right: 'Right', all: 'All around' };
const PIECES = { chair: 'metal-chair', armchair: 'armchair', 'side-table': 'side-table', 'round-table': 'round-table', bench: 'bench', plant: 'plant' };
const make = (k) => (PIECES[k] && MODELS.has(PIECES[k]) ? newItem(PIECES[k]) : null);

/** A picture file, small enough to be kept with the home. */
export async function viewPicture(file) {
  const url = resizeImageToDataUrl(await loadImage(await readFile(file)), 2200, 0.8);
  return { url, img: await loadImage(url) };
}
/** Keeps a picture with the home; the returned view goes into settings.views (what hangs outside) or settings.shots (as it was given). */
export const keepView = (p, v = {}) => ({ id: putAsset(genId('view'), p.url), side: 'all', cut: true, ...v });
export const keepShot = (p) => ({ id: putAsset(genId('view'), p.url) });
/** The side for the next picture when nothing tells it. */
const freeSide = (views) => (views.length ? SIDES.find((k) => !views.some((v) => v.side === k)) || 'all' : 'all');

/** Asks Claude about the surroundings. `pictures`: [{ img }], the first `views` of them given as the view. */
export async function readSurroundings(sample, { levels, pictures, views, signal, most = 6, ...known }) {
  const sets = [];
  for (let i = 0; i < pictures.length; i += A_LOOK) sets.push(i);
  const answers = await Promise.all(sets.map(async (from) => {
    const some = pictures.slice(from, from + A_LOOK);
    try {
      const images = await numberedSheets(some.map((p, i) => ({ n: i + 1, img: p.img })), most);
      return { from, place: readPlace(await sample.json(placePrompt(levels, { count: some.length, views: Math.max(0, Math.min(some.length, views - from)), ...known }), { images, modelTier: 'complex', signal }), some.length) };
    } catch (e) { if (signal?.aborted || sets.length === 1) throw e; return { e }; }
  }));
  const good = answers.filter((a) => a.place);
  if (!good.length) throw answers[0].e;
  const place = joinPlaces(good);
  place.cuts = await cutViews(sample, place.views, pictures, levels, { signal, most, given: views });
  return place;
}

/** The part of a picture that holds the view, its upright bars painted over with what stands beside them. */
function cut(img, [x0, y0, x1, y1], bars = []) {
  const [w, t] = [img.width, img.height];
  const [X, Y] = [Math.round(x0 * w), Math.round(y0 * t)];
  const [cw, ch] = [Math.max(1, Math.round((x1 - x0) * w)), Math.max(1, Math.round((y1 - y0) * t))];
  const c = h('canvas', { width: cw, height: ch });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, X, Y, cw, ch, 0, 0, cw, ch);
  for (const [p, q] of bars) {
    const a = Math.round((p - 0.004) * w) - X;
    const b = Math.round((q + 0.004) * w) - X;
    const n = b - a;
    if (b < 1 || a > cw - 1 || n > cw * 0.3) continue;
    const from = Math.max(0, a);
    const to = Math.min(cw, b);
    const d = g.getImageData(0, 0, cw, ch);
    for (let y = 0; y < ch; y++) for (let x = from; x < to; x++) {
      const [l, r] = [2 * a - x - 1, 2 * b - x];
      const k = l < 0 ? 1 : r >= cw ? 0 : (x - a + 0.5) / n;
      for (let i = 0; i < 3; i++) d.data[(y * cw + x) * 4 + i] = d.data[(y * cw + Math.max(0, l)) * 4 + i] * (1 - k) + d.data[(y * cw + Math.min(cw - 1, r)) * 4 + i] * k;
    }
    g.putImageData(d, 0, 0);
  }
  return c;
}

const RAD = Math.PI / 180;
/** The sides of the home that have glass, widest first. */
function glassSides(levels) {
  const sum = new Map();
  for (const l of levels) { const rooms = detectRooms(l.walls); for (const o of [...(l.windows || []), ...l.doors.filter((d) => d.balcony || ['patio', 'french'].includes(d.style))]) { const w = wayOut(o, l.walls, rooms); if (w) sum.set(sideOf(w), (sum.get(sideOf(w)) || 0) + o.width * (o.balcony ? 2 : 1)); } }
  return [...sum].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

/** The best look out on every side, cut out of the pictures and checked once more: [{ url, side, horizon, fov, from }]. */
async function cutViews(sample, found, pictures, levels, { signal, most, given }) {
  const size = (v) => { const { img } = pictures[v.picture - 1]; return [(v.crop[2] - v.crop[0]) * img.width, (v.crop[3] - v.crop[1]) * img.height]; };
  const worth = (v) => { const [w, t] = size(v); return w * Math.min(t, w) * (v.picture <= given ? 2 : 1); };
  const sides = glassSides(levels);
  const all = found.filter((v) => size(v)[0] >= 90 && size(v)[1] >= 70).sort((a, b) => worth(b) - worth(a));
  for (const v of all) if (v.side === 'all' && v.fov < 200) { const k = sides.find((q) => !all.some((o) => o.side === q)); if (k) v.side = k; }
  const list = [];
  // Two for each side go to the check; the better one that passes is used
  for (const v of all) if (list.filter((q) => q.side === v.side).length < 2 && list.length < 10) list.push(v);
  if (!list.length) return [];
  const cuts = list.map((v) => {
    const { img } = pictures[v.picture - 1];
    const [x0, y0, x1, y1] = v.crop;
    const [dx, dy] = [(x1 - x0) * 0.02, (y1 - y0) * 0.025]; // percentages are never exact, so a little is left off all around
    return piece(img, [x0 && x0 + dx, y0 && y0 + dy, x1 < 1 ? x1 - dx : 1, y1 < 1 ? y1 - dy : 1], v.bars, { side: v.side, horizon: v.horizon, fov: v.fov || (img.width / img.height > 2.2 ? Math.min(360, (48 * img.width) / img.height) : img.width > img.height ? 80 : 58), from: v.picture });
  });
  let seen = new Map();
  try { seen = readCuts(await sample.json(cutsPrompt(cuts.length), { images: await numberedSheets(cuts.map((c, i) => ({ n: i + 1, img: c.canvas })), most), modelTier: 'complex', signal }), cuts.length); } catch (e) { if (signal?.aborted) throw e; console.warn('View check:', e?.code || '', e?.message); }
  const out = [];
  cuts.forEach((c, i) => {
    const q = seen.get(i + 1);
    if (q?.drop || out.some((o) => o.side === c.side)) return;
    const done = q ? piece(c.canvas, q.crop, q.bars, { ...c, horizon: Number.isFinite(q.horizon) ? q.horizon : c.horizon }) : c;
    if (done.canvas.width >= 80 && done.canvas.height >= 50) out.push({ url: done.canvas.toDataURL('image/jpeg', 0.86), side: done.side, horizon: done.horizon, fov: done.fov, from: done.from });
  });
  return out;
}
/** A part of a picture, with eye level and how wide it looks told for that part. */
function piece(img, crop, bars, { side, horizon, fov, from }) {
  const part = crop[2] - crop[0];
  return { canvas: cut(img, crop, bars), side, from, horizon: (horizon - crop[1]) / (crop[3] - crop[1]), fov: fov > 110 ? fov * part : (2 * Math.atan(Math.tan((fov * RAD) / 2) * part)) / RAD };
}

/** Puts an answer into a home. Returns the settings it gives and the rooms whose balcony was made like the pictures. */
export function useSurroundings(levels, place) {
  const windows = applyWindows(levels, place.windows);
  const rooms = applyBalconies(levels, place.balconies, genId, make);
  return { rooms, windows, views: place.cuts.map(({ url, side, horizon, fov }) => keepView({ url }, { side, horizon, fov })), scenery: place.scenery };
}

export function surroundings(store, { setting, render }) {
  const st = store.state.settings;
  const views = () => store.state.settings.views || [];
  const shots = () => store.state.settings.shots || [];
  const set = (i, patch) => setting({ views: views().map((v, k) => (k === i ? { ...v, ...patch } : v)) });
  const flat = st.kind === 'apartment';

  async function add(files) {
    const room = MOST_VIEWS - shots().length;
    if (files.length > room) toast(`Up to ${MOST_VIEWS} pictures can be kept.`);
    const got = await Promise.all(files.slice(0, room).map(viewPicture));
    if (!got.length) return;
    const kept = got.map(keepShot);
    setting({ shots: [...shots(), ...kept] });
    render();
    if (await claudeSample()) { await match(); return; }
    // Nobody to cut the view out of them, so they hang as they are
    const next = [...views()];
    for (const { id } of kept) if (next.length < 5) next.push({ id, side: freeSide(next), cut: true });
    setting({ views: next });
    render();
    toast('Claude cannot be reached from this page, so the pictures hang outside as they are. Choose the side each one is on, and use ones that show only the view.', 7000);
  }

  /** The pictures placed on their sides, and the balcony in them built. */
  async function match() {
    const sample = await claudeSample();
    if (!sample) { toast('Claude cannot be reached from this page, so choose the sides yourself.'); return; }
    const bar = track('Matching the windows, the balcony and the view');
    bar.step('Looking at your pictures', 0.9, 70);
    try {
      const mine = shots();
      const pictures = await Promise.all(mine.map(async (v) => { const url = getAsset(v.id); return { url, img: await loadImage(url) }; }));
      const limits = await sample.limits().catch(() => ({}));
      const place = await readSurroundings(sample, { levels: store.floors(), pictures, views: pictures.length, kind: store.state.settings.kind, most: limits?.images?.maxCount || 6 });
      if (!mine.every((v) => shots().some((q) => q.id === v.id))) { toast('The home changed in the meantime, so the pictures were not matched.'); return; }
      store.pushHistory();
      const { state } = store;
      const levels = store.floors().map((l) => ({ ...l, doors: [...l.doors], windows: [...(l.windows || [])], furniture: [...l.furniture] }));
      const made = useSurroundings(levels, place);
      const { rooms } = made;
      levels.forEach(({ doors, windows, furniture }, i) => { if (state.levels.length && i !== state.level) Object.assign(state.levels[i], { doors, windows, furniture }); else Object.assign(state, { doors, windows, furniture }); });
      Object.assign(state.settings, { ...(made.views.length ? { views: made.views } : {}), ...(made.scenery ? { scenery: made.scenery } : {}), kind: state.settings.kind || place.kind, floor: state.settings.floor || place.floor, ...(rooms.length ? { outside: true } : {}) });
      store.emit('geometry');
      render();
      const say = [made.views.length ? `The view hangs ${made.views.length === 1 ? 'on the side it was seen on' : `on ${made.views.length} sides`}${made.scenery ? ', and the rest around it is built like it' : ''}.` : made.scenery ? 'The surroundings are built like the pictures; no window shows enough of the view to hang it outside.' : 'The pictures show too little of the outside.',
        rooms.length ? `The balcony of the ${rooms.join(' and ').toLowerCase()} looks like your pictures.` : '', made.windows ? `${made.windows} ${made.windows === 1 ? 'window has' : 'windows have'} the height seen in them.` : ''];
      toast(say.filter(Boolean).join(' '), 8000);
    } catch (e) {
      console.warn('Surroundings:', e?.code || '', e?.message);
      toast(e?.code === 'usage_limit' ? 'Your Claude usage limit is reached. The pictures are kept; match them later.' : 'Claude could not match the pictures. They are kept, so you can try again.', 6000);
    } finally { bar.done(); }
  }

  const range = (label, value, min, max, show, done) => { const out = h('output', {}, show(value)); return h('label', { class: 'field' }, h('span', { class: 'row' }, label, out), h('input', { type: 'range', min, max, step: 1, value, oninput: (e) => { out.textContent = show(+e.target.value); }, onchange: (e) => done(+e.target.value) })); };
  return h('section', { class: 'sec' }, h('h3', {}, 'House or apartment, and the view'),
    h('div', { class: 'duo' },
      field('This home is', select({ house: 'A house', apartment: 'An apartment' }, flat ? 'apartment' : 'house', (v) => { setting({ kind: v, outside: v === 'apartment' ? true : st.outside }); render(); })),
      flat && field('On floor', h('input', { type: 'number', min: 1, max: 80, value: st.floor || 3, onchange: (e) => setting({ floor: Math.max(1, Math.min(80, Math.round(+e.target.value) || 3)) }) }))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: hasOutside(store.state), onchange: (e) => setting({ outside: e.target.checked }) }), flat ? 'Show the building, its balconies and the street' : 'Show the outside, with a garden'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.outlook !== false, onchange: (e) => setting({ outlook: e.target.checked ? null : false }) }), 'Show the view through the windows'),
    h('p', { class: 'note' }, 'Add photos of any rooms with windows, of the balcony or of the view. The view is cut out of each window and stands outside on that side, and the buildings, trees and sky around it follow it. Windows get the height they have in the photos, and the balcony its railing, floor and furniture.'),
    shots().length > 0 && h('div', { class: 'photo-strip big' }, shots().map((v, i) => h('button', { type: 'button', 'aria-label': `Remove picture ${i + 1}`, title: 'Remove', onclick: () => { setting({ shots: shots().filter((_, k) => k !== i) }); render(); } }, h('img', { src: getAsset(v.id) || '', alt: '' }), h('span', { class: 'tick' }, '×')))),
    views().length > 0 && h('p', { class: 'note' }, 'What hangs outside:'),
    ...views().map((v, i) => h('div', { class: 'view-row' }, h('img', { src: getAsset(v.id) || '', alt: `View ${i + 1}` }),
      h('div', {}, field('Seen towards', select(LOOKS, v.side, (k) => { set(i, { side: k }); render(); })),
        range('Eye level', Math.round((1 - (v.horizon ?? 0.45)) * 100), 0, 100, (n) => `${n}% up`, (n) => set(i, { horizon: 1 - n / 100 })),
        h('button', { type: 'button', class: 'btn small', onclick: () => { setting({ views: views().filter((_, k) => k !== i) }); render(); } }, 'Remove')))),
    h('div', { class: 'actions' },
      shots().length < MOST_VIEWS && h('label', { class: 'btn' }, shots().length ? 'Add more photos' : 'Add photos', h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: async (e) => { const f = [...e.target.files].filter((q) => q.type.startsWith('image/')); e.target.value = ''; if (f.length) try { await add(f); } catch { toast('That picture could not be read. Use JPG, PNG or WebP.'); } } })),
      shots().length > 0 && h('button', { type: 'button', class: 'btn', onclick: () => match() }, 'Match them again')));
}
