/** The door catalogue: real doors with their shop, price and photo, and the ones added from a link or photos. */
import { CHECKED, DOORS, GROUPS, designOf, photoOf } from '../data/doors.js';
import { family } from '../geometry/doors.js';
import { doorPicture } from '../scene/doorLeaf.js';
import { fmtDims } from '../utils/units.js';
import { renderPiece } from './thumbs.js';
import { h, toast } from './dom.js';

export const ownDoors = (state) => (Array.isArray(state.settings.ownDoors) ? state.settings.ownDoors : []);

const drawn = new Map();
/** The door as the app models it. */
export function pictureOfDoor(design, size = {}) {
  const key = JSON.stringify([design.face, design.color, design.kind, design.style, design.width, size]);
  if (!drawn.has(key)) drawn.set(key, renderPiece({ width: design.width, height: design.height, depth: 0.12 }, { obj: doorPicture(design), dir: [0.35, 0.05, 1], ...size }));
  return drawn.get(key);
}
const faceOf = (d, state) => d.photo || photoOf(d, state) || pictureOfDoor(d);

/** Cards for a list of doors; `pick` gets the design. */
export function doorCards(doors, store, pick) {
  const u = store.state.settings.units;
  return doors.map((d) => h('div', { class: 'shop-card' },
    h('button', { type: 'button', class: 'card', onclick: () => pick(designOf(d)) }, h('img', { src: faceOf(d, store.state), alt: '', loading: 'lazy' }),
      h('span', { class: 'card-name' }, d.name), h('span', { class: 'card-row' }, h('b', {}, d.price), h('span', { class: 'card-size' }, fmtDims([d.width, d.height], u)))),
    d.url && h('a', { class: 'btn small', href: d.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `View ${d.name} at ${d.shop || d.brand || 'the shop'}` }, d.shop || d.brand || 'View')));
}

export const findDoors = (state, q, group) => [...ownDoors(state).map((d) => ({ ...d, group: 'Yours' })), ...DOORS]
  .filter((d) => (q ? q.split(/\s+/).every((w) => `${d.name} ${d.brand} ${d.shop} ${d.group} ${d.style} door`.toLowerCase().includes(w)) : !group || group === 'All' || d.group === group));

export function initDoors(store, { useDoor, addOwn }) {
  const grid = h('div', { class: 'lib-grid door-grid' });
  const chips = h('div', { class: 'chips' });
  const title = h('h2', { id: 'doors-title' }, 'Choose a door');
  const dlg = h('dialog', { id: 'doors-dialog', 'aria-labelledby': 'doors-title' }, h('div', { class: 'dlg-head' }, title, h('button', { type: 'button', class: 'btn small quiet', onclick: () => dlg.close() }, 'Close')), h('div', { class: 'dlg-body' }, chips, grid));
  document.body.append(dlg);
  let group = 'All';
  function render() {
    const own = ownDoors(store.state).length > 0;
    const groups = ['All', ...(own ? ['Yours'] : []), ...GROUPS];
    if (!groups.includes(group)) group = 'All';
    chips.replaceChildren(...groups.map((g) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(g === group), onclick: () => { group = g; render(); } }, g)));
    grid.replaceChildren(h('button', { type: 'button', class: 'card offer-card', onclick: () => { dlg.close(); addOwn(); } }, h('b', {}, 'Add a door from a link'), h('span', {}, 'Any shop, or your own photos')),
      ...doorCards(findDoors(store.state, '', group), store, (d) => { dlg.close(); useDoor(d); }));
  }
  return {
    /** Opens on the doors that suit what the opening has now. */
    open(door, entrance) {
      const style = door?.style || 'single';
      group = entrance ? 'Entrance' : style === 'closet' || style === 'bifold' ? 'Closet' : style === 'barn' ? 'Barn' : style === 'french' ? 'Glass' : 'Interior';
      render();
      dlg.showModal();
    },
  };
}

/** The door part of the details panel: what hangs there, where it is sold, and another to choose. */
export function doorProduct(d, store, app, { section, btn, commit }) {
  const { design } = d;
  const choose = btn(design ? 'Choose another door' : 'Choose a real door', () => app.chooseDoor(d), design ? '' : 'primary');
  if (!design) return section('Door', h('p', { class: 'note' }, 'A plain door in the colour of the house. Pick a real one from the catalogue, or add one from a link.'), h('div', { class: 'actions' }, choose));
  const kin = store.floors().flatMap((l) => l.doors).filter((o) => o !== d && family(o.style) === family(d.style) && o.design?.id !== design.id);
  return section('Door',
    h('div', { class: 'product' }, h('img', { src: faceOf(design, store.state), alt: '' }), h('div', {}, h('span', { class: 'note' }, [design.brand, design.shop].filter(Boolean).join(', ')), h('strong', {}, design.name)),
      h('p', { class: 'product-row' }, h('span', {}, fmtDims([design.width, design.height], store.state.settings.units)), design.price && h('b', {}, design.price)),
      DOORS.some((q) => q.id === design.id) && h('p', { class: 'note wide' }, `Price seen on ${CHECKED}. Check the store for today's.`),
      design.url && h('a', { class: 'btn primary wide', href: design.url, target: '_blank', rel: 'noopener noreferrer' }, design.shop || design.brand ? `View at ${design.shop || design.brand}` : 'View product')),
    h('div', { class: 'actions' }, choose, kin.length > 0 && btn(family(d.style) === 'swing' ? 'Use on all inside doors' : 'Use on all doors like this', () => { const n = app.useDoorEverywhere(d); toast(n ? `${n} more ${n === 1 ? 'door' : 'doors'} changed.` : 'No other door to change.'); }),
      btn('Plain door', () => { store.pushHistory(); d.design = null; if (['barn', 'bifold'].includes(d.style)) d.style = 'single'; commit(); })));
}
