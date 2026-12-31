/** "Design a house": a listing link, its text and pictures in; every storey with its stairs out. */
import { furnish, furnishPrompt, houseFrom, housePrompt, lookupPrompt, readLink, readLookup } from '../cv/houseFromListing.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { claudeSample } from '../platform.js';
import { fmt } from '../utils/units.js';
import { field, h, loadImage, readFile, toast } from './dom.js';
import { track } from './progress.js';

const MOST = 24;
const WHY = {
  usage_limit: 'Your Claude usage limit is reached. Try again when it resets.', rate_limited: 'Claude is busy or your limit is reached. Try again in a while.',
  image_rejected: 'One of the pictures could not be used. Remove it and try again.', not_authorized: 'This page may not ask Claude. Allow it when the page asks, then try again.',
  not_granted: 'This page was not allowed to use Claude.', invalid_json: 'The answer was cut off. Try again, or with fewer pictures.', session_expired: 'Sign in to Claude again, then try again.',
};
const FROM = { listing: '', owner: 'Room sizes are from what you gave.', pictures: 'No room sizes were found, so they are measured from the pictures.', estimated: 'No room sizes were found, so they are estimates. Paste the listing\'s room table for the real ones.' };

export function initHouse(store, app) {
  const dlg = h('dialog', { id: 'house-dialog', 'aria-labelledby': 'house-title' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'house-title' }, 'Design a house'), h('button', { type: 'button', class: 'btn small', onclick: () => dlg.close() }, 'Close')), body);
  document.body.append(dlg);

  const given = { link: '', notes: '', pictures: [], furnish: true };
  let busy = null;
  let ready = null;
  let note = '';
  let bar = null;
  let anyway = false; // nothing about the rooms was found, and an invented layout is fine

  async function add(files) {
    for (const f of files.filter((q) => q.type.startsWith('image/')).slice(0, MOST - given.pictures.length)) {
      try { const url = resizeImageToDataUrl(await loadImage(await readFile(f)), 1500, 0.88); given.pictures.push({ url, img: await loadImage(url) }); } catch { toast(`${f.name} could not be read. Use JPG, PNG or WebP.`); }
    }
    render();
  }
  dlg.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !busy && !ready) { e.preventDefault(); add(f); } });

  function render() {
    if (busy) {
      body.replaceChildren(h('p', { role: 'status' }, note), bar.copy(), h('p', { class: 'note' }, 'You can close this and carry on. It opens again when the house is ready.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => { busy.abort(); busy = null; bar.done(); note = 'Stopped.'; render(); } }, 'Stop')));
      return;
    }
    if (ready) {
      const { house } = ready;
      const u = store.state.settings.units;
      body.replaceChildren(...[
        h('p', { role: 'status' }, note),
        ...house.work.map((w, i) => h('section', { class: 'photo-room' }, h('h3', {}, house.levels[i].name), h('p', { class: 'note' }, w.rooms.map((r) => { const [p, q] = [r.x1 - r.x0 - 0.14, r.y1 - r.y0 - 0.14]; const off = r.listed && Math.max(Math.abs(p - r.listed[0]), Math.abs(q - r.listed[1])) > 0.12; return `${r.name} ${fmt(p, u)} × ${fmt(q, u)}${off ? ` (listed ${fmt(r.listed[0], u)} × ${fmt(r.listed[1], u)})` : ''}`; }).join(', ')))),
        !house.seen && h('p', { class: 'note' }, h('strong', {}, 'No photos were given, so the layout, colours and furniture are guesses. '), 'Choose Change what I gave and add the listing\'s photos to match the real rooms.'),
        !house.report.rows && h('p', { class: 'note' }, 'For the real sizes, add a screenshot of the listing\'s room table, or paste it, and build again.'),
        house.report.left.length > 0 && h('p', { class: 'note' }, `In the room table but not placed: ${house.report.left.join(', ')}.`),
        house.report.guessed.length && h('p', { class: 'note' }, `Not shown anywhere, so estimated: ${house.report.guessed.join('; ')}.`),
        house.report.sources.length && h('p', { class: 'note' }, 'Found on ', ...house.report.sources.flatMap((s, i) => [i ? ', ' : '', h('a', { href: s, target: '_blank', rel: 'noopener noreferrer' }, new URL(s).hostname.replace(/^www\./, ''))])),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => { ready = null; note = ''; dlg.close(); app.openRooms({ levels: house.levels, level: house.level, settings: house.settings }, house.report.name); toast('Switch storeys on the right, or take the stairs in Walk. Save keeps it under a name in My houses.', 7000); } }, 'Open in 3D'),
          h('button', { type: 'button', class: 'btn', onclick: () => { ready = null; note = ''; render(); } }, 'Change what I gave')),
      ].filter(Boolean));
      return;
    }
    body.replaceChildren(...[
      field('Listing link or number', h('input', { type: 'text', inputmode: 'url', value: given.link, placeholder: 'realtor.ca, centris.ca or another listing', oninput: (e) => { given.link = e.target.value; } })),
      h('p', { class: 'note' }, 'A link alone gives sizes and facts at best: Claude cannot see the photos behind it. To get the real rooms, colours and kitchen, add the listing\'s photos below. On the listing, right-click a photo, copy it, and paste it here.'),
      h('div', { class: 'photo-room' }, h('div', { class: 'photo-strip big' }, given.pictures.map((p, i) => h('button', { type: 'button', 'aria-label': `Remove picture ${i + 1}`, title: 'Remove', onclick: () => { given.pictures.splice(i, 1); render(); } }, h('img', { src: p.url, alt: '' }), h('span', { class: 'tick' }, '×'))),
        given.pictures.length < MOST && h('label', { class: 'btn' }, given.pictures.length ? 'Add more' : 'Add pictures', h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; add(f); } }))),
        h('p', { class: 'note' }, `Best: one or two of every room, the stairs, the front, and the room table. Up to ${MOST}. Paste with Ctrl+V, or save several and add them at once.`)),
      field('Room sizes or anything else you know', h('textarea', { rows: 4, placeholder: 'Paste the room table here, for example: Main level, Kitchen 12 ft 4 in x 10 ft 6 in', oninput: (e) => { given.notes = e.target.value; } }, given.notes)),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: given.furnish, onchange: (e) => { given.furnish = e.target.checked; } }), 'Furnish the rooms'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => build() }, 'Build the house'), anyway && h('button', { type: 'button', class: 'btn', onclick: () => build(true) }, 'Build an estimate')),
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

  async function build(guess = false) {
    const link = given.link.trim() ? readLink(given.link) : null;
    const stop = (t) => { note = t; render(); };
    if (given.link.trim() && !link) { stop('That does not look like a link. Copy the whole address of the listing, or its Centris number.'); return; }
    if (!link && !given.pictures.length && given.notes.trim().length < 20) { stop('Add a listing link, pictures, or the room sizes first.'); return; }
    const run = new AbortController();
    busy = run;
    anyway = false;
    bar = track('Designing the house');
    bar.step(link ? 'Looking up the listing' : 'Reading what you gave', 0.35, link ? 80 : 40);
    note = 'This can take a few minutes.';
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
      const notes = given.notes.trim().slice(0, 8000);
      const seen = (size) => (onText) => { const len = onText?.text?.length || 0; if (len) bar.seen(len / size); };
      let known = readLookup({});
      try { const q = await sample.json(lookupPrompt({ link, notes, pictures, web }), { ...ask, ...(web ? { webSearch: true } : {}) }); known = readLookup(q?.table || q?.facts ? q : q?.data ?? q); } catch (e) { if (run.signal.aborted) return; if (WHY[e?.code] && e.code !== 'invalid_json') throw e; console.warn('Looking up:', e?.code || e?.message); }
      if (run.signal.aborted) return;
      if (!known.table.length && !pictures && notes.length < 20 && !guess) {
        anyway = true;
        throw new Error(`The room sizes of this listing could not be found${known.facts ? `. All that was found: ${known.facts}` : ''}. Open the listing, then add a screenshot of its room table, or paste it, with a few photos. Without them the house would only be a guess.`);
      }
      bar.step(known.table.length ? `Laying out ${known.table.length} listed rooms` : 'Laying out the rooms', given.furnish ? 0.72 : 0.96, 75);
      let raw = await sample.json(housePrompt({ link, notes, pictures, web: false, facts: known.facts, table: known.table }), { ...ask, onText: seen(9000) });
      if (run.signal.aborted) return;
      raw = raw?.storeys ? raw : raw?.data ?? raw;
      const house = houseFrom(raw, known);
      house.seen = pictures;
      let bare = 0;
      if (given.furnish) {
        const all = house.levels.length;
        let through = 0;
        const stage = () => bar.step(all === 1 ? 'Furnishing the rooms' : `Furnishing: ${through} of ${all} storeys done`, 0.72 + (0.25 * (through + 1)) / all, 45);
        stage();
        await Promise.all(house.levels.map(async (l, i) => {
          try { if (!furnish(house, i, await sample.json(furnishPrompt(house, i, pictures), ask))) bare++; } catch (e) { if (!run.signal.aborted) { bare++; console.warn('Furnishing:', e?.code || '', e?.message); } }
          through++;
          if (busy === run && through < all) stage();
        }));
        if (run.signal.aborted) return;
      }
      const n = house.work.reduce((s, w) => s + w.rooms.length, 0);
      const flights = house.levels.reduce((s, l) => s + l.furniture.filter((f) => f.model === 'stairs').length, 0);
      ready = { house };
      note = `${house.report.name}: ${n} ${n === 1 ? 'room' : 'rooms'} on ${house.levels.length} ${house.levels.length === 1 ? 'storey' : 'storeys'}${flights ? `, ${flights} ${flights === 1 ? 'staircase' : 'staircases'}` : ''}. ${house.report.rows ? `${house.report.set} of the ${house.report.rows} listed room sizes are used.` : FROM[house.report.sizes]}${bare ? ` ${bare === 1 ? 'One storey' : `${bare} storeys`} could not be furnished.` : ''}`;
    } catch (e) {
      if (run.signal.aborted) return;
      run.abort();
      console.warn('House:', e?.code || '', e?.message);
      note = WHY[e?.code] || (e?.code ? 'Claude could not work this out. Try again, or add more pictures.' : e.message);
    }
    if (busy === run) { busy = null; bar.done(); }
    render();
    if (!dlg.open) dlg.showModal();
  }

  return { open() { claudeSample(); render(); dlg.showModal(); } };
}
