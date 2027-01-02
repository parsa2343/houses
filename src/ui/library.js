/** Furniture library: real products from shops and free-standing basic pieces. Click to add, or drag into the room. */
import { CATALOG, newItem } from '../furniture/catalog.js';
import { PRODUCTS } from '../data/products.js';
import { pictureOf } from '../furniture/pictures.js';
import { fmtDims } from '../utils/units.js';
import { $, h } from './dom.js';
import { thumb } from './thumbs.js';
import { doorCards, findDoors } from './doors.js';

const ALIASES = {
  sofa: 'couch settee', sectional: 'couch corner chaise', loveseat: 'couch two seater', 'tv-stand': 'tv unit console', wardrobe: 'closet armoire', dresser: 'chest of drawers',
  fridge: 'refrigerator freezer', range: 'stove oven cooker', 'base-cabinet': 'kitchen counter sink', lounge: 'eames chair', tv: 'television screen', plant: 'tree', nightstand: 'bedside table',
  ottoman: 'footstool', 'office-chair': 'desk chair', vanity: 'sink basin', 'cube-shelf': 'kallax shelves', picture: 'poster frame painting', rug: 'carpet', stool: 'bar stool',
};
const WORDS = { Sofas: 'sofa couch', Chairs: 'chair seat', Tables: 'table', Storage: 'storage cabinet', Beds: 'bed', 'Lights and screens': 'lamp light', Rugs: 'rug carpet', Decor: 'decor' };
const ORDER = ['Sofas', 'Chairs', 'Tables', 'Storage', 'Beds', 'Rugs', 'Lights and screens', 'Doors', 'Decor', 'Kitchen', 'Bath', 'Stairs'];
const label = (g) => (g === 'Lights and screens' && from === 'shops' ? 'Lamps' : g);
const has = (text, q) => q.split(/\s+/).every((w) => text.toLowerCase().includes(w));
let from = PRODUCTS.length ? 'shops' : 'basic';

