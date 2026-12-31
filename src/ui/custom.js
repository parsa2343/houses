/**
 * "Any piece": three ways to bring in furniture the library does not have.
 *  - Claude studies a name, link or photo and writes the model
 *  - the maker's own 3D file (.glb), the only route that is exact by construction
 *  - pasted model data, for pages that cannot reach Claude
 */
import { MATERIALS, normaliseSpec } from '../furniture/parts.js';
import { guessModelScale, loadGlb } from '../scene/furnitureBuilder.js';
import { renderPiece } from './thumbs.js';
import { putAsset } from '../state/assets.js';
import { genId } from '../state/store.js';
import { claudeSample } from '../platform.js';
import { parseDimensionsText } from '../utils/dimensionParser.js';
import { fmtDims } from '../utils/units.js';
import { $, h, loadImage, readFile, toast } from './dom.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';

const buildPrompt = ({ text, size, photos, web }) => `You model real furniture for a room planner. Describe one piece as simple solids so it is recognisable as that exact design: right silhouette, right number of legs, cushions, doors and drawers, right joints and materials.

THE PIECE
${text || '(see the attached photo)'}
${size ? `Overall size, given by the owner and final: width ${cm(size.width)} cm, depth ${cm(size.depth)} cm${size.height ? `, height ${cm(size.height)} cm` : ''}.` : 'Overall size: not given.'}
${photos ? 'Photos are attached. Follow their shape, proportions, colours and materials closely.' : ''}
${web ? 'If this is a real product, search the web for the maker\'s published dimensions and materials, and prefer the maker\'s own page.' : 'You cannot browse. Use the dimensions you know for this product.'}
Never invent a source. If you are unsure of a dimension, estimate it from similar pieces and set "confidence" to "estimated".

COORDINATES
Centimetres. Origin on the floor at the centre of the footprint. +x is right, +y is up, +z is towards the front (the side you sit on or open). The lowest point is y = 0. For something that hangs on a wall, model it from y = 0 and put its mounting height in "elevation".

PARTS ("p" = centre [x,y,z], "m" = a key of "materials", optional "rot" = [x,y,z] degrees)
box   {"s":"box","m":"..","p":[..],"d":[w,h,d],"r":edge radius,"puff":0..1}   puff domes the top like a cushion; soft parts want r 3-6, wood 0.2-0.5
cyl   {"s":"cyl","m":"..","p":[..],"d":[w,h,d],"taper":bottom width/top width}   vertical; use rot to lay it down
sph   {"s":"sph","m":"..","p":[..],"d":[w,h,d],"half":true for upper half only}
tor   {"s":"tor","m":"..","p":[..],"d":[w,tube thickness,d]}   flat ring
tube  {"s":"tube","m":"..","pts":[[x,y,z],..],"rad":radius,"straight":true for sharp bends,"closed":true}   bent legs, frames, handles
ext   {"s":"ext","m":"..","p":[..],"plane":"xy"|"xz"|"zy","pts":[[a,b],..],"t":thickness,"smooth":true}   an outline with thickness: shaped arms, table tops, panels
lathe {"s":"lathe","m":"..","p":[..],"pts":[[radius,y],..],"sz":depth/width}   turned legs, pots, shades

RULES
- 15 to 90 parts. Model what you can see: seams between cushions, gaps between doors, handles, stretchers, piping where it defines the piece.
- Parts must touch or overlap slightly; nothing floats. Do not put two faces in exactly the same plane.
- The parts together must span exactly the overall width, depth and height.
- material kind is one of: ${Object.keys(MATERIALS).join(', ')}. Colours are #rrggbb of the real product.

Reply with only this JSON:
{"name":"short product name","width":0,"depth":0,"height":0,"elevation":0,"confidence":"published"|"given"|"estimated","sources":["https://.."],"brand":"maker or shop","price":"price with currency as listed, or empty","url":"product page, or empty","description":"one short factual line: materials, storage, load limit","materials":{"key":{"kind":"..","color":"#rrggbb","label":"Fabric"}},"parts":[]}`;
const cm = (v) => Math.round(v * 1000) / 10;

const ERRORS = {
  rate_limited: 'Claude is busy or your limit is reached. Try again in a while.', not_granted: 'This page was not allowed to use Claude.',
  invalid_json: 'Claude\'s answer was cut off. Try again, or describe a simpler piece.', cancelled: 'Stopped.',
};

