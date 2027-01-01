/** What is around the home: house or apartment, pictures of the view, and the balcony as they show it. */
import { applyBalconies, placePrompt, readPlace, SIDES } from '../cv/place.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { MODELS, newItem } from '../furniture/catalog.js';
import { claudeSample } from '../platform.js';
import { hasOutside } from '../scene/outside.js';
import { getAsset, putAsset } from '../state/assets.js';
import { genId } from '../state/store.js';
import { field, h, loadImage, readFile, select, toast } from './dom.js';
import { track } from './progress.js';
import { numberedSheets } from './sheets.js';

export const MOST_VIEWS = 6;
const LOOKS = { front: 'Front (bottom of the plan)', back: 'Back (top of the plan)', left: 'Left', right: 'Right', all: 'All around' };
const PIECES = { chair: 'metal-chair', armchair: 'armchair', 'side-table': 'side-table', 'round-table': 'round-table', bench: 'bench', plant: 'plant' };
const make = (k) => (PIECES[k] && MODELS.has(PIECES[k]) ? newItem(PIECES[k]) : null);

/** A picture file, small enough to be kept with the home. */
export async function viewPicture(file) {
  const url = resizeImageToDataUrl(await loadImage(await readFile(file)), 2560, 0.82);
  return { url, img: await loadImage(url) };
}
/** Keeps a picture with the home; the returned view goes into settings.views. */
export const keepView = (p, v = {}) => ({ id: putAsset(genId('view'), p.url), side: 'all', ...v });
/** The side for the next picture when nothing tells it. */
const freeSide = (views) => (views.length ? SIDES.find((k) => !views.some((v) => v.side === k)) || 'all' : 'all');

/** Asks Claude about the surroundings. `pictures`: [{ img }], the first `views` of them given as the view. */
export async function readSurroundings(sample, { levels, pictures, views, signal, most = 6, ...known }) {
  const images = await numberedSheets(pictures.map((p, i) => ({ n: i + 1, img: p.img })), most);
  return readPlace(await sample.json(placePrompt(levels, { count: pictures.length, views, ...known }), { images, modelTier: 'complex', signal }), pictures.length);
}

/** Puts an answer into a home. Returns the settings it gives and the rooms whose balcony was made like the pictures. */
export function useSurroundings(levels, place, pictures) {
  const rooms = applyBalconies(levels, place.balconies, genId, make);
  const views = place.views.slice(0, MOST_VIEWS).map(({ picture, side, crop, horizon, fov }) => keepView(pictures[picture - 1], { side, crop, horizon, ...(fov ? { fov } : {}) }));
  return { rooms, views };
}

