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
import { initJobs } from './jobs.js';
import { cleanDesign } from '../geometry/doors.js';
import { pictureOfDoor } from './doors.js';
import { $, h, loadImage, readFile, toast } from './dom.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';

const cm = (v) => Math.round(v * 1000) / 10;

const GUIDE = `COORDINATES
Centimetres. Origin on the floor at the centre of the footprint. +x is right, +y is up, +z is towards the front (the side you sit on or open). The lowest point is y = 0. For something that hangs on a wall, model it from y = 0 and put its mounting height in "elevation".

PARTS ("p" = centre [x,y,z], "m" = a key of "materials", optional "rot" = [x,y,z] degrees)
loft  {"s":"loft","m":"..","axis":"x"|"y"|"z","p":[0,0,0],"secs":[[t,a,b,w,h,r],..],"end":rounding of both ends}   a skin over rounded-rectangle sections, for anything that curves or tapers: sofa arms, raked or bowed backs, shaped seats, wedges. t runs along the axis, (a,b) is the section's centre, w x h its size, r its corner radius. Axis y: a = x, b = z. Axis x: a = z, b = y. Axis z: a = x, b = y. Use 3 to 8 sections; r = half the smaller side makes a section fully round. With p = [0,0,0] the sections are in room coordinates
box   {"s":"box","m":"..","p":[..],"d":[w,h,d],"r":edge radius,"bulge":0..1,"puff":0..1}   bulge swells every face like upholstery, puff domes the top. Seat and back cushions: r 4-6, bulge 0.5-0.8, puff 0.2. Wood: r 0.2-0.5, no bulge
pillow{"s":"pillow","m":"..","p":[..],"d":[w,h,d],"pinch":0..1}   throw cushion or bed pillow, thin along its shortest side, with a sewn seam and pointed corners; lean it with rot
cyl   {"s":"cyl","m":"..","p":[..],"d":[w,h,d],"taper":bottom width/top width}   vertical; a leg that narrows downwards has taper 0.5. rot lays it down or splays it: on a leg, z -6 moves the foot to the left, z 6 to the right, x -6 to the front, x 6 to the back
sph   {"s":"sph","m":"..","p":[..],"d":[w,h,d],"half":true for upper half only}
tor   {"s":"tor","m":"..","p":[..],"d":[w,tube thickness,d]}   flat ring
tube  {"s":"tube","m":"..","pts":[[x,y,z],..],"rad":radius,"straight":true for sharp bends,"closed":true}   bent legs, wire, frames, handles, piping
ext   {"s":"ext","m":"..","p":[..],"plane":"xy"|"xz"|"zy","pts":[[a,b],..],"t":thickness,"r":edge radius,"smooth":true for a curved outline,"hole":[[a,b],..]}   an outline with thickness: shaped table tops, side panels, cut-out frames
leaf  {"s":"leaf","m":"..","p":[base x,y,z],"to":[tip x,y,z],"w":full width,"up":[x,y,z] the way its upper side faces,"arch":-0.4..0.4 bow along its length,"fold":0..0.5 crease along the midrib,"shape":"oval"|"fiddle"|"lance"|"blade"|"paddle"|"heart"|"monstera","tone":0..3}   every leaf of a plant, with a material of kind leaf; stalks are tubes of kind foliage, trunks kind bark, earth kind soil. A plant may use up to 220 leaves
lathe {"s":"lathe","m":"..","p":[..],"pts":[[radius,y],..],"sz":depth/width}   turned legs, pots, shades (open shades: go up the outside and stop)

LOOK FIRST
Before writing parts, study the piece and settle:
- its silhouette from the front, from the side and from above: which edges are straight, which bow, slope or taper, and how large the corner radii are
- arms: profile from the front (track, rolled, rounded, flared), whether the top slopes from back to front, thickness, height against the seat
- back: rake angle, thickness at the bottom and the top, straight or curved top edge, one piece or separate cushions
- cushions: how many, how thick, how rounded, how far they overhang; loose pillows
- legs: how many, round or square, tapered or not, where they stand, how far they splay, height of the gap under the piece
Then choose for each part the shape that follows its curve. Use a plain box only for a part that really is a box. A back that leans or an arm that slopes is a loft with moving sections, never an upright box.

EXAMPLE, some parts of a 246 x 95 x 75 cm sofa: an arm whose top slopes and whose front is rounded, a swelling seat cushion, a raked back cushion, a leaning throw pillow, a tapered leg splayed to the front left
{"s":"loft","m":"f","axis":"z","p":[-112,0,0],"end":4,"secs":[[-46,0,39,20,50,6],[-20,-1,38,21,48,8],[20,-1,37,22,46,9],[40,0,36,21,44,9],[47,1,34,18,38,8]]}
{"s":"box","m":"f","p":[-68,37,8],"d":[67.5,17,78],"r":5,"bulge":0.7,"puff":0.25}
{"s":"loft","m":"f","axis":"y","p":[-68,0,0],"end":4,"secs":[[16,0,-37,67.5,19,6],[45,0,-34,67.8,22,8],[62,0,-37,67.5,20,8],[75,0,-40,66,14,6]]}
{"s":"pillow","m":"f","p":[-66,57,-14],"d":[56,33,15],"rot":[-16,0,0]}
{"s":"cyl","m":"l","p":[-108,7,36],"d":[4.5,15,4.5],"taper":0.5,"rot":[-6,0,-6]}

RULES
- 15 to 90 parts. Model what you can see: seams between cushions, gaps between doors, handles, stretchers, piping where it defines the piece.
- Parts must touch or overlap slightly; nothing floats. Do not put two faces in exactly the same plane.
- The parts together must span exactly the overall width, depth and height.
- material kind is one of: ${Object.keys(MATERIALS).join(', ')}. Colours are #rrggbb of the real product, taken from its evenly lit areas.`;

