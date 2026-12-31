/** "Design a house": a listing link, its text and pictures in; every storey with its stairs out. */
import { furnish, furnishPrompt, houseFrom, housePrompt, readLink } from '../cv/houseFromListing.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { claudeSample } from '../platform.js';
import { fmt } from '../utils/units.js';
import { field, h, loadImage, readFile, toast } from './dom.js';

const MOST = 24;
const WHY = {
  usage_limit: 'Your Claude usage limit is reached. Try again when it resets.', rate_limited: 'Claude is busy or your limit is reached. Try again in a while.',
  image_rejected: 'One of the pictures could not be used. Remove it and try again.', not_authorized: 'This page may not ask Claude. Allow it when the page asks, then try again.',
  not_granted: 'This page was not allowed to use Claude.', invalid_json: 'The answer was cut off. Try again, or with fewer pictures.', session_expired: 'Sign in to Claude again, then try again.',
};
const FROM = { listing: 'Room sizes are from the listing.', owner: 'Room sizes are from what you gave.', pictures: 'No room sizes were found, so they are measured from the pictures.', estimated: 'No room sizes were found, so they are estimates. Paste the listing\'s room table for the real ones.' };

export function initHouse(store, app) {
  const dlg = h('dialog', { id: 'house-dialog', 'aria-labelledby': 'house-title' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'house-title' }, 'Design a house'), h('button', { type: 'button', class: 'btn small', onclick: () => dlg.close() }, 'Close')), body);
  document.body.append(dlg);

  const given = { link: '', notes: '', pictures: [], furnish: true };
  let busy = null;
  let ready = null;
  let note = '';
  const say = (t) => { note = t; const n = body.querySelector('[role=status]'); if (n) n.textContent = t; };

  async function add(files) {
    for (const f of files.filter((q) => q.type.startsWith('image/')).slice(0, MOST - given.pictures.length)) {
      try { const url = resizeImageToDataUrl(await loadImage(await readFile(f)), 1500, 0.88); given.pictures.push({ url, img: await loadImage(url) }); } catch { toast(`${f.name} could not be read. Use JPG, PNG or WebP.`); }
    }
    render();
  }
  dlg.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !busy && !ready) { e.preventDefault(); add(f); } });

  function render() {
    if (busy) {
      body.replaceChildren(h('p', { role: 'status' }, note), h('div', { class: 'progress-line' }), h('p', { class: 'note' }, 'You can close this and carry on. It opens again when the house is ready.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => { busy.abort(); busy = null; note = 'Stopped.'; render(); } }, 'Stop')));
      return;
    }
    if (ready) {
      const { house } = ready;
      const u = store.state.settings.units;
      body.replaceChildren(...[
        h('p', { role: 'status' }, note),
        ...house.work.map((w, i) => h('section', { class: 'photo-room' }, h('h3', {}, house.levels[i].name), h('p', { class: 'note' }, w.rooms.map((r) => `${r.name} ${fmt(r.x1 - r.x0 - 0.12, u)} × ${fmt(r.y1 - r.y0 - 0.12, u)}`).join(', ')))),
        house.report.guessed.length && h('p', { class: 'note' }, `Not shown anywhere, so estimated: ${house.report.guessed.join('; ')}.`),
        house.report.sources.length && h('p', { class: 'note' }, 'Found on ', ...house.report.sources.flatMap((s, i) => [i ? ', ' : '', h('a', { href: s, target: '_blank', rel: 'noopener noreferrer' }, new URL(s).hostname.replace(/^www\./, ''))])),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => { ready = null; note = ''; dlg.close(); app.openRooms({ levels: house.levels, level: house.level, settings: house.settings }); toast('Switch storeys on the right, or take the stairs in Walk. Undo brings your last plan back.', 7000); } }, 'Open in 3D'),
          h('button', { type: 'button', class: 'btn', onclick: () => { ready = null; note = ''; render(); } }, 'Change what I gave')),
      ].filter(Boolean));
      return;
    }
    body.replaceChildren(...[
      field('Listing link or Centris number', h('input', { type: 'text', inputmode: 'url', value: given.link, placeholder: 'https://www.centris.ca/…', oninput: (e) => { given.link = e.target.value; } })),
      h('p', { class: 'note' }, 'Claude looks the listing up. Its photos and room table often cannot be reached from here, so add them below for a closer match: screenshots work.'),
      h('div', { class: 'photo-room' }, h('div', { class: 'photo-strip big' }, given.pictures.map((p, i) => h('button', { type: 'button', 'aria-label': `Remove picture ${i + 1}`, title: 'Remove', onclick: () => { given.pictures.splice(i, 1); render(); } }, h('img', { src: p.url, alt: '' }), h('span', { class: 'tick' }, '×'))),
        given.pictures.length < MOST && h('label', { class: 'btn' }, given.pictures.length ? 'Add more' : 'Add pictures', h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; add(f); } }))),
        h('p', { class: 'note' }, `Rooms, stairs, the outside, floor plans of any storey, the room table. Up to ${MOST}.`)),
      field('Room sizes or anything else you know', h('textarea', { rows: 4, placeholder: 'Paste the listing\'s text, or write for example: ground floor kitchen 12 × 10 ft, finished basement', oninput: (e) => { given.notes = e.target.value; } }, given.notes)),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: given.furnish, onchange: (e) => { given.furnish = e.target.checked; } }), 'Furnish the rooms'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: build }, 'Build the house')),
      h('p', { class: 'note', role: 'status' }, note),
    ].filter(Boolean));
  }

  /** The numbered pictures, several on one sheet when there are more than Claude takes at once. */
  function sheets(most) {
    const per = Math.ceil(given.pictures.length / most);
    const cols = per > 4 ? 3 : per > 1 ? 2 : 1;
    const out = [];
    for (let i = 0; i < given.pictures.length; i += per) {
      const set = given.pictures.slice(i, i + per);
      const rows = Math.ceil(set.length / cols);
      const one = per === 1 && set[0].img;
      const k = one ? Math.min(1, 1400 / Math.max(one.width, one.height)) : 1;
      const [cw, ch] = one ? [one.width * k, one.height * k] : [1500 / cols, 1125 / cols];
      const c = h('canvas', { width: Math.round(cw * cols), height: Math.round(ch * rows) });
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      set.forEach(({ img }, j) => {
        const s = Math.min(cw / img.width, ch / img.height);
        const [x, y] = [(j % cols) * cw, Math.floor(j / cols) * ch];
        g.drawImage(img, x + (cw - img.width * s) / 2, y + (ch - img.height * s) / 2, img.width * s, img.height * s);
        g.fillStyle = '#14573f'; g.fillRect(x, y, 44, 34);
        g.fillStyle = '#fff'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + j + 1), x + 22, y + 18);
      });
      out.push(new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88)));
    }
    return Promise.all(out);
  }

  async function build() {
    const link = given.link.trim() ? readLink(given.link) : null;
    const stop = (t) => { note = t; render(); };
    if (given.link.trim() && !link) { stop('That does not look like a link. Copy the whole address of the listing, or its Centris number.'); return; }
    if (!link && !given.pictures.length && given.notes.trim().length < 20) { stop('Add a listing link, pictures, or the room sizes first.'); return; }
    const run = new AbortController();
    busy = run;
    note = link ? 'Looking up the listing and working out the rooms. This can take a few minutes.' : 'Working out the rooms. This can take a few minutes.';
    render();
    try {
      const sample = await claudeSample();
      if (!sample) throw new Error('Claude cannot be reached from this page. Open it in Claude to design a house from a listing.');
      const limits = await sample.limits().catch(() => ({}));
      const most = limits?.images ? limits.images.maxCount || 6 : 0;
      if (!most && given.pictures.length && !link && given.notes.trim().length < 20) throw new Error('Pictures cannot be sent to Claude here. Paste the room sizes in place of them.');
      const web = Boolean(limits?.webSearch && link);
      const images = most ? await sheets(most) : [];
      const pictures = images.length ? given.pictures.length : 0;
      const ask = { ...(images.length ? { images } : {}), modelTier: 'complex', signal: run.signal };
      let raw = await sample.json(housePrompt({ link, notes: given.notes.trim().slice(0, 8000), pictures, web }), { ...ask, ...(web ? { webSearch: true } : {}) });
      if (run.signal.aborted) return;
      raw = raw?.storeys ? raw : raw?.data ?? raw;
      const house = houseFrom(raw);
      let bare = 0;
      if (given.furnish) {
        say(`The rooms stand. Furnishing ${house.levels.length === 1 ? 'them' : `${house.levels.length} storeys`} now.`);
        await Promise.all(house.levels.map(async (l, i) => {
          try { if (!furnish(house, i, await sample.json(furnishPrompt(house, i, pictures), ask))) bare++; } catch (e) { if (!run.signal.aborted) { bare++; console.warn('Furnishing:', e?.code || '', e?.message); } }
        }));
        if (run.signal.aborted) return;
      }
      const n = house.work.reduce((s, w) => s + w.rooms.length, 0);
      const flights = house.levels.reduce((s, l) => s + l.furniture.filter((f) => f.model === 'stairs').length, 0);
      ready = { house };
      note = `${house.report.name}: ${n} ${n === 1 ? 'room' : 'rooms'} on ${house.levels.length} ${house.levels.length === 1 ? 'storey' : 'storeys'}${flights ? `, ${flights} ${flights === 1 ? 'staircase' : 'staircases'}` : ''}. ${FROM[house.report.sizes]}${bare ? ` ${bare === 1 ? 'One storey' : `${bare} storeys`} could not be furnished.` : ''}`;
    } catch (e) {
      if (run.signal.aborted) return;
      run.abort();
      console.warn('House:', e?.code || '', e?.message);
      note = WHY[e?.code] || (e?.code ? 'Claude could not work this out. Try again, or add more pictures.' : e.message);
    }
    if (busy === run) busy = null;
    render();
    if (!dlg.open) dlg.showModal();
  }

  return { open() { claudeSample(); render(); dlg.showModal(); } };
}
