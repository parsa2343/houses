/** "Add a room": a home built up one room and one storey at a time, each with its real size and, if you like, its photos. */
import { roomNames, roomsOf, detectRooms } from '../geometry/rooms.js';
import { defaultFactor, fmt, parseLength } from '../utils/units.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { field, h, loadImage, readFile, select, toast } from './dom.js';

const NAMES = ['Living room', 'Kitchen', 'Dining room', 'Entrance hall', 'Hall', 'Bedroom', 'Primary bedroom', 'Bathroom', 'Powder room', 'Walk-in closet', 'Office', 'Laundry room', 'Stairs', 'Garage', 'Storage', 'Loft'];
const MOST = 12;

/** Pictures chosen from the device, small enough to send along. */
export async function takePhotos(files, have = 0) {
  const out = [];
  for (const f of files.filter((q) => q.type.startsWith('image/')).slice(0, MOST - have)) {
    try { const url = resizeImageToDataUrl(await loadImage(await readFile(f)), 1500, 0.88); out.push({ url, img: await loadImage(url) }); } catch { toast(`${f.name} could not be read. Use JPG, PNG or WebP.`); }
  }
  return out;
}
export const photoButton = (label, onfiles, cls = '') => h('label', { class: `btn ${cls}` }, label, h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) onfiles(f); } }));

export function initBuilder(store, app) {
  const fresh = () => ({ name: '', width: '', depth: '', next: null, over: null, side: 'right', line: 'start', join: 'door', storey: 'here', photos: [] });
  let draft = fresh();
  let open = false;
  const units = () => store.state.settings.units;
  const again = () => store.emit('selection');

  function add() {
    const u = units();
    const [width, depth] = [draft.width, draft.depth].map((v) => parseLength(v, defaultFactor(u)));
    if (![width, depth].every((v) => v >= 0.5 && v <= 30)) { toast(`Give a width and a depth, for example ${fmt(4.2, u)} and ${fmt(3.6, u)}.`); return; }
    const made = app.addRoom({ ...draft, name: draft.name.trim().slice(0, 40) || 'Room', width, depth });
    if (!made) return;
    if (draft.photos.length) app.matchRoom(made, draft.photos);
    draft = { ...fresh(), side: draft.side, line: draft.line, join: draft.join };
    open = true;
    again();
  }

  /** The form, for the bottom of the Room tab. `room`: the one chosen, which a new one then stands next to. */
  function form(room) {
    const floors = store.floors();
    const { level } = store.state;
    const rooms = roomsOf(store.state);
    const names = roomNames(rooms, store.state);
    const empty = !rooms.length;
    const many = floors.length > 1;
    const now = draft.storey === 'above' || draft.storey === 'below';
    if (!rooms.some((r) => r.id === draft.next) || (room && draft.near !== room.id)) draft.next = room?.id || rooms[0]?.id || null;
    draft.near = room?.id;
    if (!draft.over || !rooms.some((r) => r.id === draft.over)) draft.over = rooms[0]?.id || null;
    const set = (k) => (v) => { draft[k] = v; };
    const text = (k, label, holder, more = {}) => field(label, h('input', { type: 'text', value: draft[k], placeholder: holder, autocomplete: 'off', oninput: (e) => { draft[k] = e.target.value; }, ...more }));
    const list = Object.fromEntries(rooms.map((r) => [r.id, names.get(r.id)]));
    const storeys = { ...Object.fromEntries(floors.map((l, i) => [i === level ? 'here' : `l${i}`, l.name])), ...(!empty && level === floors.length - 1 && { above: 'New storey above' }), ...(!empty && level === 0 && { below: 'New storey below' }) };
    const body = [
      (many || !empty) && field('Storey', select(storeys, draft.storey, (v) => { if (/^l\d/.test(v)) { draft.storey = 'here'; draft.next = null; store.showLevel(+v.slice(1)); } else { draft.storey = v; again(); } })),
      h('datalist', { id: 'room-kinds' }, NAMES.map((n) => h('option', { value: n }))),
      text('name', 'Name', 'Kitchen', { list: 'room-kinds', maxlength: 40 }),
      h('div', { class: 'duo' }, text('width', 'Width', fmt(3.6, units())), text('depth', 'Depth', fmt(3, units()))),
      now ? field(draft.storey === 'above' ? 'Stands above' : 'Lies below', select(list, draft.over, set('over')))
        : !empty && [field('Next to', select(list, draft.next, set('next'))),
          h('div', { class: 'duo' }, field('On its', select({ right: 'Right', left: 'Left', top: 'Top, as on the plan', bottom: 'Bottom, as on the plan' }, draft.side, (v) => { draft.side = v; again(); })),
            field('Lined up with its', select(/left|right/.test(draft.side) ? { start: 'Top edge', middle: 'Middle', end: 'Bottom edge' } : { start: 'Left edge', middle: 'Middle', end: 'Right edge' }, draft.line, set('line')))),
          field('Between them', select({ door: 'A wall with a door', open: 'Open, no wall', wall: 'A closed wall' }, draft.join, set('join')))],
      draft.photos.length > 0 && h('div', { class: 'photo-strip' }, draft.photos.map((p, i) => h('button', { type: 'button', 'aria-label': `Remove photo ${i + 1}`, title: 'Remove', onclick: () => { draft.photos.splice(i, 1); again(); } }, h('img', { src: p.url, alt: '' })))),
      h('p', { class: 'note' }, 'With photos of the room, Claude furnishes it to look like them: doors, windows, furniture and colours.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: add }, 'Add room'), photoButton(draft.photos.length ? 'More photos' : 'Add its photos', async (f) => { draft.photos.push(...await takePhotos(f, draft.photos.length)); again(); })),
    ];
    return h('details', { class: 'sec builder', open: open || empty, ontoggle: (e) => { open = e.target.open; } }, h('summary', {}, empty ? 'The first room' : 'Add a room'), h('div', { class: 'builder-body' }, body.flat().filter(Boolean)));
  }
  return { form, show() { open = true; } };
}

/** The room of another storey, to put a new one above or below it. */
export const cornerOf = (level, id) => { const r = detectRooms(level.walls).find((q) => q.id === id); return r ? { x: r.bounds.minX, y: r.bounds.minY } : null; };