export function initLibrary(store, { add, openCustom, addDoor, useDoor, draggable = (el) => el }) {
  let group = 'All';
  let shop = '';
  let style = '';
  const search = $('lib-search');
  const chips = $('lib-groups');
  const grid = $('lib-grid');
  const shops = [...new Set(PRODUCTS.map((p) => p.brand))].sort();
  const source = h('div', { class: 'seg', role: 'group', 'aria-label': 'Where from' }, [['shops', 'From stores'], ['basic', 'Basic pieces']].map(([k, v]) => h('button', { type: 'button', 'data-from': k, onclick: () => { from = k; group = 'All'; renderChips(); render(); } }, v)));
  const pick = h('select', { 'aria-label': 'Store', onchange: (e) => { shop = e.target.value; render(); } }, h('option', { value: '' }, 'All stores'), shops.map((s) => h('option', { value: s }, s)));
  const styles = [...new Set(PRODUCTS.map((p) => p.style).filter(Boolean))].sort();
  const look = h('select', { 'aria-label': 'Design style', onchange: (e) => { style = e.target.value; render(); } }, h('option', { value: '' }, 'All styles'), styles.map((s) => h('option', { value: s }, s)));
  const filters = h('div', { class: 'lib-filters', id: 'lib-filters' }, source, look, pick);
  const toggle = h('button', { type: 'button', class: 'btn only-narrow lib-toggle', 'aria-expanded': 'false', 'aria-controls': 'lib-filters', onclick: () => { toggle.setAttribute('aria-expanded', String(filters.classList.toggle('open'))); } }, 'Filters');
  if (PRODUCTS.length) search.after(toggle, filters);

  function renderChips() {
    const list = from === 'shops' ? PRODUCTS : CATALOG;
    const groups = ['All', ...[...new Set([...list.map((m) => m.group), ...(from === 'shops' ? ['Doors'] : [])])].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))];
    for (const b of source.children) b.setAttribute('aria-pressed', String(b.dataset.from === from));
    pick.hidden = look.hidden = from !== 'shops';
    chips.replaceChildren(...groups.map((g) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(g === group), onclick: () => { group = g; renderChips(); render(); } }, label(g))));
  }

  const basicCard = (m, u) => draggable(h('button', { type: 'button', class: 'card', onclick: () => add(newItem(m.id), m.place) },
    thumb(m.id, newItem(m.id), ''),
    h('span', { class: 'card-name' }, m.name),
    h('span', { class: 'card-size' }, fmtDims([m.width, m.depth], u))), () => newItem(m.id), m.place, () => thumb(m.id, newItem(m.id), '').src);

  const productCard = (p, u) => {
    const photo = pictureOf(p.ref);
    const size = [p.width, p.category === 'wall' ? p.height : p.depth].map((v) => v / 100);
    return h('div', { class: 'shop-card' },
      draggable(h('button', { type: 'button', class: 'card', onclick: () => add(p.item(), p.place) },
        photo ? h('img', { src: photo, alt: '', loading: 'lazy', draggable: 'false' }) : thumb(p.ref, p.item(), ''),
        h('span', { class: 'card-name' }, p.name),
        h('span', { class: 'card-row' }, h('b', {}, p.price), h('span', { class: 'card-size' }, fmtDims(size, u)))), p.item, p.place, () => photo),
      h('a', { class: 'btn small', href: p.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `View ${p.name} at ${p.brand}` }, h('span', { class: 'only-wide' }, 'View at '), p.brand, h('span', { class: 'only-narrow', 'aria-hidden': 'true' }, ' ↗')));
  };

  function render() {
    const q = search.value.trim().toLowerCase();
    const u = store.state.settings.units;
    const real = PRODUCTS.filter((p) => (!shop || p.brand === shop) && (!style || p.style === style) && (q ? has(`${p.name} ${p.brand} ${p.group} ${WORDS[p.group] || ''} ${p.style || ''} ${p.description || ''}`, q) : group === 'All' || p.group === group))
      .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
    const basic = CATALOG.filter((m) => (q ? has(`${m.name} ${m.group} ${m.id} ${ALIASES[m.id] || ''}`, q) : group === 'All' || m.group === group));
    const doors = from === 'shops' && !style && (q || group === 'Doors') ? doorCards(findDoors(store.state, q).filter((d) => !shop || d.shop === shop), store, useDoor) : [];
    const cards = from === 'shops' ? [...real.map((p) => productCard(p, u)), ...doors] : basic.map((m) => basicCard(m, u));
    const on = (from !== 'shops') + Boolean(shop) + Boolean(style);
    toggle.textContent = on ? `Filters (${on})` : 'Filters';
    // On a phone the offer sits among the cards, so the controls stay short
    const offer = h('button', { type: 'button', class: 'card offer-card only-narrow', onclick: () => openCustom(search.value.trim()) }, h('b', {}, 'Add from any shop'), h('span', {}, "Paste a link, a photo or the maker's 3D file"));
    const door = group === 'Doors' && !q && from === 'shops' && h('button', { type: 'button', class: 'card offer-card', onclick: addDoor }, h('b', {}, 'Add a door from a link'), h('span', {}, 'Any shop, or your own photos'));
    grid.replaceChildren(door || offer, ...cards);
    if (!cards.length) {
      const other = from === 'shops' ? basic.length : real.length;
      grid.append(h('div', { class: 'empty' }, h('p', {}, q ? `No "${search.value.trim()}" here.` : 'Nothing matches these filters.'),
        q && other ? h('button', { type: 'button', class: 'btn', onclick: () => { from = from === 'shops' ? 'basic' : 'shops'; shop = style = ''; pick.value = look.value = ''; renderChips(); render(); } }, `Show ${other} in ${from === 'shops' ? 'Basic pieces' : 'From stores'}`) : '',
        h('button', { type: 'button', class: 'btn', onclick: () => openCustom(search.value.trim()) }, 'Add it from a shop')));
    }
  }
  search.addEventListener('input', render);
  $('btn-custom').addEventListener('click', () => openCustom());
  renderChips();
  render();
  return { render };
}