const REPLY = `Reply with only this JSON:
{"study":"two or three short sentences: silhouette, arms, back, cushions, legs","name":"short product name","width":0,"depth":0,"height":0,"elevation":0,"confidence":"published"|"given"|"estimated","sources":["https://.."],"brand":"maker or shop","price":"price with currency as listed, or empty","url":"product page, or empty","description":"one short factual line: materials, storage, load limit","materials":{"key":{"kind":"..","color":"#rrggbb","label":"Fabric"}},"parts":[]}`;

const sizeLine = (size) => (size ? `Overall size, given by the owner and final: width ${cm(size.width)} cm, depth ${cm(size.depth)} cm${size.height ? `, height ${cm(size.height)} cm` : ''}.` : 'Overall size: not given.');

const buildPrompt = ({ text, size, photos, web }) => `You model real furniture for a room planner. Describe one piece as solids so it is recognisable as that exact design: right silhouette and curves, right number and shape of legs, cushions, doors and drawers, right joints and materials.

THE PIECE
${text || '(see the attached photo)'}
${sizeLine(size)}
${photos ? 'Photos are attached. Follow their shape, proportions, colours and materials closely.' : ''}
${web ? 'If this is a real product, search the web for the maker\'s published dimensions and materials, and prefer the maker\'s own page.' : 'You cannot browse. Use the dimensions you know for this product.'}
Never invent a source. If you are unsure of a dimension, estimate it from similar pieces and set "confidence" to "estimated".

${GUIDE}

${REPLY}`;

const fixPrompt = ({ text, size, photos, model }) => `You modelled a real piece of furniture as solids for a room planner. Compare the model with the real piece and correct it.

THE PIECE
${text || '(see the photos)'}
${sizeLine(size)}

IMAGES
The first ${photos === 1 ? 'image is the owner\'s photo' : `${photos} images are the owner's photos`} of the real piece. The last two are pictures of your model: from the front right, then straight from the front. Ignore the room, the light and the camera angle; compare the piece itself.

YOUR MODEL
${JSON.stringify(model)}

Look for differences in this order and fix each one: overall silhouette and proportions; curves and slopes that came out straight, above all arms, back and seat front; number, shape, position and splay of the legs; number, thickness and roundness of cushions and pillows; missing or extra parts; colours and materials. Replace a box with a loft, a bulging box or a pillow wherever the real part is curved. Keep what already matches.

${GUIDE}

