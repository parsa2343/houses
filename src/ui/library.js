/** Furniture library: real products from shops and free-standing basic pieces. Click to add, or drag into the room. */
import { CATALOG, newItem } from '../furniture/catalog.js';
import { PRODUCTS } from '../data/products.js';
import { pictureOf } from '../furniture/pictures.js';
import { fmtDims } from '../utils/units.js';
import { $, h } from './dom.js';
import { thumb } from './thumbs.js';

const ALIASES = {
  sofa: 'couch settee', sectional: 'couch corner chaise', loveseat: 'couch two seater', 'tv-stand': 'tv unit console', wardrobe: 'closet armoire', dresser: 'chest of drawers',
  fridge: 'refrigerator freezer', range: 'stove oven cooker', 'base-cabinet': 'kitchen counter sink', lounge: 'eames chair', tv: 'television screen', plant: 'tree', nightstand: 'bedside table',
  ottoman: 'footstool', 'office-chair': 'desk chair', vanity: 'sink basin', 'cube-shelf': 'kallax shelves', picture: 'poster frame painting', rug: 'carpet', stool: 'bar stool',
};
const WORDS = { Sofas: 'sofa couch', Chairs: 'chair seat', Tables: 'table', Storage: 'storage cabinet', Beds: 'bed', 'Lights and screens': 'lamp light', Rugs: 'rug carpet', Decor: 'decor' };
const ORDER = ['Sofas', 'Chairs', 'Tables', 'Storage', 'Beds', 'Rugs', 'Lights and screens', 'Decor', 'Kitchen', 'Bath'];
const label = (g) => (g === 'Lights and screens' && from === 'shops' ? 'Lamps' : g);
const has = (text, q) => q.split(/\s+/).every((w) => text.toLowerCase().includes(w));
let from = PRODUCTS.length ? 'shops' : 'basic';

export function initLibrary(store, { add, openCustom, draggable = (el) => el }) {
  let group = 'All';
  let shop = '';
  const search = $('lib-search');
  const chips = $('lib-groups');
  const grid = $('lib-grid');
  const shops = [...new Set(PRODUCTS.map((p) => p.brand))].sort();
  const source = h('div', { class: 'seg', role: 'group', 'aria-label': 'Where from' }, [['shops', 'From stores'], ['basic', 'Basic pieces']].map(([k, v]) => h('button', { type: 'button', 'data-from': k, onclick: () => { from = k; group = 'All'; renderChips(); render(); } }, v)));
  const pick = h('select', { 'aria-label': 'Store', onchange: (e) => { shop = e.target.value; render(); } }, h('option', { value: '' }, 'All stores'), shops.map((s) => h('option', { value: s }, s)));
  if (PRODUCTS.length) search.before(source);
  if (PRODUCTS.length) source.after(pick); else chips.before(pick);

  function renderChips() {
    const list = from === 'shops' ? PRODUCTS : CATALOG;
    const groups = ['All', ...[...new Set(list.map((m) => m.group))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))];
    for (const b of source.children) b.setAttribute('aria-pressed', String(b.dataset.from === from));
    pick.hidden = from !== 'shops';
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
      h('a', { class: 'btn small', href: p.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${p.name} at ${p.brand}` }, `View at ${p.brand}`));
  };

  function render() {
    const q = search.value.trim().toLowerCase();
    const u = store.state.settings.units;
    const real = PRODUCTS.filter((p) => (!shop || p.brand === shop) && (q ? has(`${p.name} ${p.brand} ${p.group} ${WORDS[p.group] || ''} ${p.description || ''}`, q) : group === 'All' || p.group === group))
      .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
    const basic = CATALOG.filter((m) => (q ? has(`${m.name} ${m.group} ${m.id} ${ALIASES[m.id] || ''}`, q) : group === 'All' || m.group === group));
    const cards = from === 'shops' ? real.map((p) => productCard(p, u)) : basic.map((m) => basicCard(m, u));
    grid.replaceChildren(...cards);
    if (!cards.length) {
      const other = from === 'shops' ? basic.length : real.length;
      grid.append(h('div', { class: 'empty' }, h('p', {}, q ? `No "${search.value.trim()}" here.` : 'Nothing from this store in this group.'),
        q && other ? h('button', { type: 'button', class: 'btn', onclick: () => { from = from === 'shops' ? 'basic' : 'shops'; shop = ''; pick.value = ''; renderChips(); render(); } }, `Show ${other} in ${from === 'shops' ? 'Basic pieces' : 'From stores'}`) : '',
        h('button', { type: 'button', class: 'btn', onclick: () => openCustom(search.value.trim()) }, 'Add it from a shop')));
    }
  }
  search.addEventListener('input', render);
  $('btn-custom').addEventListener('click', () => openCustom());
  renderChips();
  render();
  return { render };
}