export function surroundings(store, { setting, render }) {
  const st = store.state.settings;
  const views = () => store.state.settings.views || [];
  const set = (i, patch) => setting({ views: views().map((v, k) => (k === i ? { ...v, ...patch } : v)) });
  const flat = st.kind === 'apartment';

  async function add(files) {
    const room = MOST_VIEWS - views().length;
    if (files.length > room) toast(`Up to ${MOST_VIEWS} pictures of the view can be kept.`);
    const got = await Promise.all(files.slice(0, room).map(viewPicture));
    if (!got.length) return;
    const next = [...views()];
    for (const p of got) next.push(keepView(p, { side: freeSide(next) }));
    setting({ views: next });
    await match(true);
  }

  /** The pictures placed on their sides, and the balcony in them built. */
  async function match(quiet = false) {
    const sample = await claudeSample();
    if (!sample) { toast(quiet ? 'The pictures show outside your windows. Choose the side each one is on.' : 'Claude cannot be reached from this page, so choose the sides yourself.'); return; }
    const bar = track('Matching the balcony and the view');
    bar.step('Looking at your pictures', 0.9, 40);
    try {
      const mine = views();
      const pictures = await Promise.all(mine.map(async (v) => { const url = getAsset(v.id); return { url, img: await loadImage(url) }; }));
      const limits = await sample.limits().catch(() => ({}));
      const place = await readSurroundings(sample, { levels: store.floors(), pictures, views: pictures.length, kind: store.state.settings.kind, most: limits?.images?.maxCount || 6 });
      if (!mine.every((v) => views().some((q) => q.id === v.id))) { toast('The home changed in the meantime, so the pictures were not matched.'); return; }
      store.pushHistory();
      const { state } = store;
      const levels = store.floors().map((l) => ({ ...l, doors: [...l.doors], windows: [...(l.windows || [])], furniture: [...l.furniture] }));
      const rooms = applyBalconies(levels, place.balconies, genId, make);
      levels.forEach(({ doors, windows, furniture }, i) => { if (state.levels.length && i !== state.level) Object.assign(state.levels[i], { doors, windows, furniture }); else Object.assign(state, { doors, windows, furniture }); });
      const sided = mine.map((v, i) => { const q = place.views.find((p) => p.picture === i + 1); return q ? { id: v.id, side: q.side, crop: q.crop, horizon: q.horizon, ...(q.fov ? { fov: q.fov } : {}) } : null; });
      Object.assign(state.settings, { views: sided.some(Boolean) ? sided.filter(Boolean) : mine, kind: state.settings.kind || place.kind, floor: state.settings.floor || place.floor, ...(rooms.length ? { outside: true } : {}) });
      store.emit('geometry');
      render();
      const out = sided.filter((v) => !v).length;
      toast(`${rooms.length ? `The balcony of the ${rooms.join(' and ').toLowerCase()} now looks like your pictures. ` : 'No balcony was found in the pictures that fits this plan. '}${sided.some(Boolean) ? 'The view is in place.' : ''}${out && sided.some(Boolean) ? ` ${out} ${out === 1 ? 'picture shows' : 'pictures show'} too little of the outside and ${out === 1 ? 'was' : 'were'} left out.` : ''}`, 7000);
    } catch (e) {
      console.warn('Surroundings:', e?.code || '', e?.message);
      toast(e?.code === 'usage_limit' ? 'Your Claude usage limit is reached. The pictures are in place; match the balcony later.' : 'Claude could not match the pictures. They still show outside; choose their sides here.', 6000);
    } finally { bar.done(); }
  }

  const range = (label, value, min, max, show, done) => { const out = h('output', {}, show(value)); return h('label', { class: 'field' }, h('span', { class: 'row' }, label, out), h('input', { type: 'range', min, max, step: 1, value, oninput: (e) => { out.textContent = show(+e.target.value); }, onchange: (e) => done(+e.target.value) })); };
  return h('section', { class: 'sec' }, h('h3', {}, 'House or apartment, and the view'),
    h('div', { class: 'duo' },
      field('This home is', select({ house: 'A house', apartment: 'An apartment' }, flat ? 'apartment' : 'house', (v) => { setting({ kind: v, outside: v === 'apartment' ? true : st.outside }); render(); })),
      flat && field('On floor', h('input', { type: 'number', min: 1, max: 80, value: st.floor || 3, onchange: (e) => setting({ floor: Math.max(1, Math.min(80, Math.round(+e.target.value) || 3)) }) }))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: hasOutside(store.state), onchange: (e) => setting({ outside: e.target.checked }) }), flat ? 'Show the building, its balconies and the street' : 'Show the outside, with a garden'),
    h('p', { class: 'note' }, `Pictures of the view stand outside your windows${flat ? ' and around the balcony' : ', in place of the street and the trees'}. A balcony in them is built like it: its railing, floor, size and furniture. They are saved with the home.`),
    ...views().map((v, i) => h('div', { class: 'view-row' }, h('img', { src: getAsset(v.id) || '', alt: `View ${i + 1}` }),
      h('div', {}, field('Seen towards', select(LOOKS, v.side, (k) => { set(i, { side: k }); render(); })),
        range('Eye level', Math.round((1 - (v.horizon ?? 0.45)) * 100), 0, 100, (n) => `${n}% up`, (n) => set(i, { horizon: 1 - n / 100 })),
        h('button', { type: 'button', class: 'btn small', onclick: () => { setting({ views: views().filter((_, k) => k !== i) }); render(); } }, 'Remove')))),
    h('div', { class: 'actions' },
      views().length < MOST_VIEWS && h('label', { class: 'btn' }, views().length ? 'Add more pictures' : 'Add pictures of the view or balcony', h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: async (e) => { const f = [...e.target.files].filter((q) => q.type.startsWith('image/')); e.target.value = ''; if (f.length) try { await add(f); } catch { toast('That picture could not be read. Use JPG, PNG or WebP.'); } } })),
      views().length > 0 && h('button', { type: 'button', class: 'btn', onclick: () => match() }, 'Match the balcony again')));
}