Send the whole corrected model with every part, not only the changes. ${REPLY}`;

const DOOR_GUIDE = `THE FACE
Everything is a share of ONE leaf, from 0 to 1, measured from the top left corner of the leaf as the picture shows it: x to the right, y DOWN. Leave the frame round the door out.
panels [[left, top, right, bottom, kind, {"grid":[columns, rows], "arch":0.08}]]
  kind: shaker (flat, sunk, square edges), raised (moulded edge, raised middle), planks (sunk, upright grooves), glass (clear), frost (frosted or patterned glass), mirror, louver (slats). grid only for glass divided by bars; arch only where the top edge is a curve: its rise as a share of the panel's width. Panels never overlap
lines [[x0,y0,x1,y1]]   fine grooves in the face: modern horizontal lines, gaps between planks
boards [[x0,y0,x1,y1,width in cm,thickness in cm]]   boards laid on the face: the Z or K of a barn door, a shelf under a craftsman window
Measure the panels in the picture: how far each edge lies from the edges of the leaf. Usual stiles are 0.14 to 0.18 wide. A flush door has an empty face.
style is single (hinged), french (hinged, mostly glass), double (a pair of hinged leaves), closet (two that slide past each other), bifold (folds in the middle) or barn (hangs from a rail). For double, closet and bifold the face describes one of the two leaves.
width and height are the size of the whole door in cm: for closet, bifold and double the opening it is made for.
material is painted, gloss, wood or metal. handle is lever, knob, pull (short upright bar), long (tall bar), flush or none; lock is true when there is a deadbolt.`;
const DOOR_REPLY = `Reply with only this JSON:
{"study":"two short sentences: how many panels, of what kind, and where","name":"short product name","brand":"maker","shop":"shop of the link","price":"price with currency as listed, or empty","url":"product page, or empty","confidence":"published"|"given"|"estimated","style":"single","width":76,"height":203,"material":"painted","color":"#rrggbb","handle":"lever","handleColor":"#rrggbb","lock":false,"face":{"panels":[],"lines":[],"boards":[]}}`;
const doorPrompt = ({ text, size, photos, web }) => `You describe a real door for a room planner, so exactly that it is recognised as that product: number, place and kind of its panels, its glass, colour and handle.

THE DOOR
${text || '(see the attached photo)'}
${size ? `Size, given by the owner and final: ${cm(size.width)} x ${cm(size.height || size.depth)} cm.` : ''}
${photos ? 'Photos are attached. Measure the panels in them.' : ''}
${web ? 'Search the web for the product: its page, sizes, price and a description of its panels.' : 'You cannot browse. Use what you know of this product.'} Never invent a source or a price: leave them empty when you did not see them.

${DOOR_GUIDE}

${DOOR_REPLY}`;
const doorFix = ({ text, photos, model }) => `You described a real door for a room planner. Compare the drawing made from it with the real door and correct it.

THE DOOR
${text || '(see the photos)'}

The first ${photos === 1 ? 'image is a photo' : `${photos} images are photos`} of the real door. The last one is the drawing, seen from the front. Ignore the room, the light and the angle. Look at the number, place, size and kind of the panels, then the glass and its bars, grooves and boards, then the colour and the handle.

YOUR DESCRIPTION
${JSON.stringify(model)}

${DOOR_GUIDE}

