/** Details panel: the selected piece, wall or opening; otherwise the room in view, or the list of rooms. */
import { turnControls } from './rotate.js';
import { resolvePicture } from '../furniture/pictures.js';
import { WARMTH, isLamp, isLit, warmthOf } from '../furniture/warmth.js';
import { MATERIALS } from '../furniture/parts.js';
import { MODELS, itemSlots, sizeForOption, usedSlots } from '../furniture/catalog.js';
import { FLOORS } from '../scene/materials.js';
import { facing, paintFace, paintOf, wallFaces } from '../geometry/faces.js';
import { roomMeta } from '../scene/houseBuilder.js';
import { clearances, findConflicts, isFlat } from '../geometry/fit.js';
import { chosenRoom, knownOf, pointInPolygon, roomNames, roomsOf } from '../geometry/rooms.js';
import { defaultFactor, fmt, fmtArea, fmtDims, parseLength } from '../utils/units.js';
import { $, field, h, loadImage, readFile, select, toast, unitSwitch } from './dom.js';
import { thumb } from './thumbs.js';
import { doorProduct } from './doors.js';
import { family, isPlain, setWidth, usualWidth, WIDTHS } from '../geometry/doors.js';
import { initBuilder, photoButton, takePhotos } from './builder.js';
import { sampleProductPhoto } from '../utils/dimensionParser.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';

const SWATCHES = ['#f3f1ec', '#d9d3c7', '#a99f91', '#6e675f', '#2f3134', '#8a4b32', '#c08a4a', '#5d6f57', '#4a6478', '#27364d', '#7b2f3a', '#c9a3a0'];
const WOODS = ['#e3d2b8', '#d1ad80', '#b98d5e', '#9a6a43', '#6f4a32', '#3d2c22'];
const METALS = ['#c3c6c9', '#8f9395', '#232325', '#b8935a', '#a86f4d', '#f3f1ec'];
const swatchesFor = (kind) => (kind === 'wood' || kind === 'rattan' ? WOODS : kind === 'metal' ? METALS : SWATCHES);

