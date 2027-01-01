/** "My houses": homes saved under a name, to open, rename or delete later. */
import { deleteHouse, listHouses, openHouse, renameHouse, saveHouse } from '../platform.js';
import { genId } from '../state/store.js';
import { h, readFile, toast } from './dom.js';
import { during } from './progress.js';

export function initHouses(store, app) {
  const dlg = h('dialog', { id: 'houses-dialog', 'aria-labelledby': 'houses-title' });
  const body = h('div', { class: 'dlg-body' });
  dlg.append(h('div', { class: 'dlg-head' }, h('h2', { id: 'houses-title' }, 'My houses'), h('button', { type: 'button', class: 'btn small', onclick: () => dlg.close() }, 'Close')), body);
  document.body.append(dlg);
  let list = [];
  let state = 'loading'; // loading, ready, failed
  /** The saved house now open. It lives in the settings, so undo and reopening the page keep it true. */
  const now = () => store.state.settings.saved || null;
  const be = (v) => { store.state.settings.saved = v; };
  let wish = ''; // a name to suggest
  let edit = null; // { id, what: 'rename' | 'delete' }
  let busy = false;
  let changed = false; // work that no saved house holds
  let top;
  store.subscribe((_, reason) => { if (['geometry', 'settings', 'planLoaded'].includes(reason) || (reason === 'level' && store.history.at(-1) !== top)) changed = true; top = store.history.at(-1); }); // only looking at another storey changes nothing

  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, disabled: busy, onclick }, text);
  const guard = (work, wrong) => async () => { if (busy) return; busy = true; render(); try { await work(); } catch (e) { console.warn(wrong, e?.code || e?.message); toast(`${wrong} ${e?.code ? 'Try again in a moment.' : e?.message || ''}`, 5000); } busy = false; render(); };
  const refresh = () => listHouses((l, done, failed) => { list = l; state = failed ? 'failed' : done ? 'ready' : 'loading'; if (dlg.open) paintList(); });

  const describe = () => {
    const floors = store.floors();
    const rooms = floors.reduce((n, l) => n + app.countRooms(l), 0);
    return `${rooms} ${rooms === 1 ? 'room' : 'rooms'}${floors.length > 1 ? `, ${floors.length} storeys` : ''}`;
  };
  async function save(name, over) {
    name = name.trim().slice(0, 60);
    if (!name) { toast('Give the house a name first.'); return false; }
    const old = over && list.find((q) => q.id === over);
    await during(`Saving ${name}`, async (t) => {
      t.step(`Saving ${name}`, 0.95, 4);
      const about = { id: over || genId('house').replace(/[^\w-]/g, ''), name, at: Date.now(), note: describe(), pic: await app.thumb() };
      const place = await saveHouse(about, JSON.stringify(JSON.parse(store.exportProjectJSON())), old);
      be({ id: about.id, name });
      store.emit('settings');
      changed = false;
      toast(place === 'account' ? `${name} is saved. It opens on any device where you use this page.` : `${name} is saved in this browser only.`, 5000);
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
      app.openRooms({ ...data, settings: { ...data.settings, saved: null } }, name);
      changed = true;
      toast(`${name} is open. Save it here to keep it.`, 5000);
    } catch (e) { console.warn('Open a file:', e.message); toast('That file is not a house saved from this app.', 5000); }
  }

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
    holder.replaceChildren(...list.map((q) => {
      const when = new Date(q.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
      const mode = edit?.id === q.id ? edit.what : '';
      const finish = guard(async () => { const v = holder.querySelector('input')?.value.trim().slice(0, 60); edit = null; if (v && v !== q.name) { await renameHouse(q, v); q.name = v; if (now()?.id === q.id) be({ id: q.id, name: v }); } }, 'It could not be renamed.');
      return h('article', { class: 'house-row' },
        q.pic?.startsWith('data:image/') ? h('img', { src: q.pic, alt: '' }) : h('span', { class: 'house-pic' }),
        h('div', { class: 'house-text' }, mode === 'rename'
          ? h('input', { type: 'text', value: q.name, maxlength: 60, 'aria-label': 'New name', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } } })
          : h('strong', {}, q.name), h('span', { class: 'note' }, `${q.note || ''}${q.note ? ', ' : ''}${when}${q.place === 'here' && state === 'ready' ? ', in this browser only' : ''}${now()?.id === q.id ? ', open now' : ''}`)),
        h('div', { class: 'actions' }, ...(mode === 'rename' ? [btn('Save name', finish, 'primary small'), btn('Cancel', () => { edit = null; render(); }, 'small')]
          : mode === 'delete' ? [btn('Delete for good', guard(async () => { await deleteHouse(q); edit = null; if (now()?.id === q.id) be(null); list = list.filter((p) => p !== q); toast(`${q.name} is deleted.`); }, 'It could not be deleted.'), 'danger small'), btn('Keep', () => { edit = null; render(); }, 'small')]
            : [btn('Open', guard(async () => {
              if (!(await leave())) return;
              const data = JSON.parse(await during(`Opening ${q.name}`, (t) => { t.step(`Opening ${q.name}`, 0.95, 4); return openHouse(q); }));
              dlg.close();
              app.openRooms({ ...data, settings: { ...data.settings, saved: { id: q.id, name: q.name } } });
              changed = false;
              toast(`${q.name} is open. Undo brings back what you had before.`, 4500);
            }, 'It could not be opened.'), 'primary small'), btn('Rename', () => { edit = { id: q.id, what: 'rename' }; render(); holder.querySelector('input')?.select(); }, 'small'), btn('Delete', () => { edit = { id: q.id, what: 'delete' }; render(); }, 'small')])));
    }), ...[state === 'loading' && h('p', { class: 'note', role: 'status' }, 'Looking for your houses…'),
      state === 'failed' && h('p', { class: 'note', role: 'status' }, 'Houses saved to your account cannot be reached right now.'),
      state === 'ready' && !list.length && h('p', { class: 'note' }, 'Nothing saved yet.')].filter(Boolean));
  }
  function render() {
    const current = now();
    const name = h('input', { type: 'text', maxlength: 60, value: current?.name || wish, placeholder: 'For example: Our house', oninput: (e) => { wish = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); (current ? over : fresh)(); } } });
    const fresh = guard(() => save(name.value), 'The house could not be saved.');
    const over = guard(() => save(name.value, current.id), 'The house could not be saved.');
    body.replaceChildren(
      h('div', { class: 'actions' }, btn('New project', () => { dlg.close(); app.newProject(); })),
      h('section', { class: 'photo-room' }, h('label', { class: 'field' }, h('span', {}, 'Name of the house in view'), name),
        h('div', { class: 'actions' }, current ? btn(`Save changes to ${current.name}`, over, 'primary') : btn('Save this house', fresh, 'primary'), current && btn('Save as a new one', fresh),
          h('label', { class: 'btn' }, 'Open a file', h('input', { type: 'file', accept: '.json,application/json', class: 'sr', onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; openFile(f); } })))),
      holder);
    paintList();
  }
  return {
    leave,
    changed: () => changed,
    settle(v) { changed = v; },
    open() { edit = null; state = 'loading'; render(); dlg.showModal(); refresh(); },
    /** Another home was opened, which may bring a name. */
    fresh(name = '') { wish = name; },
  };
}
