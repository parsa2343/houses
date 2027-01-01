/** "From photos": add pictures of one or more rooms, mark something of known size, get the rooms in 3D and on the plan. */
import { REFERENCES, farWall, plainRoom, planFrom, readRoom, roomPrompt } from '../cv/roomFromPhotos.js';
import { analyzeRoomPhotos, resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { claudeSample } from '../platform.js';
import { defaultFactor, fmt, parseLength } from '../utils/units.js';
import { field, h, loadImage, readFile, select, toast } from './dom.js';
import { track } from './progress.js';

const MOST = 6; // photos of one room
const WHY = {
  usage_limit: 'Your Claude usage limit is reached. Try again when it resets.', rate_limited: 'Claude is busy. Try again in a minute.',
  image_rejected: 'One of the photos could not be used. Try another one.', not_authorized: 'This page may not ask Claude. Allow it when the page asks, then try again.',
};

export function initRoomPhotos(store, app) {
  const dlg = h('dialog', { id: 'photos-dialog', 'aria-labelledby': 'photos-title' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'photos-title' }, 'Rooms from photos'), h('button', { type: 'button', class: 'btn small', onclick: () => dlg.close() }, 'Close')), body);
  document.body.append(dlg);

  let rooms = [{ name: '', photos: [] }];
  let open = null; // the photo being marked
  let furnish = true;
  let busy = null;
  let bar = null;
  let ready = null;
  let note = '';
  const say = (t) => { note = t; const n = body.querySelector('[role=status]'); if (n) n.textContent = t; };

  async function add(room, files) {
    for (const f of files.slice(0, MOST - room.photos.length)) {
      try {
        const url = resizeImageToDataUrl(await loadImage(await readFile(f)), 1500, 0.88);
        const img = await loadImage(url);
        room.photos.push({ url, img, ref: null, cm: null, mark: [{ x: 0.38, y: 0.45 }, { x: 0.62, y: 0.55 }], far: false, quad: [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.75, y: 0.7 }, { x: 0.25, y: 0.7 }] });
      } catch { toast(`${f.name} could not be read. Use JPG, PNG or WebP.`); }
    }
    if (!room.photos.includes(open)) open = room.photos[0] || open;
    render();
  }

  const lengthOf = (p) => (p.ref === 'other' ? p.cm : REFERENCES[p.ref]?.cm) || null;

  /** The photo with its dots. Dragging shows a magnified view, so an edge can be hit exactly. */
  function marker(p) {
    const NS = 'http://www.w3.org/2000/svg';
    const [W, H] = [p.img.width, p.img.height];
    const el = (n, at) => { const e = document.createElementNS(NS, n); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); return e; };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'mark' });
    const k = W / 520;
    const line = el('polyline', { class: 'mark-line', 'stroke-width': 3 * k });
    const wall = el('polygon', { class: 'mark-wall', 'stroke-width': 2.5 * k });
    const lens = h('canvas', { width: 220, height: 220, class: 'lens', hidden: true });
    const dots = [];
    const draw = () => {
      line.setAttribute('points', p.mark.map((q) => `${q.x * W},${q.y * H}`).join(' '));
      wall.setAttribute('points', p.quad.map((q) => `${q.x * W},${q.y * H}`).join(' '));
      for (const { g, q } of dots) g.setAttribute('transform', `translate(${q.x * W} ${q.y * H})`);
    };
    const dot = (q, cls, label) => {
      const g = el('g', { class: `mark-dot ${cls}`, tabindex: 0, role: 'button', 'aria-label': label });
      g.append(el('circle', { r: 24 * k, class: 'hit' }), el('circle', { r: 9 * k, 'stroke-width': 3 * k, class: 'ring' }), el('circle', { r: 1.8 * k }));
      const to = (x, y) => { q.x = Math.max(0, Math.min(1, x)); q.y = Math.max(0, Math.min(1, y)); draw(); };
      let off = null;
      g.addEventListener('pointerdown', (e) => { const r = svg.getBoundingClientRect(); off = { x: q.x - (e.clientX - r.left) / r.width, y: q.y - (e.clientY - r.top) / r.height }; g.setPointerCapture(e.pointerId); e.preventDefault(); });
      g.addEventListener('pointermove', (e) => {
        if (!off) return;
        const r = svg.getBoundingClientRect();
        to((e.clientX - r.left) / r.width + off.x, (e.clientY - r.top) / r.height + off.y);
        const c = lens.getContext('2d');
        const s = 34 * k;
        c.fillStyle = '#222'; c.fillRect(0, 0, 220, 220);
        c.drawImage(p.img, q.x * W - s, q.y * H - s, s * 2, s * 2, 0, 0, 220, 220);
        c.strokeStyle = '#ff2fa8'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(110, 80); c.lineTo(110, 140); c.moveTo(80, 110); c.lineTo(140, 110); c.stroke();
        lens.hidden = false;
        lens.classList.toggle('right', q.x < 0.5);
      });
      const end = () => { off = null; lens.hidden = true; };
      g.addEventListener('pointerup', end);
      g.addEventListener('pointercancel', end);
      g.addEventListener('keydown', (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (m) { e.preventDefault(); to(q.x + (m[0] * (e.shiftKey ? 10 : 1)) / W, q.y + (m[1] * (e.shiftKey ? 10 : 1)) / H); } });
      dots.push({ g, q });
      return g;
    };
    if (p.far) svg.append(wall, ...p.quad.map((q, i) => dot(q, 'far', `Far wall, ${['top left', 'top right', 'bottom right', 'bottom left'][i]} corner`)));
    if (p.ref) svg.append(line, dot(p.mark[0], '', 'First end of the known length'), dot(p.mark[1], '', 'Second end of the known length'));
    draw();
    return h('div', { class: 'mark-box' }, h('img', { src: p.url, alt: 'Photo to mark' }), svg, lens);
  }

  function render() {
    const u = store.state.settings.units;
    if (busy) {
      body.replaceChildren(h('p', { role: 'status' }, note), bar.copy(), h('p', { class: 'note' }, 'You can close this and carry on. It opens again when the room is ready.'), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => { busy.abort(); busy = null; bar.done(); note = 'Stopped.'; render(); } }, 'Stop')));
      return;
    }
    if (ready) {
      body.replaceChildren(h('p', { role: 'status' }, note), ready.guessed.length ? h('p', { class: 'note' }, `Not visible in the photos, so estimated: ${ready.guessed.join('; ')}.`) : '',
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: async () => { if (!(await app.leave())) return; const r = ready; ready = null; note = ''; dlg.close(); app.openRooms(r.plan); toast('Walls, doors and sizes can be changed in the Floor plan view. Undo brings your last plan back.', 7000); } }, 'Open in 3D'), h('button', { type: 'button', class: 'btn', onclick: () => { ready = null; note = ''; render(); } }, 'Back to the photos')));
      return;
    }
    const marked = open && open.ref;
    body.replaceChildren(...[
      h('p', { class: 'note' }, 'Take photos from corners or doorways, with floor and ceiling in view. In at least one photo of each room, mark something whose size you know. Claude gets the photos to measure the room.'),
      ...rooms.map((r, i) => h('section', { class: 'photo-room' },
        h('div', { class: 'row' }, h('input', { type: 'text', value: r.name, placeholder: `Room ${i + 1}, for example Living room`, 'aria-label': `Name of room ${i + 1}`, oninput: (e) => { r.name = e.target.value; } }),
          rooms.length > 1 && h('button', { type: 'button', class: 'btn small', onclick: () => { rooms.splice(i, 1); if (r.photos.includes(open)) open = rooms[0].photos[0] || null; render(); } }, 'Remove')),
        h('div', { class: 'photo-strip big' }, r.photos.map((p, k) => h('button', { type: 'button', class: p === open ? 'on' : '', 'aria-label': `Photo ${k + 1}${p.ref ? ', marked' : ''}`, onclick: () => { open = p; render(); } }, h('img', { src: p.url, alt: '' }), p.ref && h('span', { class: 'tick' }, '✓'))),
          r.photos.length < MOST && h('label', { class: 'btn' }, r.photos.length ? 'Add' : 'Add photos', h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; add(r, f); } }))))),
      rooms.length < 6 && rooms.at(-1).photos.length > 0 && h('button', { type: 'button', class: 'btn small start', onclick: () => { rooms.push({ name: '', photos: [] }); render(); } }, 'Add another room'),
      open && h('section', { class: 'photo-room' },
        field('Known size in this photo', select({ '': 'Choose what to measure by…', ...Object.fromEntries(Object.entries(REFERENCES).map(([k, r]) => [k, r.cm && !k.startsWith('tv') ? r.label.replace(/\(.*\)/, `(${fmt(r.cm / 100, u)})`) : r.label])) }, open.ref || '', (v) => { open.ref = v || null; render(); })),
        open.ref === 'other' && field('Its real length', h('input', { type: 'text', value: open.cm ? fmt(open.cm / 100, u) : '', placeholder: fmt(1.2, u), onchange: (e) => { const v = parseLength(e.target.value, defaultFactor(u)); if (v > 0.02 && v < 30) open.cm = v * 100; else { open.cm = null; toast('That length could not be read.'); } } })),
        marked && h('p', { class: 'note' }, `${REFERENCES[open.ref].how} Something on or near the far wall works best.`),
        marker(open),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: open.far, onchange: (e) => { open.far = e.target.checked; render(); } }), 'Mark the corners of the far wall too, for a closer fit'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn small', onclick: () => { for (const r of rooms) r.photos = r.photos.filter((p) => p !== open); open = rooms.flatMap((r) => r.photos)[0] || null; render(); } }, 'Remove this photo'))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: furnish, onchange: (e) => { furnish = e.target.checked; } }), 'Place furniture like that in the photos'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', disabled: !rooms.some((r) => r.photos.length), onclick: build }, 'Build in 3D')),
      h('p', { class: 'note', role: 'status' }, note),
    ].filter(Boolean));
  }

  /** The photo as Claude gets it, with the known length drawn in. */
  async function picture(p) {
    const k = Math.min(1, 1400 / Math.max(p.img.width, p.img.height));
    const c = h('canvas', { width: Math.round(p.img.width * k), height: Math.round(p.img.height * k) });
    const g = c.getContext('2d');
    g.drawImage(p.img, 0, 0, c.width, c.height);
    if (lengthOf(p)) {
      g.strokeStyle = g.fillStyle = '#ff2fa8';
      g.lineWidth = Math.max(2, c.width / 450);
      g.beginPath(); g.moveTo(p.mark[0].x * c.width, p.mark[0].y * c.height); g.lineTo(p.mark[1].x * c.width, p.mark[1].y * c.height); g.stroke();
      for (const q of p.mark) { g.beginPath(); g.arc(q.x * c.width, q.y * c.height, g.lineWidth * 2, 0, 7); g.fill(); }
    }
    return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
  }

  const wallOf = (p) => {
    if (!p.far || !lengthOf(p)) return null;
    const [W, H] = [p.img.width, p.img.height];
    const px = (q) => ({ x: q.x * W, y: q.y * H });
    const w = farWall(p.quad.map(px), p.mark.map(px), lengthOf(p) / 100, W, H);
    return w && w.width > 0.8 && w.width < 25 && w.height > 1.5 && w.height < 8 ? w : null;
  };

  async function oneRoom(room, sample, most, signal) {
    // The first photo sets the directions, so it is one that has a known size
    const photos = [...room.photos].sort((a, b) => Boolean(wallOf(b)) - Boolean(wallOf(a)) || Boolean(lengthOf(b)) - Boolean(lengthOf(a))).slice(0, most || MOST);
    const at = photos.findIndex(wallOf);
    const wall = at < 0 ? null : { ...wallOf(photos[at]), photo: at + 1 };
    if (!sample) {
      if (!wall) throw new Error('Claude cannot be reached from this page, so mark the corners of the far wall too. That gives a plain room of the right size.');
      const look = analyzeRoomPhotos(photos.map((p) => p.img));
      return { ...plainRoom(wall, room.name || 'Room'), wallColor: look?.wallColor || null, floorColor: look?.floorColor || null };
    }
    const marks = photos.map((p, i) => lengthOf(p) && ({ photo: i + 1, label: p.ref === 'other' ? 'an object the owner measured' : REFERENCES[p.ref].label, cm: Math.round(lengthOf(p) * 10) / 10, from: p.mark[0], to: p.mark[1] })).filter(Boolean);
    const raw = await sample.json(roomPrompt({ name: room.name.trim().slice(0, 40), photos: photos.length, marks, wall }), { images: await Promise.all(photos.map(picture)), modelTier: 'complex', signal });
    return readRoom(raw?.outline ? raw : raw?.data ?? raw, room.name.trim());
  }

  async function build() {
    const used = rooms.filter((r) => r.photos.length);
    const bare = used.find((r) => !r.photos.some(lengthOf));
    if (bare) { open = bare.photos.includes(open) ? open : bare.photos[0]; note = `Choose a known size and place its two dots${used.length > 1 ? ` in a photo of ${bare.name || `room ${rooms.indexOf(bare) + 1}`}` : ''} first.`; render(); return; }
    const run = new AbortController();
    busy = run;
    bar = track('Measuring the rooms');
    bar.step('Measuring the rooms from your photos', 0.96, 60);
    note = `Measuring ${used.length === 1 ? 'the room' : `${used.length} rooms`} from your photos. This can take a minute or two.`;
    render();
    try {
      const s = await claudeSample();
      const limits = s && await s.limits().catch(() => ({}));
      const sample = limits?.images ? s : null;
      const made = await Promise.all(used.map((r) => oneRoom(r, sample, limits?.images?.maxCount, run.signal)));
      if (run.signal.aborted) return;
      const plan = planFrom(made, { furnish });
      const u = store.state.settings.units;
      const sizes = made.map((r) => { const xs = r.outline.map((p) => p.x); const ys = r.outline.map((p) => p.y); return `${r.name}, ${fmt(Math.max(...xs) - Math.min(...xs), u)} × ${fmt(Math.max(...ys) - Math.min(...ys), u)}`; });
      ready = { plan, guessed: [...new Set(made.flatMap((r) => r.guessed)), ...(made.length > 1 ? ['how the rooms connect: they stand side by side'] : [])] };
      note = `Ready: ${sizes.join('; ')}.${plan.furniture.length ? ` ${plan.furniture.length} ${plan.furniture.length === 1 ? 'piece' : 'pieces'} of furniture.` : ''}`;
    } catch (e) {
      if (run.signal.aborted) return;
      run.abort();
      console.warn('Rooms from photos:', e?.code || '', e?.message);
      note = WHY[e?.code] || (e?.code ? 'Claude could not read these photos. Try again, or add a clearer photo.' : e.message);
    }
    if (busy === run) { busy = null; bar.done(); }
    render();
    if (!dlg.open) dlg.showModal();
  }

  return { open() { claudeSample(); render(); dlg.showModal(); } };
}
