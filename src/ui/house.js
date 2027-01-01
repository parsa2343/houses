/** "Design a house": a listing link, its text and pictures in; every storey with its stairs out. */
import { checkPrompt, furnish, furnishPrompt, houseFrom, housePrompt, lookupPrompt, readLink, readLookup } from '../cv/houseFromListing.js';
import { choosePictures, notesPrompt, readNotes, sameOne } from '../cv/pictureNotes.js';
import { resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { claudeSample } from '../platform.js';
import { fmt, fmtDims } from '../utils/units.js';
import { field, h, loadImage, readFile, toast } from './dom.js';
import { PLAN_KEY, planPicture } from './planPicture.js';
import { readCameras } from '../cv/matchPhotos.js';
import { clearWays } from '../geometry/walkways.js';
import { stairsOf } from '../geometry/storeys.js';
import { detectRooms, pointInPolygon, roomAt } from '../geometry/rooms.js';
import { genId } from '../state/store.js';
import { matchLevel, stopsAll } from './matchRooms.js';
import { track } from './progress.js';
import { readPasted } from '../cv/pasteSizes.js';
import { SAMPLE } from './pasteSizes.js';
import { tracePlans } from './tracePlan.js';
import { kindFrom } from '../cv/place.js';
import { numberedSheets } from './sheets.js';
import { MOST_VIEWS, keepShot, keepView, readSurroundings, useSurroundings, viewPicture } from './surroundings.js';
import { coverOf, select } from './dom.js';
import { putAsset } from '../state/assets.js';

const MOST = 100;
const AT_ONCE = 24; // more are read in sets of this many, so that each stays large enough to see
const TINY = 200; // icons and buttons saved along with a page
export const WHY = {
  usage_limit: 'Your Claude usage limit is reached. Try again when it resets.', rate_limited: 'Claude is busy or your limit is reached. Try again in a while.',
  image_rejected: 'One of the pictures could not be used. Remove it and try again.', not_authorized: 'This page may not ask Claude. Allow it when the page asks, then try again.',
  not_granted: 'This page was not allowed to use Claude.', invalid_json: 'The answer was cut off. Try again, or with fewer pictures.', session_expired: 'Sign in to Claude again, then try again.',
};
const TRACED = 'Walls, doors and what is drawn come from your floor plan. ';
const FROM = { plan: `${TRACED}The sizes are the plan's own.`, drawn: `${TRACED}It prints no sizes, so the scale comes from the doors, beds and fixtures on it. If you know one real length, use Scale in the Floor plan view.`, listing: '', owner: 'Room sizes are from what you gave.', pictures: 'No room sizes were found, so they are measured from the pictures.', estimated: 'No room sizes were found, so they are estimates. Paste the listing\'s room table for the real ones.' };

export function initHouse(store, app) {
  const dlg = h('dialog', { id: 'house-dialog', 'aria-labelledby': 'house-title' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'house-title' }, 'New home from a link, plans and photos'), h('button', { type: 'button', class: 'btn small', onclick: () => dlg.close() }, 'Close')), body);
  document.body.append(dlg);

  const given = { link: '', notes: '', pictures: [], views: [], kind: 'auto', furnish: true };
  let busy = null;
  let ready = null;
  let note = '';
  let bar = null;
  let adding = ''; // how far reading the pictures is
  let bare = false; // Claude could not read the plan: offer to find its walls by their darkness alone
  let anyway = false; // nothing about the rooms was found, and an invented layout is fine

  /** What a picture looks like at 32 x 32, to tell copies in other sizes. */
  function markOf(img) {
    const c = h('canvas', { width: 32, height: 32 });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, 32, 32);
    const { data } = g.getImageData(0, 0, 32, 32);
    return Array.from({ length: 1024 }, (_, i) => data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11);
  }

  async function add(files, plan = false) {
    if (adding) { toast('Wait until the last pictures are in.'); return; }
    const all = files.filter((q) => q.type.startsWith('image/') && q.type !== 'image/svg+xml');
    const left = { small: 0, copies: 0, over: 0 };
    try {
      for (const [i, f] of all.entries()) {
        const first = !adding;
        adding = `Reading picture ${i + 1} of ${all.length}`;
        if (first) render(); else body.querySelector('[role=status]')?.replaceChildren(adding); // what is being typed stays
        try {
          const img = await loadImage(await readFile(f));
          if (all.length > 1 && Math.max(img.width, img.height) < TINY) { left.small++; continue; }
          const p = { w: img.width, h: img.height, mark: markOf(img) };
          const twin = given.pictures.find((q) => sameOne(q, p));
          if (twin) left.copies++;
          if (twin && plan) twin.plan = true;
          if (twin && twin.w >= p.w) continue;
          if (!twin && given.pictures.length >= MOST) { left.over++; continue; }
          if (plan) p.plan = true;
          p.url = plan || twin?.plan ? resizeImageToDataUrl(img, 2200, 0.93) : resizeImageToDataUrl(img, 1500, 0.88);
          p.img = await loadImage(p.url);
          if (twin) Object.assign(twin, p); else given.pictures.push(p);
        } catch { toast(`${f.name} could not be read. Use JPG, PNG or WebP.`); }
      }
    } finally { adding = ''; }
    const said = [left.copies && `${left.copies} ${left.copies === 1 ? 'copy' : 'copies'}`, left.small && `${left.small} tiny ${left.small === 1 ? 'picture' : 'pictures'}`, left.over && `${left.over} over the limit of ${MOST}`].filter(Boolean);
    note = said.length ? `Left out: ${said.join(', ')}.` : '';
    render();
  }
  dlg.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !busy && !ready) { e.preventDefault(); add(f); } });

  const told = h('p', { class: 'note', role: 'status' });
  const sizesRead = () => { const { table } = readPasted(given.notes); return table.length ? `${table.length} room ${table.length === 1 ? 'size' : 'sizes'} read: ${table.map((t) => `${t.name} ${fmtDims([t.a, t.b], store.state.settings.units)}`).join(', ')}.` : ''; };

  /** The floor plans, or all other pictures, with a button for more. */
  function strip(plan, label) {
    const mine = given.pictures.map((p, i) => [p, i]).filter(([p]) => Boolean(p.plan) === plan);
    return h('div', { class: 'photo-strip big many' }, mine.map(([p, i]) => h('button', { type: 'button', 'aria-label': `Remove ${plan ? 'floor plan' : 'picture'} ${i + 1}`, title: 'Remove', onclick: () => { given.pictures.splice(i, 1); render(); } }, h('img', { src: p.url, alt: '' }), h('span', { class: 'tick' }, '×'))),
      given.pictures.length < MOST && !adding && h('label', { class: 'btn' }, mine.length ? 'Add more' : label, h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: (e) => { const f = [...e.target.files]; e.target.value = ''; add(f, plan); } })));
  }

  /** Pictures of the view from the home and of its balcony. */
  function viewStrip() {
    return h('div', { class: 'photo-strip big many' }, given.views.map((p, i) => h('button', { type: 'button', 'aria-label': `Remove view ${i + 1}`, title: 'Remove', onclick: () => { given.views.splice(i, 1); render(); } }, h('img', { src: p.url, alt: '' }), h('span', { class: 'tick' }, '×'))),
      given.views.length < MOST_VIEWS && !adding && h('label', { class: 'btn' }, given.views.length ? 'Add more' : 'Add the view or balcony', h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'sr', onchange: async (e) => {
        const f = [...e.target.files].filter((q) => q.type.startsWith('image/'));
        e.target.value = '';
        for (const q of f.slice(0, MOST_VIEWS - given.views.length)) try { given.views.push(await viewPicture(q)); } catch { toast(`${q.name} could not be read. Use JPG, PNG or WebP.`); }
        render();
      } })));
  }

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
        ...house.work.map((w, i) => h('section', { class: 'photo-room' }, h('h3', {}, house.levels[i].name), h('p', { class: 'note' }, w.rooms.map((r) => { const [p, q] = r.size || [r.x1 - r.x0 - 0.14, r.y1 - r.y0 - 0.14]; const off = r.listed && Math.max(Math.abs(p - r.listed[0]), Math.abs(q - r.listed[1])) > 0.03; return `${r.name} ${fmt(p, u)} × ${fmt(q, u)}${off ? ` (listed ${fmt(r.listed[0], u)} × ${fmt(r.listed[1], u)})` : ''}`; }).join(', ')))),
        house.around?.kind && h('p', { class: 'note' }, `Built as ${house.around.kind === 'apartment' ? `an apartment${house.settings.floor ? ` on floor ${house.settings.floor}` : ''}` : 'a house'}${house.around.sure ? '' : ', which is a guess'}. ${house.around.rooms.length ? `The balcony of the ${house.around.rooms.join(' and ').toLowerCase()} follows your pictures. ` : ''}Change it under House or apartment in the Home tab.`),
        house.traced && !house.seen && h('p', { class: 'note' }, 'No photos were given, so colours and materials are neutral. Add photos here, or tap a room later and add photos of it.'),
        !house.traced && !house.seen && h('p', { class: 'note' }, h('strong', {}, 'No photos were given, so the layout, colours and furniture are guesses. '), 'Choose Change what I gave and add the listing\'s photos to match the real rooms.'),
        !house.traced && !house.report.rows && h('p', { class: 'note' }, 'For the real sizes, add a screenshot of the listing\'s room table, or paste it, and build again.'),
        house.traced && house.report.off.length > 0 && h('p', { class: 'note' }, `Kept as the plan draws them: ${house.report.off.map((q) => `${q.name} ${fmtDims(q.size, store.state.settings.units)}, listed ${fmtDims(q.listed, store.state.settings.units)}`).join('; ')}. Listings often measure an open room on into the next one.`),
        house.report.left.length > 0 && h('p', { class: 'note' }, `In the room table but not placed: ${house.report.left.join(', ')}.`),
        house.report.guessed.length && h('p', { class: 'note' }, `Not shown anywhere, so estimated: ${house.report.guessed.join('; ')}.`),
        house.missed?.length > 0 && h('p', { class: 'note' }, `Seen but without a free place: ${house.missed.slice(0, 12).join(', ')}.`),
        house.seen && house.unseen?.length > 0 && h('p', { class: 'note' }, h('strong', {}, 'In no photo, so guessed: '), `${house.unseen.join(', ')}. Once the house is open, tap such a room and add photos of it.`),
        house.match && h('p', { class: 'note' }, house.match.stopped ? 'Your Claude usage limit stopped the comparison with your photos. Compare again later.' : `Compared with your photos: ${house.match.done} ${house.match.done === 1 ? 'difference' : 'differences'} put right.${house.match.left.length ? ` Still different: ${house.match.left.slice(0, 10).join('; ')}.` : ''}`),
        house.report.sources.length && h('p', { class: 'note' }, 'Found on ', ...house.report.sources.flatMap((s, i) => [i ? ', ' : '', h('a', { href: s, target: '_blank', rel: 'noopener noreferrer' }, new URL(s).hostname.replace(/^www\./, ''))])),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', onclick: async () => { if (!(await app.leave())) return; ready = null; note = ''; dlg.close(); app.openRooms({ levels: house.levels, level: house.level, settings: house.settings, inside: house.traced && !house.seen }, house.report.name); toast(`${house.levels.length > 1 ? 'Switch storeys on the right, or take the stairs in Walk. ' : ''}Save keeps it under a name in My houses.`, 6000); } }, 'Open in 3D'),
          house.levels.length === 1 && h('button', { type: 'button', class: 'btn', onclick: async () => { if (await app.asStorey(house.levels[0], 'this floor')) dlg.close(); } }, 'Use it as a storey'),
          house.match && h('button', { type: 'button', class: 'btn', onclick: () => again() }, 'Compare once more'),
          h('button', { type: 'button', class: 'btn', onclick: () => { ready = null; note = ''; render(); } }, 'Change what I gave')),
      ].filter(Boolean));
      return;
    }
    body.replaceChildren(...[
      field('Listing link or number', h('input', { type: 'text', inputmode: 'url', value: given.link, placeholder: 'realtor.ca, centris.ca or another listing', oninput: (e) => { given.link = e.target.value; } })),
      h('p', { class: 'note' }, 'Give any of these, or all of them together. The link gives facts and room sizes, a floor plan gives the walls, and photos give the real look.'),
      field('This home is', select({ auto: 'Decide from what I give', house: 'A house', apartment: 'An apartment or condo' }, given.kind, (v) => { given.kind = v; })),
      h('section', { class: 'photo-room' }, h('h3', {}, 'Floor plans'), strip(true, 'Add floor plans'),
        h('p', { class: 'note' }, 'One picture for each storey, or one with all of them. The walls are traced from it, so photos only add the look.')),
      h('section', { class: 'photo-room' }, h('h3', {}, 'Photos and room table'), strip(false, 'Add photos'),
        h('p', { class: 'note' }, `${given.pictures.length ? `${given.pictures.length} of up to ${MOST} pictures.` : `Up to ${MOST} pictures.`} Include every room, the stairs, the front, and a screenshot of the room table. On a computer, save the listing\'s photo page as Webpage, Complete, and select everything in the folder it made: icons and copies are left out by themselves.${given.pictures.length > AT_ONCE ? ' This many take longer and use more of your Claude limit.' : ''}`)),
      h('section', { class: 'photo-room' }, h('h3', {}, 'The view and the balcony'), viewStrip(),
        h('p', { class: 'note' }, 'What is seen from the windows, and the balcony itself. The view stands outside the windows, and the balcony is built like its pictures.')),
      field('Room sizes or anything else you know', h('textarea', { rows: 5, placeholder: `Paste the room sizes here, for example:\n${SAMPLE}`, oninput: (e) => { given.notes = e.target.value; told.textContent = sizesRead(); } }, given.notes)), (told.textContent = sizesRead(), told),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: given.furnish, onchange: (e) => { given.furnish = e.target.checked; } }), 'Furnish the rooms'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', disabled: Boolean(adding), onclick: () => build() }, 'Build the home'), bare && given.pictures.some((p) => p.plan) && h('button', { type: 'button', class: 'btn', onclick: async () => { const p = given.pictures.find((q) => q.plan); if (await app.tracePlain(p.img, p.url)) dlg.close(); } }, 'Trace the walls without Claude'), anyway && h('button', { type: 'button', class: 'btn', onclick: () => build(true) }, 'Build an estimate')),
      h('p', { class: 'note', role: 'status' }, adding || note),
    ].filter(Boolean));
  }

  /** The numbered pictures, several on one sheet when there are more than Claude takes at once. */
  function sheets(most, numbers) {
    return numberedSheets(numbers.map((n) => ({ n, img: given.pictures[n - 1].img })), most);
  }

  /** Notes on every room whether a photo showed it and whether its size was listed, so that the app can say so. */
  function markGuesses(house, pictures) {
    const cams = house.levels.map((l) => l.cameras || []);
    if (pictures && !cams.some((c) => c.length)) return; // where the photos were taken is not known
    house.levels.forEach((l, i) => {
      const rooms = detectRooms(l.walls);
      const seen = new Set(cams[i].flatMap((c) => [c.room, roomAt(rooms, c.x + (c.toX - c.x) * 0.85, c.y + (c.toY - c.y) * 0.85)?.id]));
      for (const r of rooms) {
        let m = l.roomMeta.find((q) => pointInPolygon(q.x, q.y, r.poly));
        if (!m) { m = { ...r.center }; l.roomMeta.push(m); }
        if (!seen.has(r.id)) { if (!l.traced) m.guess = true; }  else m.photos = cams[i].filter((c) => c.room === r.id).length || 1;
        if (l.traced || house.work[i].rooms.some((q) => q.listed && q.name === m.name)) m.sized = true;
      }
    });
    house.unseen = house.levels.flatMap((l) => l.roomMeta.filter((m) => m.guess && m.name).map((m) => `${m.name} (${l.name.toLowerCase()})`));
  }

  /** Every storey against the photos of it: the same views side by side, and what differs put right. */
  async function compare(house, sample, most, signal) {
    const todo = house.levels.map((l, i) => i).filter((i) => house.levels[i].cameras?.length);
    const sum = { done: 0, left: [], alike: [] };
    let through = 0;
    const stage = () => bar.step(`Comparing the rooms with your photos: ${through} of ${todo.length} storeys done`, 0.86 + (0.11 * (through + 1)) / todo.length, 50);
    if (!todo.length) return;
    stage();
    const photos = given.pictures.map((p, k) => ({ n: k + 1, img: p.img }));
    await Promise.all(todo.map(async (i) => {
      const l = house.levels[i];
      try {
        const r = await matchLevel(sample, { levels: house.levels, i, settings: { ...store.state.settings, ...house.settings }, photos, cameras: l.cameras, signal, most });
        sum.done += r.done;
        if (r.alike !== null) sum.alike.push(r.alike);
        sum.left.push(...r.left.map((t) => `${l.name}: ${t}`));
      } catch (e) { if (signal.aborted) return; if (stopsAll(e)) sum.stopped = true; console.warn('Comparing:', e?.code || '', e?.message); }
      through++;
      if (through < todo.length) stage();
    }));
    house.match = sum;
  }

  async function again() {
    const { house } = ready;
    const run = new AbortController();
    busy = run;
    bar = track('Comparing with your photos');
    note = 'Every room is compared with its photos once more.';
    render();
    try {
      const sample = await claudeSample();
      const limits = await sample.limits().catch(() => ({}));
      await compare(house, sample, limits?.images?.maxCount || 6, run.signal);
      if (run.signal.aborted) return;
      note = house.match?.done ? `${house.match.done} more ${house.match.done === 1 ? 'difference' : 'differences'} put right.` : 'No more differences were found that could be put right.';
    } catch (e) { if (run.signal.aborted) return; note = WHY[e?.code] || 'The rooms could not be compared. Try again.'; }
    busy = null;
    bar.done();
    render();
    if (!dlg.open) dlg.showModal();
  }

  async function build(guess = false) {
    const link = given.link.trim() ? readLink(given.link) : null;
    const stop = (t) => { note = t; render(); };
    if (given.link.trim() && !link) { stop('That does not look like a link. Copy the whole address of the listing, or its Centris number.'); return; }
    if (!link && !given.pictures.length && given.notes.trim().length < 20) { stop('Add a listing link, pictures, or the room sizes first.'); return; }
    const run = new AbortController();
    busy = run;
    anyway = bare = false;
    bar = track('Designing the home');
    let drawn = given.pictures.flatMap((p, i) => (p.plan ? [i + 1] : []));
    const pasted = readPasted(given.notes); // room sizes as copied from a listing need no Claude to be read
    const alone = drawn.length === given.pictures.length && drawn.length > 0 && !link && (pasted.plain || given.notes.trim().length < 20); // a plan, maybe with its sizes, and nothing else
    bar.step(link ? 'Looking up the listing' : alone ? 'Tracing your floor plan' : 'Reading what you gave', 0.35, link ? 80 : 40);
    note = 'This can take a few minutes.';
    render();
    try {
      const sample = await claudeSample();
      if (!sample) throw new Error('Claude cannot be reached from this page. Open it in Claude to design a house from a listing.');
      const limits = await sample.limits().catch(() => ({}));
      const most = limits?.images ? limits.images.maxCount || 6 : 0;
      if (!most && given.pictures.length && !link && given.notes.trim().length < 20) throw new Error('Pictures cannot be sent to Claude here. Paste the room sizes in place of them.');
      const web = Boolean(limits?.webSearch && link);
      // More pictures than can be seen well at once: notes on every one, then the best of them go along
      const total = most ? given.pictures.length : 0;
      let views = [];
      let unread = 0;
      if (total > AT_ONCE) {
        const sets = [];
        const each = Math.ceil(total / Math.ceil(total / AT_ONCE));
        for (let i = 0; i < total; i += each) sets.push(Array.from({ length: Math.min(each, total - i) }, (_, k) => i + k + 1));
        let through = 0;
        const stage = () => bar.step(`Looking at ${total} pictures: ${through} of ${sets.length} sets done`, (0.25 * (through + 1)) / sets.length, 40);
        stage();
        const look = async () => {
          for (let set = todo.shift(); set && !run.signal.aborted; set = todo.shift()) {
            const read = async () => readNotes(await sample.json(notesPrompt(set, total), { images: await sheets(most, set), modelTier: 'complex', signal: run.signal }), set);
            let got = [];
            for (let go = 0; go < 2 && !got.length && !run.signal.aborted; go++) {
              try { got = await read(); } catch (e) { if (run.signal.aborted) return; if (['usage_limit', 'not_authorized', 'not_granted', 'session_expired', 'image_rejected'].includes(e?.code)) throw e; console.warn('Pictures:', e?.code || e?.message); }
            }
            if (!got.length) unread += set.length;
            views.push(...got);
            through++;
            if (busy === run && through < sets.length) stage();
          }
        };
        const todo = [...sets];
        await Promise.all([look(), look()]);
        if (run.signal.aborted) return;
        views.sort((a, b) => a.picture - b.picture);
        bar.step(link ? 'Looking up the listing' : 'Reading the room sizes', 0.45, link ? 80 : 40);
      }
      const chosen = choosePictures(views, total, AT_ONCE);
      const images = total ? await sheets(most, chosen) : [];
      const pictures = chosen.length;
      const ask = { ...(images.length ? { images } : {}), modelTier: 'complex', signal: run.signal };
      const notes = given.notes.trim().slice(0, 8000);
      const seen = (size) => (onText) => { const len = onText?.text?.length || 0; if (len) bar.seen(len / size); };
      let known = readLookup({});
      if (!alone && !(pasted.plain && !link && !pictures)) try { const q = await sample.json(lookupPrompt({ link, notes, pictures, web, views }), { ...ask, ...(web ? { webSearch: true } : {}) }); known = readLookup(q?.table || q?.facts ? q : q?.data ?? q); } catch (e) { if (run.signal.aborted) return; if (WHY[e?.code] && e.code !== 'invalid_json') throw e; console.warn('Looking up:', e?.code || e?.message); }
      if (run.signal.aborted) return;
      if (pasted.table.length && pasted.table.length >= known.table.length) known.table = pasted.table;
      if (most) drawn = [...new Set([...drawn, ...known.plans, ...views.filter((v) => v.kind === 'plan').map((v) => v.picture)])].filter((n) => given.pictures[n - 1]).sort((a, b) => a - b).slice(0, 6);
      if (!drawn.length && !known.table.length && !guess && (link || (!pictures && notes.length < 20))) { // a listing is built from its own measurements, or not without asking
        anyway = true;
        throw new Error(`The room sizes of this listing could not be found${known.facts ? `. All that was found: ${known.facts}` : ''}. Open the listing, copy its room table and paste it under "Room sizes", or add a screenshot of it, then build again. Without it the sizes would only be a guess.`);
      }
      // Floor plans come first: what they draw is copied, never laid out anew
      const traced = drawn.length && most ? await tracePlans(sample, drawn.map((n) => given.pictures[n - 1]), { notes, table: known.table, facts: known.facts, most, signal: run.signal, onstage: (t, k) => bar.step(t, 0.4 + 0.2 * (k + 0.3), 70) }) : null;
      if (run.signal.aborted) return;
      if (drawn.length && !traced) {
        bare = true;
        if (alone) throw new Error('The floor plan could not be read. Try a larger or straighter picture of it, or let the app trace its walls by their darkness alone.');
      }
      const shown = traced ? chosen.filter((n) => !drawn.includes(n)) : chosen; // the photos: the walls are known from here on
      const count = shown.length;
      if (traced) { if (count) ask.images = await sheets(most, shown); else delete ask.images; }
      const storeysListed = new Set(known.table.map((t) => t.storey.toLowerCase().trim())).size;
      const whole = traced && storeysListed <= traced.storeys.length;
      if (!whole) bar.step(known.table.length ? `Laying out ${known.table.length} listed rooms` : 'Laying out the rooms', given.furnish ? 0.6 : 0.8, 75);
      let raw = whole ? { name: 'Home from your floor plan' } : await sample.json(housePrompt({ link, notes, pictures: count, web: false, facts: known.facts, table: known.table, views, traced: traced?.storeys }), { ...ask, onText: seen(9000) });
      if (run.signal.aborted) return;
      raw = raw?.storeys ? raw : raw?.data ?? raw;
      if (traced) {
        const same = (a, b) => a.name.toLowerCase() === String(b?.name || '').toLowerCase();
        const more = (Array.isArray(raw.storeys) ? raw.storeys : []).map((s) => traced.storeys.find((t) => same(t, s)) || s).filter((s) => Array.isArray(s?.rooms) && s.rooms.length);
        raw = { ...raw, storeys: whole ? traced.storeys : [...traced.storeys.filter((t) => !more.includes(t)), ...more], sizes: traced.why === 'objects' ? 'drawn' : 'plan' };
      }
      let house = houseFrom(raw, known);
      if (pictures && !traced) {
        // A second look: the plan as it came out, next to the pictures it was made from
        for (let round = 0; round < 2; round++) try {
          bar.step(round ? 'Checking the corrected plan once more' : 'Checking the plan against your pictures', given.furnish ? 0.68 + round * 0.06 : 0.9 + round * 0.06, 70);
          const room = most > 1 ? await sheets(most - 1, chosen) : [];
          let better = room.length && await sample.json(`${checkPrompt(raw, pictures, views, house.report.off)}\n${PLAN_KEY}`, { images: [await planPicture(house), ...room], modelTier: 'complex', signal: run.signal, onText: seen(9000) });
          better = better?.storeys || better?.mistakes ? better : better?.data ?? better;
          if (!Array.isArray(better?.storeys) || better.storeys.length < raw.storeys.length) break; // nothing wrong is left
          const was = house.report.off.length;
          const next = houseFrom({ ...raw, ...better, views: raw.views }, known);
          if (next.report.off.length > was) break; // never at the cost of a listed size
          raw = { ...raw, ...better, views: raw.views };
          house = next;
        } catch (e) { if (run.signal.aborted) return; console.warn('Checking:', e?.code || '', e?.message); break; }
        if (run.signal.aborted) return;
      }
      house.seen = count;
      if (traced) {
        house.traced = true;
        if (!link && !known.look) house.settings.outside = false; // nothing else tells what stands around it
        const kept = raw.storeys.filter((s) => s.rooms?.length);
        house.levels.forEach((l, i) => { if (kept[i]?.exact) { l.traced = true; l.drawn = kept[i].furniture.flatMap((f) => { const p = house.spot(f, i); return p ? [{ ...f, x: p.x * 100, y: p.y * 100 }] : []; }); } });
      }
      if (views.length) house.views = views;
      // House or apartment: as chosen, else as the listing or the pictures say, else one storey with a balcony is an apartment
      const said = given.kind !== 'auto' ? given.kind : known.kind || kindFrom(link?.url?.replace(/[^a-zA-Z]+/g, ' '), known.facts, notes);
      const around = [...given.views, ...shown.filter((n) => !views.length || views.some((v) => v.picture === n && (v.kind === 'outside' || (!['table', 'plan'].includes(v.kind) && /window|glaz|glass door|sliding|patio|balcon|terrace|loggia|view|fen[eê]tre/i.test(`${v.room} ${v.sees} ${v.lines}`))))).slice(0, AT_ONCE).map((n) => given.pictures[n - 1])];
      const looked = around.length && most ? readSurroundings(sample, { levels: house.levels.map((l) => ({ ...l, doors: [...l.doors], windows: [...l.windows] })), pictures: around, views: given.views.length, notes, facts: known.facts, kind: said, most, signal: run.signal }).catch((e) => { if (!run.signal.aborted) console.warn('Surroundings:', e?.code || '', e?.message); return null; }) : null;
      let empty = 0;
      if (given.furnish) {
        const all = house.levels.length;
        let through = 0;
        const stage = () => bar.step(all === 1 ? 'Furnishing the rooms' : `Furnishing: ${through} of ${all} storeys done`, 0.74 + ((count ? 0.12 : 0.23) * (through + 1)) / all, 45);
        stage();
        await Promise.all(house.levels.map(async (l, i) => {
          if (!count && l.drawn?.length > 2) { furnish(house, i, { furniture: l.drawn }); return; }
          try { const q = await sample.json(furnishPrompt(house, i, count), ask); if (!furnish(house, i, q)) empty++; l.cameras = readCameras(q?.cameras ? q : q?.data ?? q, l, total); } catch (e) { if (!run.signal.aborted) { if (l.drawn?.length) furnish(house, i, { furniture: l.drawn }); else empty++; console.warn('Furnishing:', e?.code || '', e?.message); } }
          through++;
          if (busy === run && through < all) stage();
        }));
        if (run.signal.aborted) return;
        house.levels.forEach((l, i) => { for (const k of ['furniture', 'doors', 'windows']) for (const q of l[k]) q.id ||= genId(k[0]); const w = clearWays(l, stairsOf(house.levels[i - 1])); house.missed = [...(house.missed || []), ...w.out]; });
        markGuesses(house, count);
        if (count) await compare(house, sample, most, run.signal);
        if (run.signal.aborted) return;
      }
      const place = await looked;
      if (run.signal.aborted) return;
      const made = place ? useSurroundings(house.levels, place) : { rooms: [], views: [] };
      const balcony = house.levels.some((l) => l.doors.some((d) => d.balcony));
      const kind = said || place?.kind || (house.levels.length === 1 && balcony ? 'apartment' : house.levels.length > 1 || known.look ? 'house' : null);
      Object.assign(house.settings, { kind, floor: known.floor || place?.floor || null, scenery: made.scenery || null, shots: given.views.map(keepShot), views: made.views.length || place ? made.views : given.views.slice(0, 1).map((p) => keepView(p)) });
      if (kind === 'apartment' || balcony) house.settings.outside = true;
      // The project's picture: the front of a house, else the best room, else the first photo, which listings lead with
      const photos = given.pictures.map((p, i) => ({ p, n: i + 1, v: views.find((q) => q.picture === i + 1) })).filter(({ n, v }) => !drawn.includes(n) && !['plan', 'table', 'other'].includes(v?.kind));
      const front = (kind === 'house' && photos.find((q) => q.v?.kind === 'outside')) || photos.filter((q) => q.v).sort((a, b) => b.v.worth - a.v.worth)[0] || photos[0];
      const face = front?.p.img || given.views[0]?.img;
      if (face) house.settings.cover = putAsset(genId('cover'), coverOf(face));
      house.around = { kind, sure: Boolean(said || place?.kind), rooms: made.rooms };
      const n = house.work.reduce((s, w) => s + w.rooms.length, 0);
      const flights = house.levels.reduce((s, l) => s + l.furniture.filter((f) => f.model === 'stairs').length, 0);
      ready = { house };
      note = `${house.report.name}: ${n} ${n === 1 ? 'room' : 'rooms'} on ${house.levels.length} ${house.levels.length === 1 ? 'storey' : 'storeys'}${flights ? `, ${flights} ${flights === 1 ? 'staircase' : 'staircases'}` : ''}. ${house.report.rows ? `${house.report.set} of the ${house.report.rows} listed room sizes are used.` : FROM[house.report.sizes]}${empty ? ` ${empty === 1 ? 'One storey' : `${empty} storeys`} could not be furnished.` : ''}`;
      if (unread) note += ` ${unread} of the ${total} pictures could not be read.`;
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

  return {
    pictures: () => [...given.pictures, ...given.views].map((p) => p.img).filter(Boolean),
    /** files: pictures to start with; plan: whether they are floor plans. */
    open(files = [], plan = false) { claudeSample(); if (files.length && ready) ready = null; render(); if (!dlg.open) dlg.showModal(); if (files.length && !busy) add([...files], plan); },
  };
}