export function initInspector(store, app) {
  const builder = initBuilder(store, app);
  const units = () => store.state.settings.units;
  const commit = () => store.emit('geometry');

  /** Length input: accepts "210", "210 cm", 6' 10 1/2", 82 in. */
  function length(label, get, set, min, max) {
    const input = h('input', {
      type: 'text', inputmode: 'text', autocomplete: 'off', value: fmt(get(), units()), onfocus: (e) => e.target.select(),
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
      onchange: (e) => {
        let v = parseLength(e.target.value, defaultFactor(units()));
        // With feet on, a bare 84 for a sofa can only mean inches
        if (units() === 'ft' && /^[\d.,\s/]+$/.test(e.target.value) && v > Math.min(max, max > 12 ? max : 3.7)) v /= 12;
        if (!Number.isFinite(v)) { toast(`"${e.target.value}" is not a length. Try 210 cm, 82 1/2 in or 6' 10\".`); e.target.value = fmt(get(), units()); return; }
        const c = Math.max(min, Math.min(max, v));
        if (Math.abs(c - v) > 1e-6) toast(`${label} can be ${fmt(min, units())} to ${fmt(max, units())}.`);
        store.pushHistory();
        set(c);
        commit();
      },
    });
    input.sync = () => { if (document.activeElement !== input) input.value = fmt(get(), units()); };
    return field(label, input);
  }

  /** Live preview while a colour is being picked; one undo step per pick. */
  function color(value, onpick) {
    let open = false;
    const go = (v) => { if (!open) { store.pushHistory(); open = true; } onpick(v); };
    return h('input', { type: 'color', value, 'aria-label': 'Custom colour', oninput: (e) => { go(e.target.value); app.sync(); }, onchange: (e) => { go(e.target.value); open = false; commit(); } });
  }

  const actions = (...b) => h('div', { class: 'actions' }, b);
  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, onclick }, text);
  const section = (title, ...kids) => h('section', { class: 'sec' }, title && (typeof title === 'string' ? h('h3', {}, title) : title), kids);
  const back = () => btn('Close', () => { store.state.selected = null; store.emit('selection'); }, 'small quiet only-wide');
  const head = (title, extra) => h('div', { class: 'insp-head' }, title, extra);

  // ------------------------------------------------------------- furniture

  let live = null; // refreshes the fit report while dragging
  function furniture(item) {
    const model = MODELS.get(item.model);
    const out = [];
    const name = h('input', { type: 'text', class: 'title-input', value: item.name, 'aria-label': 'Name', maxlength: 48, onchange: (e) => { store.pushHistory(); item.name = e.target.value.trim() || item.name; commit(); } });
    name.title = item.name;
    out.push(head(name, [btn('Swap', () => app.startSwap(), 'small soft'), back()]));

    const report = h('div', { class: 'report', role: 'status' });
    live = () => {
      const bad = findConflicts(item, store.state);
      const gaps = isFlat(item) ? [] : clearances(item, store.state);
      const gap = (s) => gaps.find((g) => g.side === s);
      report.replaceChildren(
        h('p', { class: bad.length ? 'fit bad' : 'fit ok' }, bad.length ? [...new Set(bad.map((b) => b.text))].join('. ') : 'Fits where it stands'),
        ...(gaps.length ? [h('dl', { class: 'gaps' }, ['front', 'back', 'left', 'right'].filter(gap).map((s) => h('div', {}, h('dt', {}, s[0].toUpperCase() + s.slice(1)), h('dd', {}, fmt(gap(s).dist, units())))))] : []),
      );
    };
    live();
    out.push(report);
    if (item.source?.url) out.push(product(item)); // what it costs and where to buy it, first

    const ratio = item.glb || item.spec;
    const lock = h('input', { type: 'checkbox', checked: Boolean(item.lock ?? item.glb), onchange: (e) => { item.lock = e.target.checked; } });
    const resize = (k) => (v) => {
      const f = v / item[k];
      if (ratio && lock.checked) for (const q of ['width', 'depth', 'height']) item[q] *= f;
      item[k] = v;
      if (item.options?.shape === 'round') { if (k === 'width') item[item.model === 'mirror' ? 'height' : 'depth'] = v; if (k === 'depth') item.width = v; }
    };
    const sizes = model && Object.keys(model.sizes || {}).length
      ? field('Standard size', h('select', { onchange: (e) => { const s = model.sizes[e.target.value]; if (!s) return; store.pushHistory(); item.width = s[0] / 100; item.depth = s[1] / 100; if (s[2]) item.height = s[2] / 100; commit(); } },
        h('option', { value: '' }, 'Choose…'), Object.keys(model.sizes).map((k) => h('option', { value: k }, k))))
      : null;
    const unitSeg = unitSwitch(units(), app.setUnits);
    out.push(section(h('div', { class: 'sec-head' }, h('h3', {}, 'Dimensions'), unitSeg), sizes,
      h('div', { class: 'trio' }, length('Width', () => item.width, resize('width'), 0.02, 12), length('Depth', () => item.depth, resize('depth'), 0.005, 12), length('Height', () => item.height, resize('height'), 0.005, 5)),
      ratio && h('label', { class: 'check' }, lock, 'Keep proportions'),
      item.source?.text && h('p', { class: 'note' }, ...sourceNote(item.source))));

    const deg = h('input', { type: 'text', class: 'turn-exact', inputmode: 'decimal', value: `${Math.round(((((item.rotation || 0) * 180) / Math.PI) % 360 + 360) % 360 * 10) / 10}°`, onfocus: (e) => e.target.select(), onchange: (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { store.pushHistory(); item.rotation = (v * Math.PI) / 180; } commit(); } });
    const room = roomsOf(store.state).find((r) => pointInPolygon(item.x, item.y, r.outer));
    out.push(section('Position',
      room && h('div', { class: 'duo' }, length('Centre from left', () => item.x - room.bounds.minX, (v) => { item.x = room.bounds.minX + v; }, 0, 60), length('Centre from top', () => item.y - room.bounds.minY, (v) => { item.y = room.bounds.minY + v; }, 0, 60)),
      h('div', { class: 'duo' }, field('Rotation', deg), item.category === 'ceiling' ? null : length('Above floor', () => item.elevation || 0, (v) => { item.elevation = v; }, 0, 4)),
      turnControls(item, app.turning),
      actions(btn('Turn 90°', () => app.rotate()), btn('Duplicate', () => app.duplicate()), btn('Remove', () => app.remove(), 'danger'))));

    if (model && Object.keys(model.options || {}).length) {
      out.push(section('Design', Object.entries(model.options).map(([key, o]) => field(o.label, select(o.values, item.options?.[key], (v) => {
        store.pushHistory();
        item.options = { ...item.options, [key]: v };
        Object.assign(item, sizeForOption(item, key, v));
        commit();
      })))));
    }

    if (isLamp(item)) {
      const shown = h('output', {}, `${warmthOf(item)} K`);
      const lit = isLit(item, store.state.settings.evening);
      out.push(section('Light', h('label', { class: 'check' }, h('input', { type: 'checkbox', role: 'switch', class: 'switch', 'aria-label': 'Light', checked: lit, onchange: (e) => { store.pushHistory(); item.options = { ...item.options, on: e.target.checked }; commit(); } }), lit ? 'On' : 'Off'),
        h('label', { class: 'field' }, h('span', { class: 'warmth-head' }, 'Warmth', shown),
        h('input', { type: 'range', class: 'warmth', min: WARMTH.min, max: WARMTH.max, step: 100, value: warmthOf(item), 'aria-label': 'Warmth in kelvin',
          oninput: (e) => { shown.textContent = `${e.target.value} K`; },
          onchange: (e) => { store.pushHistory(); item.options = { ...item.options, warmth: Number(e.target.value) }; commit(); } })),
      h('p', { class: 'note' }, 'In walk mode, look at a lamp and press E, or tap it, to switch it.')));
    }

    if (!item.glb) {
      const used = usedSlots(item);
      const slots = Object.entries(itemSlots(item)).filter(([k]) => used.has(k));
      const set = (k, patch) => { item.slots = { ...item.slots, [k]: { ...(item.slots?.[k] || {}), ...patch } }; };
      out.push(section('Materials', slots.map(([k, s]) => h('div', { class: 'slot' },
        h('div', { class: 'slot-top' }, h('span', { class: 'slot-name' }, s.label || k),
          select(MATERIALS, s.kind, (v) => { store.pushHistory(); set(k, { kind: v }); commit(); }, { 'aria-label': `${s.label || k} material` })),
        s.kind !== 'mirror' && s.kind !== 'screen' && h('div', { class: 'swatches' },
          swatchesFor(s.kind).map((c) => h('button', { type: 'button', class: 'swatch', style: `--c:${c}`, 'aria-label': `Colour ${c}`, 'aria-pressed': String(c === s.color), onclick: () => { store.pushHistory(); set(k, { color: c }); commit(); } })),
          color(s.color, (v) => set(k, { color: v }))))),
      h('div', { class: 'actions' }, h('label', { class: 'btn' }, 'Match fabric from a photo', h('input', { type: 'file', accept: 'image/*', class: 'sr', onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const s = sampleProductPhoto(await loadImage(await readFile(f)));
          store.pushHistory();
          const main = Object.keys(itemSlots(item))[0];
          set(main, { color: s.color });
          item.textureUrl = s.textureUrl;
          commit();
          toast('Matched the main material to your photo');
        } catch (err) { toast(err.message); }
      } })), item.textureUrl && btn('Remove photo fabric', () => { store.pushHistory(); item.textureUrl = null; commit(); }))));
    }
    if (!item.source?.url) out.push(product(item));
    if (item.spec) out.push(section(null, actions(btn('Copy model data', async () => {
      try { await navigator.clipboard.writeText(JSON.stringify(specToJson(item))); toast('Copied. You can paste it into another project.'); } catch { toast('Copying is blocked here.'); }
    }))));
    return out;
  }

  /** Shop card: what it is, what it costs and where to buy it. Editable for every piece. */
  function product(item) {
    const p = item.source || {};
    const set = (k) => (e) => { store.pushHistory(); item.source = { ...item.source, [k]: e.target.value.trim() }; commit(); };
    const has = p.brand || p.price || p.url;
    const shop = /^https?:\/\//.test(p.url || '') ? p.url : null;
    const u = units();
    return section('Product',
      has ? h('div', { class: 'product' },
        resolvePicture(p.photo) ? h('img', { src: resolvePicture(p.photo), alt: '' }) : item.glb ? null : thumb(`p-${item.id}-${item.width}-${item.depth}-${item.height}-${JSON.stringify(item.slots)}`, { ...item }, ''),
        h('div', {}, p.brand && h('span', { class: 'note' }, p.brand), h('strong', {}, item.name)),
        h('p', { class: 'product-row' }, h('span', {}, fmtDims([item.width, item.depth, item.height], u)), p.price && h('b', {}, p.price)),
        p.description && h('p', { class: 'note wide' }, p.description),
        p.checked && h('p', { class: 'note wide' }, `Price seen on ${p.checked}. Check the store for today's.`),
        shop && h('a', { class: 'btn primary wide', href: shop, target: '_blank', rel: 'noopener noreferrer' }, p.brand ? `View at ${p.brand}` : 'View product')) : null,
      h('details', {}, h('summary', {}, has ? 'Edit product details' : 'Add shop, price and link'),
        h('div', { class: 'duo' }, field('Shop or brand', h('input', { type: 'text', value: p.brand || '', maxlength: 40, onchange: set('brand') })), field('Price', h('input', { type: 'text', value: p.price || '', maxlength: 24, onchange: set('price') }))),
        field('Link', h('input', { type: 'text', inputmode: 'url', value: p.url || '', placeholder: 'https://', onchange: set('url') }))));
  }

  function sourceNote(source) {
    const urls = (source.urls || []).filter((u) => /^https?:\/\//.test(u)).slice(0, 3);
    return [source.text || '', ...urls.flatMap((u) => { let host = 'source'; try { host = new URL(u).hostname.replace(/^www\./, ''); } catch { /* shown as "source" */ } return [' ', h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, host)]; })];
  }

  // ------------------------------------------------------------- walls, doors, windows

  const PAINTS = ['#f6f4ef', '#e7e2d8', '#d5d9d6', '#a9b5a6', '#8d9fae', '#c98f76', '#5b6b63', '#2f3a48'];
  /** Paint for the side that was clicked, any other side, or the whole wall. */
  function paint(w) {
    const sel = store.state.selected;
    const rooms = roomsOf(store.state);
    const names = roomNames(rooms, store.state);
    const faces = wallFaces(w, rooms);
    const title = (f) => (f.room ? `${names.get(f.room)} side` : 'Outside');
    const at = facing(w, rooms);
    const pick = sel.side ? faces.findIndex((f) => f.side === sel.side && f.room === at(sel.side, sel.u)) : -1;
    const face = faces[pick] || null;
    const now = (face && paintOf(w, rooms)(face.side, face.u)) || (face && w.photoUrl ? null : w.color);
    const put = (c) => { if (face) paintFace(w, rooms, face, c); else { w.color = c; w.photoUrl = null; w.paint = []; } };
    const once = (fn) => () => { store.pushHistory(); fn(); commit(); };
    const labels = faces.map((f, i) => (faces.some((g, k) => k !== i && title(g) === title(f)) ? `${title(f)}, ${f.side > 0 ? 'A' : 'B'}` : title(f)));
    const everywhere = (c) => {
      for (const q of store.state.walls) for (const f of wallFaces(q, rooms)) if (f.room === face.room) paintFace(q, rooms, f, c);
    };
    return section('Paint', field('Side to paint', select({ '': 'Both sides', ...Object.fromEntries(labels.map((t, i) => [`f${i}`, t])) }, face ? `f${pick}` : '', (v) => {
      const f = faces[v.slice(1)];
      store.state.selected = { type: 'wall', id: w.id, ...(v ? { side: f.side, u: f.u } : {}) };
      store.emit('selection');
    })),
    h('div', { class: 'swatches' }, PAINTS.map((c) => h('button', { type: 'button', class: 'swatch', style: `--c:${c}`, 'aria-label': `Paint ${c}`, 'aria-pressed': String(c === now), onclick: once(() => put(c)) })),
      color(now || store.state.settings.wallColor || '#f6f4ef', put)),
    (now || w.paint?.length > 0) && actions(face?.room && now && btn('Use on all walls of this room', once(() => everywhere(now)), 'small'), btn('Remove paint', once(() => put(null)), 'small')));
  }

  function wall(w) {
    return [head(h('h2', {}, `Wall, ${fmt(store.getWallLength(w), units())}`), back()),
      section('Size', h('div', { class: 'duo' }, length('Height', () => w.height, (v) => { w.height = v; }, 1.5, 6), length('Thickness', () => w.thickness, (v) => { w.thickness = v; }, 0.05, 0.6))),
      paint(w),
      section(null, actions(btn('Add door', () => store.addDoor(w.id, 0.5)), btn('Add window', () => store.addWindow(w.id, 0.5)),
        h('label', { class: 'btn' }, w.photoUrl ? 'Change wall photo' : 'Use a wall photo', h('input', { type: 'file', accept: 'image/*', class: 'sr', onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { const img = await loadImage(await readFile(f)); store.pushHistory(); w.photoUrl = resizeImageToDataUrl(img, 1024, 0.84); commit(); } catch (err) { toast(err.message); } } })),
        w.photoUrl && btn('Remove photo', () => { store.pushHistory(); w.photoUrl = null; commit(); }), btn('Remove wall', () => app.remove(), 'danger')))];
  }

  function door(d) {
    const std = WIDTHS.find((w) => Math.abs(w - d.width) < 0.006);
    return [head(h('h2', {}, 'Door'), back()),
      !isPlain(d.style) && !['patio', 'garage'].includes(d.style) && doorProduct(d, store, app, { section, btn, commit }),
      section('Size', field('Type', select({ single: 'Single hinged', double: 'Double hinged', closet: 'Sliding closet', bifold: 'Folding closet', barn: 'Barn door', french: 'Glass door', patio: 'Sliding glass door', garage: 'Garage door', passage: 'Open doorway', open: 'No wall at all' }, d.style || 'single', (v) => {
        store.pushHistory();
        const was = d.style;
        d.style = v;
        if (d.design && family(v) !== family(d.design.style)) d.design = null;
        if (v === 'open') { const w = store.state.walls.find((q) => q.id === d.wallId); Object.assign(d, { t: 0.5, width: store.getWallLength(w), height: w.height }); } else if (was === 'open') Object.assign(d, { width: v === 'passage' ? Math.min(2.4, d.width - 0.2) : usualWidth(v), height: 2.05 });
        if (v === 'patio' && d.width < 1.4) d.width = 1.8;
        if (v === 'garage' && d.width < 2) d.width = 2.44;
        if (['double', 'closet'].includes(v) ? d.width < 1.2 : ['single', 'french', 'barn'].includes(v) && (d.width > 1.25 || d.width < 0.755)) setWidth(store.state, d, usualWidth(v));
        commit();
      })), ['single', 'french', 'barn'].includes(d.style || 'single') && field('Standard width', select({ ...(std ? {} : { '': 'Other' }), ...Object.fromEntries(WIDTHS.map((w) => [w, `${Math.round(w / 0.0254)} in, ${Math.round(w * 100)} cm`])) }, std || '', (v) => { if (!v) return; store.pushHistory(); if (setWidth(store.state, d, Number(v))) d.sized = true; else toast('This wall has no room for that width.'); commit(); })),
      d.style !== 'open' && h('div', { class: 'duo' }, length('Width', () => d.width, (v) => { d.width = v; d.sized = true; }, 0.5, 2.8), length('Height', () => d.height, (v) => { d.height = v; }, 1.7, 3))),
      app.leadsOut(d.id) && section('Outside this door', h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(d.balcony), onchange: (e) => { store.pushHistory(); d.balcony = e.target.checked ? { width: Math.max(2.4, d.width + 0.6), depth: 1.4 } : null; commit(); } }), app.leadsOut(d.id) === 'above' ? 'Balcony' : 'Terrace or landing'),
        d.balcony && h('div', { class: 'duo' }, length('Width', () => d.balcony.width, (v) => { d.balcony = { ...d.balcony, width: v }; }, 1, 10), length('Depth', () => d.balcony.depth, (v) => { d.balcony = { ...d.balcony, depth: v }; }, 0.8, 5)),
        d.balcony && (() => {
          const put = (patch) => { store.pushHistory(); d.balcony = { ...d.balcony, ...patch }; commit(); };
          const b = d.balcony;
          const tone = (label, k, or) => field(label, h('input', { type: 'color', value: b[k] || or, onchange: (e) => put({ [k]: e.target.value }) }));
          return [h('div', { class: 'duo' }, field('Railing', select({ bars: 'Bars', glass: 'Glass', wood: 'Wood boards', solid: 'Solid' }, b.rail || 'bars', (v) => put({ rail: v, railColor: null }))), tone('Railing colour', 'railColor', { wood: '#9a7a5a', solid: '#e4ddd0' }[b.rail] || '#f1efe9')),
            h('div', { class: 'duo' }, field('Floor', select({ concrete: 'Concrete', wood: 'Wood boards', tile: 'Tile' }, b.floor || 'concrete', (v) => put({ floor: v, floorColor: null }))), tone('Floor colour', 'floorColor', { wood: '#9a7a5a', tile: '#ffffff' }[b.floor] || '#ffffff')),
            field('Walls at its ends', select({ none: 'None', left: 'On the left', right: 'On the right', both: 'On both sides' }, b.screens || 'none', (v) => put({ screens: v === 'none' ? null : v }))),
            h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: b.covered ?? store.state.settings.kind === 'apartment', onchange: (e) => put({ covered: e.target.checked }) }), 'Covered from above')];
        })(),
        app.leadsOut(d.id) === 'garden' && store.state.settings.raise > 0.1 && field('Steps', select({ auto: 'Where they fit', front: 'Straight out', left: 'To the left', right: 'To the right' }, d.steps || 'auto', (v) => { store.pushHistory(); d.steps = v === 'auto' ? null : v; commit(); }))),
      section(null, actions(app.canSwing(d.id) && btn(app.isDoorOpen(d.id) ? 'Close door' : 'Open door', (e) => { e.currentTarget.textContent = app.swingDoor(d.id) ? 'Close door' : 'Open door'; }), !['closet', 'passage', 'patio', 'garage', 'open'].includes(d.style) && btn(d.style === 'barn' ? 'Other side of the wall' : 'Flip swing', () => { store.pushHistory(); d.swingDir = -(d.swingDir || 1); commit(); }), !['closet', 'passage', 'patio', 'garage', 'open'].includes(d.style) && btn(d.style === 'barn' ? 'Slide the other way' : 'Flip hinge', () => { store.pushHistory(); d.hingeSide = d.hingeSide === 'end' ? 'start' : 'end'; commit(); }), btn('Remove', () => app.remove(), 'danger')))];
  }

  function win(w) {
    return [head(h('h2', {}, 'Window'), back()),
      section('Shape', field('Shape', select({ rect: 'Rectangle', octagon: 'Octagon' }, w.shape || 'rect', (v) => { store.pushHistory(); if (v === 'octagon') w.shape = v; else delete w.shape; commit(); }))),
      section('Size', h('div', { class: 'trio' }, length('Width', () => w.width, (v) => { w.width = v; }, 0.3, 5), length('Height', () => w.height, (v) => { w.height = v; }, 0.3, 3), length('Sill height', () => w.sillHeight, (v) => { w.sillHeight = v; }, 0.05, 2.2))),
      section(null, actions(btn('Remove', () => app.remove(), 'danger')))];
  }

  // ------------------------------------------------------------- rooms

  const WALLS = { x: { auto: 'Best wall', left: 'Left wall', right: 'Right wall' }, y: { auto: 'Best wall', top: 'Top wall', bottom: 'Bottom wall' } };
  const mover = { x: 'auto', y: 'auto' };
  const STOPS = { wall: 'another wall is in the way', stairs: 'the stairs are in the way', angle: 'its wall there is angled. Drag its corners in the floor plan' };
  /** Width or depth of a room, typed in, and the wall that moves for it. */
  function roomSize(r, k) {
    const now = k === 'x' ? r.width : r.depth;
    const label = k === 'x' ? 'Width' : 'Depth';
    const input = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', value: fmt(now, units()), onfocus: (e) => e.target.select(), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
      onchange: (e) => {
        const v = parseLength(e.target.value, defaultFactor(units()));
        if (!Number.isFinite(v) || v <= 0) { toast(`"${e.target.value}" is not a length. Try 410 cm or 12' 1".`); e.target.value = fmt(now, units()); return; }
        const d = store.resizeRoom(r, k, v, mover[k] === 'auto' ? null : mover[k]);
        if (!d.by) { e.target.value = fmt(now, units()); if (d.why) toast(`The ${label.toLowerCase()} cannot change: ${STOPS[d.why]}.`); } else if (d.why) toast(`${label} is now ${fmt(now + d.by, units())}: ${STOPS[d.why]}.`);
        else toast(`The ${d.side} wall moved. Undo puts it back.`);
      } });
    return h('div', { class: 'duo' }, field(label, input), field('Moves', select(WALLS[k], mover[k], (v) => { mover[k] = v; })));
  }

  function roomView(r, names) {
    const meta = roomMeta(store.state, r) || {};
    const inside = (m) => pointInPolygon(m.x, m.y, r.poly);
    const set = (patch) => store.setRoomMeta(r, patch, inside);
    const floor = meta.floorStyle || store.state.settings.floorStyle;
    return [
      head(h('input', { type: 'text', class: 'title-input', value: names.get(r.id), 'aria-label': 'Room name', maxlength: 40, onchange: (e) => set({ name: e.target.value.trim() }) }), h('div', { class: 'actions' }, store.state.selected?.type === 'floor' && btn('Go to room', () => app.focusRoom(r.id), 'small soft'), btn('All rooms', () => app.focusRoom(null), 'small quiet'))),
      section('Size', roomSize(r, 'x'), roomSize(r, 'y'), h('p', { class: 'note' }, `Between wall faces. Floor area ${fmtArea(r.area, units())}. The rooms behind the wall that moves grow or shrink with it.`),
        h('div', { class: 'sec-head' }, h('span', { class: 'note' }, 'Measurements in'), unitSwitch(units(), app.setUnits))),
      section('Match to photos', h('p', { class: 'note' }, meta.guess ? h('strong', {}, 'No photo showed this room, so what you see is a guess. ') : '', `Add one or more photos. Claude compares them with the same view here, and puts doors, windows, furniture and colours right. ${meta.guess && !meta.sized ? 'Its size was guessed too, and is corrected from the photos.' : 'The size stays as it is.'}`),
        h('div', { class: 'actions' }, photoButton('Choose photos', async (f) => { const p = await takePhotos(f); if (p.length) app.matchRoom(r.center, p); }), btn('Remove room', () => app.removeRoom(r.id), 'danger'))),
      section('Floor', field('Finish', select(Object.fromEntries(Object.entries(FLOORS).map(([k, f]) => [k, f.label])), floor, (v) => set({ floorStyle: v, floorColor: null }))),
        h('div', { class: 'swatches' }, color(meta.floorColor || FLOORS[floor]?.color || '#cda57a', (v) => { const m = store.state.roomMeta.find(inside); if (m) m.floorColor = v; else store.state.roomMeta.push({ x: r.center.x, y: r.center.y, floorColor: v }); }), h('span', { class: 'note' }, 'Floor colour'))),
    ];
  }

  function inRoom(room) {
    const items = store.state.furniture.filter((f) => !room || pointInPolygon(f.x, f.y, room.outer));
    const sel = store.state.selected?.id;
    return section(h('div', { class: 'sec-head' }, h('h3', {}, room ? 'In this room' : 'In this home'), btn('Add', () => app.openTab('library'), 'small soft')),
      items.length ? h('ul', { class: 'objects' }, items.map((f) => {
        const bad = findConflicts(f, store.state);
        return h('li', {}, h('button', { type: 'button', 'aria-current': f.id === sel ? 'true' : null, onclick: () => { store.state.selected = { type: 'furniture', id: f.id }; store.emit('selection'); } },
          h('span', {}, h('strong', {}, f.name), h('span', { class: 'note' }, fmtDims([f.width, f.depth], units()))), bad.length ? h('span', { class: 'warn' }, bad[0].text) : null));
      })) : h('p', { class: 'note' }, 'Nothing here yet.'));
  }

  function roomList(rooms, names) {
    if (!rooms.length) {
      return [head(h('h2', {}, 'Rooms')), h('p', { class: 'note pad' }, 'No rooms yet. Add the first one here, draw walls in the Floor plan view, or upload a floor plan picture under Home.')];
    }
    const guessed = rooms.filter((r) => knownOf(r, store.state).guess).length;
    return [head(h('h2', {}, 'Rooms')), h('p', { class: 'note pad' }, 'Sizes are measured between wall faces.'), h('div', { class: 'actions pad' }, btn('Paste room sizes', () => app.pasteSizes())), guessed > 0 && h('p', { class: 'note pad' }, h('strong', {}, `${guessed} ${guessed === 1 ? 'room is' : 'rooms are'} a guess, because no photo showed ${guessed === 1 ? 'it' : 'them'}. `), 'Tap one and add photos to match it to the real room.'),
      h('ul', { class: 'list pad' }, rooms.map((r) => h('li', {}, h('button', { type: 'button', onclick: () => app.focusRoom(r.id) }, h('span', {}, names.get(r.id), knownOf(r, store.state).guess && h('span', { class: 'tag' }, ' No photo')), h('span', { class: 'num' }, fmtDims([r.width, r.depth], units()))))))];
  }

  function render(reason) {
    if (reason === 'move') { live?.(); return; }
    live = null;
    const { selected: s, doors, windows } = store.state;
    const rooms = roomsOf(store.state);
    const names = roomNames(rooms, store.state);
    const room = chosenRoom(rooms, store.state);
    let body = null;
    if (s?.type === 'furniture') { const f = store.getFurniture(s.id); body = f && furniture(f); }
    else if (s?.type === 'wall') { const w = store.getWall(s.id); body = w && wall(w); }
    else if (s?.type === 'door') { const d = doors.find((x) => x.id === s.id); body = d && door(d); }
    else if (s?.type === 'window') { const w = windows.find((x) => x.id === s.id); body = w && win(w); }
    const fill = (id, nodes) => { const el = $(id); const top = el.scrollTop; el.replaceChildren(...nodes.flat(3).filter(Boolean)); el.scrollTop = reason === 'selection' ? 0 : top; };
    fill('tab-objects', [...(body || []), inRoom(room)]);
    fill('tab-room', [...(room ? roomView(room, names) : roomList(rooms, names)), builder.form(room)]);
  }
  return { render };
}

/** A custom piece as shareable data, in centimetres, readable by the paste box. */
export function specToJson(item) {
  const cm = (v) => Math.round(v * 10000) / 100;
  const s = item.spec;
  return {
    name: item.name, width: cm(item.width), depth: cm(item.depth), height: cm(item.height), elevation: cm(item.elevation || 0),
    materials: Object.fromEntries(Object.entries(itemSlots(item)).map(([k, v]) => [k, { kind: v.kind, color: v.color, label: v.label }])),
    parts: s.parts.map((p) => {
      const o = { ...p, p: p.p.map(cm) };
      if (p.d) o.d = p.d.map(cm);
      if (p.pts) o.pts = p.pts.map((q) => q.map(cm));
      for (const k of ['r', 't', 'rad']) if (p[k] !== undefined) o[k] = cm(p[k]);
      return o;
    }),
  };
}
