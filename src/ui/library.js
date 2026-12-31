/** Furniture library: search, groups, and a rendered card for every piece. */
import { CATALOG, newItem } from '../furniture/catalog.js';
import { fmtDims } from '../utils/units.js';
import { $, h } from './dom.js';
import { thumb } from './thumbs.js';

const ALIASES = {
  sofa: 'couch settee', sectional: 'couch corner chaise', loveseat: 'couch two seater', 'tv-stand': 'tv unit console', wardrobe: 'closet armoire', dresser: 'chest of drawers',
  fridge: 'refrigerator freezer', range: 'stove oven cooker', 'base-cabinet': 'kitchen counter sink', lounge: 'eames chair', tv: 'television screen', plant: 'tree', nightstand: 'bedside table',
  ottoman: 'footstool', 'office-chair': 'desk chair', vanity: 'sink basin', 'cube-shelf': 'kallax shelves', picture: 'poster frame painting', rug: 'carpet', stool: 'bar stool',
};

export function initLibrary(store, { add, openCustom }) {
  const groups = ['All', ...new Set(CATALOG.map((m) => m.group))];
  let group = 'All';
  const search = $('lib-search');
  const chips = $('lib-groups');
  const grid = $('lib-grid');

  const renderChips = () => chips.replaceChildren(...groups.map((g) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(g === group), onclick: () => { group = g; renderChips(); render(); } }, g)));

  function render() {
    const q = search.value.trim().toLowerCase();
    const u = store.state.settings.units;
    const hits = CATALOG.filter((m) => (q ? q.split(/\s+/).every((w) => `${m.name} ${m.group} ${m.id} ${ALIASES[m.id] || ''}`.toLowerCase().includes(w)) : group === 'All' || m.group === group));
    grid.replaceChildren(...hits.map((m) => h('button', { type: 'button', class: 'card', onclick: () => add(newItem(m.id), m.place) },
      thumb(m.id, newItem(m.id), ''),
      h('span', { class: 'card-name' }, m.name),
      h('span', { class: 'card-size' }, fmtDims([m.width, m.depth], u)))));
    if (!hits.length) {
      grid.append(h('div', { class: 'empty' }, h('p', {}, `No "${search.value.trim()}" in the library.`),
        h('button', { type: 'button', class: 'btn', onclick: () => openCustom(search.value.trim()) }, 'Add it from a shop')));
    }
  }
  search.addEventListener('input', render);
  $('btn-custom').addEventListener('click', () => openCustom());
  renderChips();
  render();
  return { render };
}