export function initCustom(store, { add }) {
  const dlg = $('custom-dialog');
  let photos = [];
  const thumbOf = async () => (photos[0] ? resizeImageToDataUrl(await loadImage(photos[0]), 200, 0.8) : null);
  let draft = null;
  let abort = null;
  let tab = 'claude';

  const text = h('textarea', { rows: 3, id: 'cp-text', placeholder: 'Paste the product link, and the name: Structube Jett coffee table, brown' });
  const dims = h('input', { type: 'text', id: 'cp-dims', placeholder: '211 x 88 x 79 cm, or 83" W x 34 5/8" D x 31" H' });
  const strip = h('div', { class: 'photo-strip' });
  const photoIn = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: async (e) => {
    for (const f of [...e.target.files].slice(0, 4 - photos.length)) {
      try { photos.push(resizeImageToDataUrl(await loadImage(await readFile(f)), 1100, 0.85)); } catch (err) { toast(err.message); }
    }
    e.target.value = '';
    drawStrip();
  } });
  const drawStrip = () => strip.replaceChildren(...photos.map((p, i) => h('button', { type: 'button', 'aria-label': `Remove photo ${i + 1}`, onclick: () => { photos.splice(i, 1); drawStrip(); } }, h('img', { src: p, alt: '' }))));
  const status = h('p', { class: 'note', role: 'status' });
  const go = h('button', { type: 'button', class: 'btn primary', onclick: generate }, 'Model it');
  const stop = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => abort?.abort() }, 'Stop');
  const preview = h('div', { class: 'preview' });
  const paste = h('textarea', { rows: 6, id: 'cp-json', class: 'mono', placeholder: '{"name": …, "parts": […]}' });

  const sizeRow = () => h('div', { class: 'field' }, h('label', { for: 'cp-dims' }, 'Size, if you know it (width × depth × height)'), dims);
  const body = h('div', { class: 'dlg-body' });
  const TABS = { claude: 'Link or photo', file: '3D file', paste: 'Paste model' };

  function typedSize() {
    if (!dims.value.trim()) return null;
    const d = parseDimensionsText(dims.value);
    if (!d) throw new Error('The size could not be read. Write it as width x depth x height, like 211 x 88 x 79 cm.');
    return d;
  }

  async function render() {
    preview.replaceChildren();
    draft = null;
    const nav = h('div', { class: 'seg', role: 'tablist' }, Object.entries(TABS).map(([k, v]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), onclick: () => { tab = k; render(); } }, v)));
    const parts = [];
    if (tab === 'claude') {
      body.replaceChildren(nav, h('p', { class: 'note' }, 'Getting ready.'));
      const sample = await claudeSample();
      if (tab !== 'claude') return;
      parts.push(h('div', { class: 'field' }, h('label', { for: 'cp-text' }, 'Product link or name'), text),
        h('div', { class: 'actions' }, h('label', { class: 'btn' }, 'Add photos', photoIn), strip), sizeRow());
      if (sample) parts.push(h('div', { class: 'actions' }, go, stop), status);
      else {
        parts.push(h('p', { class: 'note' }, 'This page has no direct line to Claude. Copy the request, paste it into a Claude chat with your photos, then bring the answer back under Paste model.'),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: copyPrompt }, 'Copy request'), h('a', { class: 'btn', href: 'https://claude.ai/new', target: '_blank', rel: 'noopener noreferrer' }, 'Open Claude')), status);
      }
    } else if (tab === 'file') {
      parts.push(h('p', { class: 'note' }, 'The closest match to a real product is the maker\'s own file. Many product pages offer a .glb behind "View in 3D" or "View in your room". Its true size is read from the file.'), sizeRow(),
        h('div', { class: 'actions' }, h('label', { class: 'btn primary' }, 'Choose a .glb file', h('input', { type: 'file', accept: '.glb,model/gltf-binary', class: 'sr', onchange: (e) => importFile(e.target.files[0]) }))), status);
    } else {
      parts.push(h('div', { class: 'field' }, h('label', { for: 'cp-json' }, 'Model data (JSON)'), paste), sizeRow(),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: async () => { try { await show(parseJson(paste.value)); } catch (e) { status.textContent = e.message; } } }, 'Show it')), status);
    }
    status.textContent = '';
    body.replaceChildren(nav, ...parts, preview);
  }

  async function copyPrompt() {
    try {
      const p = buildPrompt({ text: text.value.trim(), size: typedSize(), photos: photos.length, web: true });
      await navigator.clipboard.writeText(p);
      status.textContent = photos.length ? 'Copied. Attach your photos in the chat too.' : 'Copied.';
    } catch (e) { status.textContent = e.message; }
  }

  const parseJson = (s) => {
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('There is no model data in that text.');
    try { return JSON.parse(s.slice(a, b + 1)); } catch { throw new Error('The model data is incomplete or damaged. Copy the whole answer.'); }
  };

  async function generate() {
    const what = text.value.trim();
    if (!what && !photos.length) { status.textContent = 'Name the piece or add a photo first.'; text.focus(); return; }
    let size;
    try { size = typedSize(); } catch (e) { status.textContent = e.message; return; }
    const sample = await claudeSample();
    abort = new AbortController();
    go.disabled = true;
    stop.hidden = false;
    preview.replaceChildren();
    const t0 = Date.now();
    const tick = setInterval(() => { status.textContent = `Working on it, ${Math.round((Date.now() - t0) / 1000)} s. A detailed piece can take a minute or two.`; }, 1000);
    status.textContent = 'Working on it.';
    try {
      const limits = await sample.limits().catch(() => ({}));
      const images = limits.images === false ? [] : photos.map(toBlob);
      const web = Boolean(limits.webSearch);
      const raw = await sample.json(buildPrompt({ text: what, size, photos: images.length, web }), { ...(images.length ? { images } : {}), ...(web ? { webSearch: true } : {}), signal: abort.signal });
      await show(raw, size);
      status.textContent = '';
    } catch (e) {
      status.textContent = ERRORS[e?.code] || (e?.name === 'AbortError' ? 'Stopped.' : e?.message || 'That did not work. Try again.');
    } finally {
      clearInterval(tick);
      go.disabled = false;
      stop.hidden = true;
    }
  }

  async function show(raw, size = typedSize()) {
    const spec = normaliseSpec(raw);
    if (size) { spec.width = size.width; spec.depth = size.depth; if (size.height) spec.height = size.height; }
    const urls = (Array.isArray(raw.sources) ? raw.sources : []).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 4);
    const how = size ? 'Size as you typed it.' : raw.confidence === 'published' && urls.length ? 'Size from the published dimensions; check them at' : 'Size is an estimate. Measure or check the product page before you rely on it.';
    draft = {
      name: spec.name, width: spec.width, depth: spec.depth, height: spec.height, elevation: spec.elevation, category: spec.elevation > 0.3 ? 'wall' : 'solid',
      spec: { slots: spec.slots, parts: spec.parts }, specId: genId('spec'), source: { text: how, urls, ...productInfo(raw, text.value), photo: tab === 'claude' ? await thumbOf() : null },
    };
    showDraft(`Modelled from ${spec.parts.length} parts. ${how}${urls.length ? ` ${urls.map((u) => new URL(u).hostname).join(', ')}` : ''}`);
  }

  function showDraft(note) {
    const u = store.state.settings.units;
    let pic = null;
    if (!draft.glb) { try { pic = renderPiece(draft); } catch (e) { status.textContent = `The model could not be drawn: ${e.message}`; return; } }
    preview.replaceChildren(pic ? h('img', { src: pic, alt: `Preview of ${draft.name}` }) : '', h('div', {},
      h('strong', {}, draft.name), h('p', { class: 'num' }, fmtDims([draft.width, draft.depth, draft.height], u)), h('p', { class: 'note' }, note),
      h('button', { type: 'button', class: 'btn primary', onclick: () => { add(draft, draft.category === 'wall' ? 'wall' : 'centre'); dlg.close(); } }, 'Place in room')));
    preview.scrollIntoView({ block: 'nearest' });
  }

  async function importFile(file) {
    if (!file) return;
    status.textContent = 'Reading the file.';
    try {
      const size = typedSize();
      const id = putAsset(genId('glb'), await readFile(file));
      const { size: s } = await loadGlb(id);
      const { factor, unit } = guessModelScale(s);
      const real = { width: s.x * factor, height: s.y * factor, depth: s.z * factor };
      let note = unit === 'metres' ? 'True size, as stored in the file.' : unit === 'unknown units' ? 'The file gives no usable size, so this is a guess. Type the real width.' : `The file is drawn in ${unit}; converted to real size.`;
      if (size) { Object.assign(real, { width: size.width, depth: size.depth, height: size.height || real.height * (size.width / real.width) }); note = 'Size as you typed it.'; }
      draft = { name: file.name.replace(/\.\w+$/, '').replace(/[_-]+/g, ' ').slice(0, 48), glb: id, category: 'solid', ...real, elevation: 0, source: { text: note } };
      status.textContent = '';
      showDraft(note);
    } catch (e) {
      status.textContent = `That file could not be opened. ${e.message}`;
    }
  }

  claudeSample(); // connect early, so the dialog opens ready
  $('custom-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => abort?.abort());
  body.addEventListener('change', (e) => { if (e.target.type === 'file') e.target.value = ''; });
  $('custom-body').append(body);
  return { open(q = '') { if (q) text.value = q; tab = 'claude'; render(); dlg.showModal(); } };
}

const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** What the shop says about the piece; the link the owner pasted wins over one Claude reports. */
function productInfo(raw, typed) {
  const url = typed.match(/https?:\/\/[^\s"'<>]+/)?.[0] || (/^https?:\/\//.test(raw.url) ? raw.url : '');
  return { brand: line(raw.brand, 40), price: line(raw.price, 24), description: line(raw.description, 160), url };
}

function toBlob(dataUrl) {
  const [head, b64] = dataUrl.split(',');
  return new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) });
}