Send the whole description again, corrected. ${DOOR_REPLY}`;

const VIEWS = [[0.62, 0.42, 1], [0, 0.12, 1]];
/** Pictures of a model for Claude to compare, on white: the renderer's background is see-through. */
async function onWhite(url) {
  const img = await loadImage(url);
  const c = h('canvas', { width: img.width, height: img.height });
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.86);
}
const picturesOf = (draft) => Promise.all(VIEWS.map(async (dir) => toBlob(await onWhite(renderPiece(draft, { width: 900, height: 700, dir })))));

/** The corrected model, with what the first pass found out about the product. */
function corrected(first, second) {
  if (!Array.isArray(second?.parts) || second.parts.length < first.parts.length / 2) throw new Error('The corrected model is incomplete.');
  const keep = ['name', 'confidence', 'sources', 'brand', 'price', 'url', 'description', 'elevation'];
  if (first.confidence !== 'estimated') keep.push('width', 'depth', 'height');
  return { ...second, materials: second.materials || first.materials, ...Object.fromEntries(keep.map((k) => [k, first[k]])) };
}

export function initCustom(store, { add, keepDoor, useDoor }) {
  const dlg = $('custom-dialog');
  let photos = [];
  let draft = null;
  const place = (d) => add({ ...d }, d.category === 'wall' ? 'wall' : 'centre');
  const jobs = initJobs({ model: (job, signal) => (job.door ? modelDoor(job, signal) : model(job, signal)), place: (d, job) => (job?.door ? useDoor(d) : place(d)) });
  let tab = 'claude';
  let door = false; // adding a door, not furniture

  const text = h('textarea', { rows: 3, id: 'cp-text', placeholder: 'Paste the product link, and the name: Structube Jett coffee table, brown' });
  const dims = h('input', { type: 'text', id: 'cp-dims', placeholder: '211 x 88 x 79 cm' });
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
  const preview = h('div', { class: 'preview' });
  const paste = h('textarea', { rows: 6, id: 'cp-json', class: 'mono', placeholder: '{"name": …, "parts": […]}' });

  const sizeRow = () => h('div', { class: 'field' }, h('label', { for: 'cp-dims' }, door ? 'Size, if you know it (width × height)' : 'Size, if you know it (width × depth × height)'), dims);
  const body = h('div', { class: 'dlg-body' });
  const TABS = { claude: 'Link or photo', file: '3D file', paste: 'Paste model' };

  function typedSize() {
    if (!dims.value.trim()) return null;
    if (door) {
      const [w, t] = (dims.value.match(/\d+(?:[.,]\d+)?/g) || []).map((v) => Number(v.replace(',', '.')) * (/"|in\b|inch/i.test(dims.value) ? 0.0254 : 0.01));
      if (!(w > 0.3 && t > 1)) throw new Error('The size could not be read. Write it as width x height, like 76 x 203 cm or 30 x 80 in.');
      return { width: w, height: t };
    }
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
      body.replaceChildren(door ? '' : nav, h('p', { class: 'note' }, 'Getting ready.'));
      const sample = await claudeSample();
      if (tab !== 'claude') return;
      parts.push(h('div', { class: 'field' }, h('label', { for: 'cp-text' }, 'Product link or name'), text),
        door && h('p', { class: 'note' }, 'Many shops keep their pictures from being read by a link alone. Add a photo or a screenshot of the door for the closest match.'),
        h('div', { class: 'actions' }, h('label', { class: 'btn' }, 'Add photos', photoIn), strip), sizeRow());
      if (sample || door) parts.push(h('div', { class: 'actions' }, go), status);
      else {
        parts.push(h('p', { class: 'note' }, 'This page has no direct line to Claude. Copy the request, paste it into a Claude chat with your photos, then bring the answer back under Paste model.'),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: copyPrompt }, 'Copy request'), h('a', { class: 'btn', href: 'https://claude.ai/new', target: '_blank', rel: 'noopener noreferrer' }, 'Open Claude')), status);
      }
    } else if (tab === 'file') {
      parts.push(h('p', { class: 'note' }, 'The closest match to a real product is the maker\'s own file. Many product pages offer a .glb behind "View in 3D" or "View in your room". Its true size is read from the file.'), sizeRow(),
        h('div', { class: 'actions' }, h('label', { class: 'btn primary' }, 'Choose a .glb file', h('input', { type: 'file', accept: '.glb,model/gltf-binary', class: 'sr', onchange: (e) => importFile(e.target.files[0]) }))), status);
    } else {
      parts.push(h('div', { class: 'field' }, h('label', { for: 'cp-json' }, 'Model data (JSON)'), paste), sizeRow(),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => { try { show(parseJson(paste.value)); } catch (e) { status.textContent = e.message; } } }, 'Show it')), status);
    }
    status.textContent = '';
    body.replaceChildren(...(door ? [] : [nav]), ...parts.filter(Boolean), preview);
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

  function generate() {
    const what = text.value.trim();
    if (!what && !photos.length) { status.textContent = door ? 'Paste a link, name the door or add a photo first.' : 'Name the piece or add a photo first.'; text.focus(); return; }
    let size;
    try { size = typedSize(); } catch (e) { status.textContent = e.message; return; }
    jobs.add({ name: titleOf(what, door), text: what, photos, size, door });
    text.value = dims.value = '';
    photos = [];
    drawStrip();
    dlg.close();
  }

  /** One job: a first model, then, with photos, a second look at how it compares. */
  async function model(job, signal) {
    const { photos: pics, size } = job;
    const sample = await claudeSample();
    if (!sample) throw new Error('This page cannot reach Claude right now.');
    const limits = await sample.limits().catch(() => ({}));
    const most = limits.images ? limits.images.maxCount || 6 : 0;
    const images = pics.slice(0, most).map(toBlob);
    if (!job.text && !images.length) throw new Error('Photos cannot be sent to Claude here. Add the piece by name or link.');
    const web = Boolean(limits.webSearch);
    const compare = images.length > 0 && most > 2;
    let length = 0;
    job.step('Studying the piece', compare ? 0.3 : 0.4, web ? 75 : 50);
    const first = await sample.json(buildPrompt({ text: job.text, size, photos: images.length, web }), {
      ...(images.length ? { images } : {}), ...(web ? { webSearch: true } : {}), modelTier: 'complex', signal,
      onText: ({ text: t }) => {
        if (!t.includes('{')) return;
        if (!length) job.step('Building', compare ? 0.6 : 0.97, 45);
        length = t.length;
        job.seen = length / 8000;
      },
    });
    const photo = pics[0] ? resizeImageToDataUrl(await loadImage(pics[0]), 200, 0.8) : null;
    const about = { size, typed: job.text, photo };
    let made = makeDraft(first, about);
    if (compare && !signal.aborted) {
      job.step('Comparing with the photo', 0.97, 90);
      try {
        const own = images.slice(0, most - 2);
        const second = await sample.json(fixPrompt({ text: job.text, size, photos: own.length, model: first }), {
          images: [...own, ...await picturesOf(made)], modelTier: 'complex', signal, onText: ({ text: t }) => { if (t.includes('{')) job.seen = t.length / (length || 8000); },
        });
        const better = makeDraft(corrected(first, second), about);
        renderPiece(better);
        made = better;
      } catch (e) { if (!signal.aborted) console.warn('Kept the first model:', e?.code || e?.message); }
    }
    let pic;
    try { pic = renderPiece(made); } catch (e) { throw new Error(`The model could not be drawn: ${e.message}`); }
    return { draft: made, pic, note: `Ready, ${fmtDims([made.width, made.depth, made.height], store.state.settings.units)}${size || first.confidence === 'published' ? '' : ' (estimated)'}` };
  }

  /** A door: its design, then, with photos, a second look at the drawing beside them. It is kept in the catalogue. */
  async function modelDoor(job, signal) {
    const sample = await claudeSample();
    if (!sample) throw new Error('This page cannot reach Claude right now.');
    const limits = await sample.limits().catch(() => ({}));
    const most = limits.images ? limits.images.maxCount || 6 : 0;
    const images = job.photos.slice(0, most).map(toBlob);
    if (!job.text && !images.length) throw new Error('Photos cannot be sent to Claude here. Add the door by name or link.');
    const web = Boolean(limits.webSearch);
    const compare = images.length > 0 && most > 1;
    job.step('Studying the door', compare ? 0.6 : 0.97, web ? 60 : 30);
    const id = genId('door');
    const finish = (raw) => {
      const d = cleanDesign({ ...raw, id, kind: raw.material || raw.kind, ...productInfo(raw, job.text), ...(job.size || {}) });
      return d;
    };
    const first = await sample.json(doorPrompt({ text: job.text, size: job.size, photos: images.length, web }), { ...(images.length ? { images } : {}), ...(web ? { webSearch: true } : {}), modelTier: 'complex', signal });
    let made = finish(first);
    if (compare && !signal.aborted) {
      job.step('Comparing with the photo', 0.97, 40);
      try {
        const own = images.slice(0, most - 1);
        const second = await sample.json(doorFix({ text: job.text, photos: own.length, model: first }), { images: [...own, toBlob(await onWhite(pictureOfDoor(made, { width: 700, height: 900, dir: [0, 0, 1] })))], modelTier: 'complex', signal });
        if (second?.face) made = finish({ ...second, ...Object.fromEntries(['name', 'brand', 'shop', 'price', 'url', 'width', 'height'].map((k) => [k, first[k]])) });
      } catch (e) { if (!signal.aborted) console.warn('Kept the first door:', e?.code || e?.message); }
    }
    const pic = job.photos[0] ? resizeImageToDataUrl(await loadImage(job.photos[0]), 260, 0.8) : pictureOfDoor(made);
    if (!signal.aborted) keepDoor({ ...made, photo: pic });
    return { draft: made, pic, note: `Ready, ${fmtDims([made.width, made.height], store.state.settings.units)}${job.size || first.confidence === 'published' ? '' : ' (estimated)'}` };
  }

  function makeDraft(raw, { size, typed, photo }) {
    const spec = normaliseSpec(raw);
    if (size) { spec.width = size.width; spec.depth = size.depth; if (size.height) spec.height = size.height; }
    const urls = (Array.isArray(raw.sources) ? raw.sources : []).filter((u) => typeof u === 'string' && /^https?:\/\/\w[\w.-]*\.\w+([/?#]|$)/.test(u)).slice(0, 4);
    const how = size ? 'Size as you typed it.' : raw.confidence === 'published' && urls.length ? 'Size from the published dimensions; check them at' : 'Size is an estimate. Measure or check the product page before you rely on it.';
    return {
      name: spec.name, width: spec.width, depth: spec.depth, height: spec.height, elevation: spec.elevation, category: spec.elevation > 0.3 ? 'wall' : 'solid', x: 0, y: 0,
      spec: { slots: spec.slots, parts: spec.parts }, specId: genId('spec'), source: { text: how, urls, ...productInfo(raw, typed), photo },
    };
  }

  function show(raw) {
    draft = makeDraft(raw, { size: typedSize(), typed: text.value, photo: null });
    const { text: how, urls } = draft.source;
    showDraft(`Modelled from ${draft.spec.parts.length} parts. ${how}${urls.length ? ` ${urls.map((u) => new URL(u).hostname).join(', ')}` : ''}`);
  }

  function showDraft(note) {
    const u = store.state.settings.units;
    let pic = null;
    if (!draft.glb) { try { pic = renderPiece(draft); } catch (e) { status.textContent = `The model could not be drawn: ${e.message}`; return; } }
    preview.replaceChildren(pic ? h('img', { src: pic, alt: `Preview of ${draft.name}` }) : '', h('div', {},
      h('strong', {}, draft.name), h('p', { class: 'num' }, fmtDims([draft.width, draft.depth, draft.height], u)), h('p', { class: 'note' }, note),
      h('button', { type: 'button', class: 'btn primary', onclick: () => { place(draft); dlg.close(); } }, 'Place in room')));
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
  body.addEventListener('change', (e) => { if (e.target.type === 'file') e.target.value = ''; });
  $('custom-body').append(body);
  return { open(q = '', forDoor = false) {
    if (door !== forDoor) { text.value = dims.value = ''; photos = []; drawStrip(); }
    door = forDoor;
    $('custom-title').textContent = door ? 'Add a door' : 'Add from any shop';
    text.placeholder = door ? 'Paste the product link, and the name: Masonite Logan 2-panel interior door' : 'Paste the product link, and the name: Structube Jett coffee table, brown';
    dims.placeholder = door ? '76 x 203 cm or 30 x 80 in' : '211 x 88 x 79 cm';
    go.textContent = door ? 'Add it' : 'Model it';
    if (q) text.value = q;
    tab = 'claude';
    render();
    dlg.showModal();
  } };
}

/** What to call a piece until its model is ready: the words typed, else the end of the link. */
function titleOf(typed, door = false) {
  const words = typed.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();
  if (words) return words.slice(0, 60);
  if (!typed) return door ? 'Door from your photo' : 'Piece from your photo';
  try {
    const u = new URL(typed.match(/https?:\/\/\S+/)[0]);
    const slug = decodeURIComponent(u.pathname).split('/').filter((s) => /[a-z]{3}/i.test(s)).pop();
    return (slug?.replace(/\.\w+$/, '').replace(/[-_+]+/g, ' ').trim() || u.hostname).slice(0, 60);
  } catch { return typed.slice(0, 60); }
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
