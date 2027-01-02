/** "My houses": homes saved under a name, to open, rename or delete later. */
import { deleteHouse, givenHomes, listHouses, openHouse, mayShare, relabelHouse, relabelShared, saveHouse, shareHouse, unshareHouse, watchShared, within } from '../platform.js';
import { getAsset, putAsset } from '../state/assets.js';
import { genId } from '../state/store.js';
import { coverOf, h, loadImage, readFile, toast } from './dom.js';
import { during } from './progress.js';

export function initHouses(store, app) {
  const dlg = h('dialog', { id: 'houses-dialog', 'aria-labelledby': 'houses-title' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'houses-title' }, 'My houses'), h('button', { type: 'button', class: 'btn small', onclick: () => dlg.close() }, 'Close')), body);
  document.body.append(dlg);
  let list = [];
  let given = []; // homes that come with the app
  let state = 'loading'; // loading, ready, failed
  let shared = []; // homes their owner shares with everyone, kept up to date
  let sharer = false; // may share homes
  let settled = false; // the home kept from last time is open
  /** The saved house now open. It lives in the settings, so undo and reopening the page keep it true. */
  const now = () => store.state.settings.saved || null;
  const be = (v) => { store.state.settings.saved = v; };
  let wish = ''; // a name to suggest
  let edit = null; // { id, what: 'rename' | 'picture' | 'delete' }
  let busy = false;
  let changed = false; // work that no saved house holds
  let top;
  store.subscribe((_, reason) => { if (['geometry', 'settings', 'planLoaded'].includes(reason) || (reason === 'level' && store.history.at(-1) !== top)) changed = true; top = store.history.at(-1); }); // only looking at another storey changes nothing

  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, disabled: busy, onclick }, text);
  const guard = (work, wrong) => async () => { if (busy) return; busy = true; render(); try { await work(); } catch (e) { console.warn(wrong, e?.code || e?.message); toast(`${wrong} ${e?.code ? 'Try again in a moment.' : e?.message || ''}`, 5000); } busy = false; render(); };
  givenHomes().then((l) => { given = l; if (dlg.open) paintList(); });
  mayShare().then((v) => { sharer = v; if (dlg.open) paintList(); });
  watchShared((l) => { shared = l; if (dlg.open) paintList(); follow(); });
  const refresh = () => listHouses((l, done, failed) => { list = l; state = failed ? 'failed' : done ? 'ready' : 'loading'; if (dlg.open) paintList(); });

  const describe = () => {
    const floors = store.floors();
    const rooms = floors.reduce((n, l) => n + app.countRooms(l), 0);
    return `${rooms} ${rooms === 1 ? 'room' : 'rooms'}${floors.length > 1 ? `, ${floors.length} storeys` : ''}`;
  };
  /** The picture for the list: the one chosen or taken from the photos, else the first photo kept with the home, else a look at the model. */
  async function picture(old) {
    const { cover, shots } = store.state.settings;
    if (cover === '3d') return { pic: await app.thumb(), own: false };
    if (getAsset(cover)) return { pic: getAsset(cover), own: true };
    if (old?.own && old.pic) return { pic: old.pic, own: true };
    const photo = (shots || []).map((v) => getAsset(v.id)).find(Boolean);
    try { if (photo) return { pic: coverOf(await loadImage(photo)), own: true }; } catch { /* unreadable: the model serves */ }
    return { pic: await app.thumb(), own: false };
  }
  /** Gives a saved house another picture; `pic` null means a look at the model, for the home now open. */
  async function setPicture(q, pic) {
    const open = now()?.id === q.id;
    const what = { pic: pic || await app.thumb(), own: Boolean(pic) };
    await relabelHouse(q, what);
    if (q.shared) await relabelShared(q.id, { pic: what.pic });
    list = list.map((p) => (p.id === q.id ? { ...p, ...what } : p));
    if (open) quietly(() => { store.state.settings.cover = pic ? putAsset(genId('cover'), pic) : '3d'; });
  }
  /** A change to what the home is called or looks like in the list, which the list already holds. */
  function quietly(work) { const was = changed; work(); store.emit('settings'); changed = was; }

  /** A mark of what the home holds, to tell whether someone changed their copy of a shared one. */
  function mark() {
    const { wallColor, floorColor, wallStyle, floorStyle } = store.state.settings;
    const s = JSON.stringify([store.floors().map((l) => [l.walls, l.doors, l.windows, l.furniture, l.roomMeta]), wallColor, floorColor, wallStyle, floorStyle]);
    let n = 5381;
    for (let i = 0; i < s.length; i++) n = ((n * 33) ^ s.charCodeAt(i)) >>> 0;
    return n.toString(36);
  }
  /** Opens a copy of a home that someone else shares; it follows their saves until it is changed. */
  async function copy(q, load) {
    const data = JSON.parse(await openHouse(q));
    load({ ...data, settings: { ...data.settings, saved: null } });
    store.state.settings.from = { id: q.of || q.id, rev: q.rev, mark: mark() };
    wish = q.name;
    changed = false;
    store.emit('settings');
    changed = false;
  }
  let asked = '';
  /** Brings in what the owner of a shared home saved since. */
  async function follow() {
    const from = store.state.settings.from;
    const q = from && !now() && shared.find((p) => p.id === from.id);
    if (!settled || !q || q.rev === from.rev || asked === q.rev) return;
    if (document.querySelector('dialog[open]')) { setTimeout(follow, 4000); return; } // something else is being decided
    asked = q.rev;
    try {
      if (from.mark !== mark()) {
        const r = await app.choose(`${q.name} was updated`, 'Its owner saved changes, and you have changed your copy.', [['', 'Keep my copy'], ['save', 'Save mine, then update'], ['go', 'Open the update', 'primary']], true);
        if (!r) { if (store.state.settings.from) quietly(() => { store.state.settings.from = { ...store.state.settings.from, rev: q.rev }; }); return; }
        if (r === 'save') {
          const name = (await app.ask('Save your copy', [['Name', `${q.name}, my copy`]], 'Save', ''))?.[0];
          if (!name?.trim() || !(await save(name))) { asked = ''; return; }
        }
      }
      await copy(shared.find((p) => p.id === q.id) || q, app.loadPlan);
      toast(`${q.name} now shows the changes its owner saved.`, 5000);
    } catch (e) { asked = ''; console.warn('Update:', e?.code || e?.message); }
  }
  async function share(q, on) {
    if (on) {
      const r = await app.choose(`Share ${q.name} with everyone?`, 'Everyone who can open this app sees this home and the photos kept with it, and gets every change you save. They can edit their own copy, not yours.', [['', 'Cancel'], ['yes', 'Share it', 'primary']]);
      if (!r) return;
      await shareHouse(q, await openHouse(q));
    } else await unshareHouse(q.id);
    await relabelHouse(q, { shared: on });
    list = list.map((p) => (p.id === q.id ? { ...p, shared: on } : p));
    toast(on ? `${q.name} is shared. Every time you save it, everyone gets the changes.` : `${q.name} is private again. Copies people made stay with them.`, 6000);
  }

  async function save(name, over) {
    name = name.trim().slice(0, 60);
    if (!name) { toast('Give the house a name first.'); return false; }
    const old = over && list.find((q) => q.id === over);
    await during(`Saving ${name}`, async (t) => {
      t.step(`Saving ${name}`, 0.95, 4);
      const about = { id: over || genId('house').replace(/[^\w-]/g, ''), name, at: Date.now(), note: describe(), ...await picture(old) };
      if (old?.shared) about.shared = true;
      const from = store.state.settings.from;
      store.state.settings.from = null; // from here on it is theirs
      const json = JSON.stringify(JSON.parse(store.exportProjectJSON()));
      let place;
      try { place = await saveHouse(about, json, old); } catch (e) { store.state.settings.from = from; throw e; }
      let told = '';
      if (about.shared) try { await shareHouse(about, json); told = ' Everyone you share it with gets the changes.'; } catch (e) { console.warn('Sharing:', e?.code || e?.message); told = ' The changes could not be shared with the others. Save again in a moment.'; }
      be({ id: about.id, name });
      store.emit('settings');
      changed = false;
      toast(place === 'account' ? `${name} is saved.${told || ' It opens on any device where you use this page.'}` : `${name} is saved in this browser only.`, 5000);
    });
    await refresh();
    return true;
  }

  /** A house someone sent, or one saved to a file. */
  async function openFile(f) {
    if (!f) return;
    try {
      const data = JSON.parse(await readFile(f, 'Text'));
      const good = (l) => Array.isArray(l?.walls) && l.walls.length > 0 && l.walls.every((w) => ['x1', 'y1', 'x2', 'y2'].every((k) => Number.isFinite(w?.[k])));
      if (!(Array.isArray(data?.levels) && data.levels.length ? data.levels.every(good) : good(data))) throw new Error('no plan in it');
      const name = String(data.name || f.name.replace(/\.json$/i, '').replace(/[-_]+/g, ' ')).slice(0, 60);
      if (!(await leave())) return;
      dlg.close();
      app.openRooms({ ...data, settings: { ...data.settings, saved: null, from: null } }, name);
      changed = true;
      toast(`${name} is open. Press Save to keep it.`, 5000);
    } catch (e) { console.warn('Open a file:', e.message); toast('That file is not a house saved from this app.', 5000); }
  }

  /** Asks for the name of a home; empty when given up. */
  const named = async (title, name) => String((await app.ask(title, [['Name', name]], 'Save', ''))?.[0] || '').trim();
  /** The Save button: into the home it is, or under a name the first time. */
  const saveNow = async () => {
    if (busy) return;
    busy = true;
    try {
      const on = now();
      const name = on?.name || await named('Save this home', wish);
      if (name) { await refresh(); await save(name, on?.id); }
    } catch (e) { console.warn('Saving:', e?.code || e?.message); toast('The house could not be saved. Try again in a moment.', 5000); }
    busy = false;
    if (dlg.open) render();
  };

  /** Before another home opens: save this one, let it go, or stay. Resolves to false to stay. */
  async function leave() {
    if (!changed || !store.floors().some((l) => l.walls.length)) return true;
    const on = now();
    const r = await app.choose(on ? `Save your changes to ${on.name}?` : 'Save the home you have open?', 'Another home is about to take its place.', [['', 'Cancel'], ['go', "Don't save"], ['save', on ? 'Save changes' : 'Save it first', 'primary']]);
    if (r !== 'save') return r === 'go';
    let name = on?.name;
    if (!on) { name = (await app.ask('Save this home', [['Name', wish]], 'Save', ''))?.[0]; if (!name?.trim()) return false; }
    try { await refresh(); return await save(name, on?.id); } catch (e) { console.warn('Saving:', e?.code || e?.message); toast('The house could not be saved, so it stays open. Try again in a moment.', 5000); return false; }
  }

  const holder = h('div', { class: 'houses' });
  function paintList() {
    if (dlg.contains(document.activeElement) && holder.contains(document.activeElement) && edit?.what === 'rename') return; // someone is typing
    // One that comes with the app shows only to those without a home of that name, once it is known what they have
    const same = (p, q) => p.name.trim().toLowerCase() === q.name.trim().toLowerCase();
    const theirs = state === 'loading' ? [] : shared.filter((q) => !list.some((p) => p.id === q.id));
    const extra = state === 'loading' ? theirs : [...theirs, ...given.filter((q) => ![...list, ...shared].some((p) => p.id === q.of || same(p, q)))];
    holder.replaceChildren(...[...list, ...extra].map((q) => {
      const mine = !['given', 'shared'].includes(q.place);
      const when = new Date(q.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      const mode = edit?.id === q.id ? edit.what : '';
      // The name is read before anything is drawn again, which would put the old one back
      const finish = () => {
        const v = holder.querySelector('input[type=text]')?.value.trim().slice(0, 60);
        if (edit) edit.text = v;
        guard(async () => {
          if (v && v !== q.name) {
            await relabelHouse(q, { name: v });
            if (q.shared) await relabelShared(q.id, { name: v });
            list = list.map((p) => (p.id === q.id ? { ...p, name: v } : p));
            if (now()?.id === q.id) quietly(() => be({ id: q.id, name: v }));
            toast(`Renamed to ${v}.`);
          }
          edit = null;
        }, 'It could not be renamed.')();
      };
      const choose = (get) => guard(async () => { await setPicture(q, await get()); edit = null; }, 'The picture could not be changed.')();
      const open = now()?.id === q.id;
      const photos = mode === 'picture' && open ? [...(store.state.settings.shots || []).map((v) => getAsset(v.id)).filter(Boolean).map((src) => ({ src, get: async () => coverOf(await loadImage(src)) })), ...app.givenPictures().slice(0, 40).map((img) => ({ src: img.src, get: async () => coverOf(img) }))] : [];
      return h('article', { class: 'house-row' },
        q.pic?.startsWith('data:image/') ? h('img', { src: q.pic, alt: '' }) : h('span', { class: 'house-pic' }),
        h('div', { class: 'house-text' }, mode === 'rename'
          ? h('input', { type: 'text', value: edit.text ?? q.name, maxlength: 60, 'aria-label': 'New name', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } } })
          : h('strong', {}, q.name), h('span', { class: 'note' }, !mine ? `${q.note ? `${q.note}, ` : ''}${q.place === 'shared' ? `shared with you, updated ${when}` : 'comes with the app'}. Opens as your own copy` : `${q.note || ''}${q.note ? ', ' : ''}${when}${q.place === 'here' && state === 'ready' ? ', in this browser only' : ''}${q.shared ? ', shared with everyone' : ''}${now()?.id === q.id ? ', open now' : ''}`)),
        h('div', { class: 'actions' }, ...(mode === 'rename' ? [btn('Save name', finish, 'primary small'), btn('Cancel', () => { edit = null; render(); }, 'small')]
          : mode === 'picture' ? [
            h('label', { class: 'btn primary small' }, 'Choose a photo', h('input', { type: 'file', accept: 'image/*', class: 'sr', disabled: busy, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) choose(async () => { try { return coverOf(await loadImage(await readFile(f))); } catch { throw new Error('Use JPG, PNG or WebP.'); } }); } })),
            open && btn('Use the 3D view', () => choose(async () => null), 'small'), btn('Cancel', () => { edit = null; render(); }, 'small')].filter(Boolean)
          : mode === 'delete' ? [btn('Delete for good', guard(async () => { if (q.shared) await unshareHouse(q.id); await deleteHouse(q); edit = null; if (now()?.id === q.id) be(null); list = list.filter((p) => p !== q); toast(`${q.name} is deleted.`); }, 'It could not be deleted.'), 'danger small'), btn('Keep', () => { edit = null; render(); }, 'small')]
            : [btn('Open', guard(async () => {
              if (!(await leave())) return;
              if (!mine) {
                await during(`Opening ${q.name}`, (t) => { t.step(`Opening ${q.name}`, 0.95, 4); return copy(q, (d) => { dlg.close(); app.openRooms(d, q.name); }); });
                toast(`Your own copy of ${q.name} is open. Press Save to keep your changes.`, 5000);
                return;
              }
              const data = JSON.parse(await during(`Opening ${q.name}`, (t) => { t.step(`Opening ${q.name}`, 0.95, 4); return openHouse(q); }));
              dlg.close();
              app.openRooms({ ...data, settings: { ...data.settings, saved: { id: q.id, name: q.name }, from: null } });
              changed = false;
              toast(`${q.name} is open. Undo brings back what you had before.`, 4500);
            }, 'It could not be opened.'), 'primary small'), ...(!mine ? [] : [btn('Rename', () => { edit = { id: q.id, what: 'rename' }; render(); holder.querySelector('input[type=text]')?.select(); }, 'small'), sharer && q.place === 'account' && btn(q.shared ? 'Stop sharing' : 'Share updates', guard(() => share(q, !q.shared), q.shared ? 'It could not be made private.' : 'It could not be shared.'), 'small'), btn('Picture', () => { edit = { id: q.id, what: 'picture' }; render(); }, 'small'), btn('Delete', () => { edit = { id: q.id, what: 'delete' }; render(); }, 'small')])])),
        photos.length > 0 && h('div', { class: 'photo-strip big many' }, photos.map((p, i) => h('button', { type: 'button', disabled: busy, 'aria-label': `Use photo ${i + 1}`, onclick: () => choose(p.get) }, h('img', { src: p.src, alt: '' })))));
    }), ...[state === 'loading' && h('p', { class: 'note', role: 'status' }, 'Looking for your houses…'),
      state === 'failed' && h('p', { class: 'note', role: 'status' }, 'Houses saved to your account cannot be reached right now.'),
      state === 'ready' && !list.length && !extra.length && h('p', { class: 'note' }, 'Nothing saved yet.')].filter(Boolean));
  }
  function render() {
    const current = now();
    body.replaceChildren(...[
      current && h('p', { class: 'note' }, `Open now: ${current.name}`),
      h('div', { class: 'actions' }, btn('New project', () => { dlg.close(); app.newProject(); }),
        current && btn('Make a copy', guard(async () => { const name = await named('Make a copy', `${current.name}, copy`); if (name) await save(name); }, 'The copy could not be made.')),
        h('label', { class: 'btn' }, 'Open a file', h('input', { type: 'file', accept: '.json,application/json', class: 'sr', onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; openFile(f); } }))),
      holder].filter(Boolean));
    paintList();
  }
  return {
    leave,
    saveNow,
    changed: () => changed,
    settle(v) { changed = v; settled = true; follow(); },
    /** The home that comes with the app, for a first visit. */
    async first(load) { const [q] = (await within(givenHomes(), 6000)) || []; if (!q) return false; await copy(q, load); return true; },
    open() { edit = null; state = 'loading'; render(); dlg.showModal(); refresh(); },
    /** Another home was opened, which may bring a name. */
    fresh(name = '') { wish = name; },
  };
}
