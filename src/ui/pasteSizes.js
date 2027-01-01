/** "Paste room sizes": the list as copied from a listing, its rooms paired with those of the open home, and applied. */
import { matchRows, readPasted } from '../cv/pasteSizes.js';
import { roomNames, roomsOf } from '../geometry/rooms.js';
import { fmtDims } from '../utils/units.js';
import { h, select } from './dom.js';

export const SAMPLE = 'Living room\n12 ft ,6 in x 14 ft\nKitchen\n9 ft x 10 ft ,2 in';

export function initPasteSizes(store) {
  const dlg = h('dialog', { id: 'sizes-dialog', 'aria-labelledby': 'sizes-title' });
  const list = h('div', { class: 'size-rows' });
  const go = h('button', { type: 'button', class: 'btn primary', onclick: () => (finished ? dlg.close() : apply()) }, 'Set these sizes');
  let finished = false;
  const box = h('textarea', { rows: 7, placeholder: SAMPLE, 'aria-label': 'Room sizes', oninput: () => { chosen = null; paint(); } });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'sizes-title' }, 'Paste room sizes'), h('button', { type: 'button', class: 'btn small', onclick: () => dlg.close() }, 'Close')),
    h('div', { class: 'dlg-body' }, h('p', { class: 'note' }, 'Copy the list of rooms from the listing and paste it here. Feet and inches, metres and centimetres all work.'), box, list, h('div', { class: 'actions' }, go)));
  document.body.append(dlg);
  let chosen = null; // for each row the number of its room, -1 for none
  let table = [];
  const units = () => store.state.settings.units;
  const here = () => { const rooms = roomsOf(store.state); const names = roomNames(rooms, store.state); return rooms.map((r) => ({ r, name: names.get(r.id), w: r.width, d: r.depth })); };

  function paint() {
    table = readPasted(box.value).table;
    const rooms = here();
    chosen ||= matchRows(rooms, table);
    go.disabled = !chosen.some((j) => j >= 0);
    if (!table.length) { list.replaceChildren(box.value.trim() ? h('p', { class: 'note', role: 'status' }, 'No sizes found yet. Each room needs its name and a size, such as 9 ft 5 in x 12 ft.') : ''); return; }
    list.replaceChildren(...table.map((t, i) => h('div', { class: 'size-row' }, h('span', {}, h('strong', {}, t.name), h('span', { class: 'note' }, fmtDims([t.a, t.b], units()))),
      select({ '-1': 'Not in this home', ...Object.fromEntries(rooms.map((q, j) => [j, `${q.name}, now ${fmtDims([q.w, q.d], units())}`])) }, String(chosen[i]), (v) => { chosen = chosen.map((j, n) => (n === i ? +v : j === +v ? -1 : j)); paint(); }))));
  }

  function apply() {
    const rooms = here();
    const pairs = table.flatMap((t, i) => (rooms[chosen[i]] ? [{ room: rooms[chosen[i]].r, a: t.a, b: t.b, name: rooms[chosen[i]].name }] : []));
    const done = store.applySizes(pairs);
    const fits = (q) => q.got?.every((v, k) => Math.abs(v - q.want[k]) <= 0.03);
    const set = done.rooms.filter(fits).length;
    list.replaceChildren(h('p', { role: 'status' }, h('strong', {}, `${set} of ${pairs.length} ${pairs.length === 1 ? 'room has its' : 'rooms have their'} listed size.`), ' Undo takes it back.'),
      ...done.rooms.map((q, i) => h('div', { class: 'size-row' }, h('strong', {}, pairs[i].name), h('span', { class: 'note' }, fits(q) ? `${fmtDims(q.got, units())}` : `${q.got ? `${fmtDims(q.got, units())}, listed ${fmtDims(q.want, units())}. ` : ''}${q.open.some(Boolean) ? 'The listed size runs on into the room beside it, with no wall to move.' : 'Another wall or a listed room is in the way.'}`))));
    box.hidden = true;
    go.textContent = 'Done';
    finished = true;
  }

  return { open() { chosen = null; finished = false; box.hidden = false; go.textContent = 'Set these sizes'; paint(); dlg.showModal(); box.focus(); } };
}
