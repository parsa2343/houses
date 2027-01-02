/**
 * What the app gets from where it runs. As a claude.ai artifact it can ask Claude to model a piece
 * and save files through the host; as a plain website it uses ordinary downloads.
 */
import { gunzipSync, gzipSync, strFromU8, strToU8, zipSync } from 'three/addons/libs/fflate.module.js';

const use = async (name) => { try { return (await window.claude?.use?.(name)) || null; } catch { return null; } };

let sampleP = null;
/** Claude, or null when this page cannot reach it. */
export const claudeSample = () => (sampleP ??= use('sample').then((s) => { if (!s) sampleP = null; return s; }));

const ALLOWED = /\.(json|png|zip|stl|txt|pdf)$/i;
export async function saveFile(data, filename) {
  const downloads = await use('downloads');
  if (downloads) {
    let bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : typeof data === 'string' ? strToU8(data) : new Uint8Array(data);
    let name = filename;
    // The host saves only common file types, so 3D formats travel in a zip
    if (!ALLOWED.test(name)) { bytes = zipSync({ [name]: bytes }); name = name.replace(/\.\w+$/, '.zip'); }
    await downloads.save({ filename: name, data: new Blob([bytes]) });
    return name;
  }
  // OBJ is plain text and runs to a hundred megabytes; zipped it is a fifth of that
  if (/\.obj$/.test(filename)) { data = new Blob([zipSync({ [filename]: new Uint8Array(await data.arrayBuffer()) }, { level: 3 })]); filename = filename.replace(/obj$/, 'zip'); }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}

// ---------------------------------------------------------------- autosave in this browser

const db = () => new Promise((res, rej) => {
  const r = indexedDB.open('planwalk', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const q = fn(d.transaction('kv', mode).objectStore('kv'));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
};
/** Small choices that belong to this device. */
export const readPref = async (k) => { try { return await tx('readonly', (s) => s.get(`pref|${k}`)); } catch { return undefined; } };
export const writePref = async (k, v) => { try { await tx('readwrite', (s) => s.put(v, `pref|${k}`)); } catch { /* no storage: the choice lasts until the page closes */ } };
export const loadAutosave = async () => { try { return await tx('readonly', (s) => s.get('project')); } catch { return null; } };
const LAYOUTS = 9; // layouts whose light is kept on this device, newest last
const lightRange = (layout) => IDBKeyRange.bound(`light|${layout}|`, `light|${layout}|\uffff`);
export const loadLight = async (layout) => { try { return await tx('readonly', (s) => s.getAll(lightRange(layout))); } catch { return []; } };
let saving = Promise.resolve();
export function saveLight(layout, layer) {
  saving = saving.then(async () => {
    const list = ((await tx('readonly', (s) => s.get('layouts'))) || []).filter((k) => k !== layout);
    list.push(layout);
    for (const old of list.splice(0, Math.max(0, list.length - LAYOUTS))) await tx('readwrite', (s) => s.delete(lightRange(old)));
    await tx('readwrite', (s) => s.put(list, 'layouts'));
    await tx('readwrite', (s) => s.put(layer, `light|${layout}|${layer.name}`));
  }).catch(() => { /* no room or no storage: it is traced again next time */ });
}
export const writeAutosave = async (v) => { try { await tx('readwrite', (s) => s.put(v, 'project')); return true; } catch { return false; } };

// ---------------------------------------------------------------- saved houses
// In the viewer's own part of the artifact's database, which follows them to every device; in this browser where there is none.

let cloudP = null;
/** The viewer's private collection, or null. */
const cloud = () => (cloudP ??= (async () => {
  const [data, user] = await Promise.all([use('db'), use('user')]);
  const id = data && await user?.id?.();
  if (!id) { cloudP = null; return null; }
  return data.collection(`data/users/${id}`);
})());
const PIECE = 190000; // characters in one document, which may hold 256 KiB
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const house = (id) => `house|${id}`;

/** Calls `show(list, done)` with what is in this browser, and again once the account has answered. */
export async function listHouses(show) {
  let here = [];
  try { here = (await tx('readonly', (s) => s.getAll(IDBKeyRange.bound('house|', 'house|\uffff')))).map(({ json, ...m }) => ({ ...m, place: 'here' })); } catch { /* no storage */ }
  const sorted = (l) => l.sort((a, b) => b.at - a.at);
  show(sorted([...here]), false);
  try {
    const mine = await within(cloud(), 12000);
    if (!mine) { show(sorted([...here]), true); return; }
    const got = (await mine.where('kind', '==', 'house').get()).docs.map((d) => ({ ...d.data(), id: d.id, place: 'account' }));
    show(sorted([...got, ...here.filter((q) => !got.some((g) => g.id === q.id))]), true);
  } catch (e) { console.warn('Saved houses:', e?.code || e?.message); show(sorted([...here]), true, true); }
}

let givenP = null;
/** Homes that come with the page, for everyone who opens it: homes.json beside it, [{ id, name, note, pic, project }]. Opening one makes a copy. */
export const givenHomes = () => (givenP ??= (async () => {
  try {
    const r = await fetch(new URL('./homes.json', document.baseURI));
    const list = r.ok ? await r.json() : [];
    return (Array.isArray(list) ? list : []).filter((q) => q?.id && q.name && q.project).map(({ project, ...q }) => ({ ...q, at: 0, place: 'given', json: JSON.stringify(project) }));
  } catch { return []; } // none came with it
})());
export const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms, undefined))]);

/** Saves under `about` { id, name, at, note, pic }. Resolves 'account' or 'here'; throws when neither has room. */
export async function saveHouse(about, json, old) {
  const { id, ...meta } = about;
  try {
    const mine = await within(cloud(), 12000);
    if (mine) {
      const packed = b64(gzipSync(strToU8(json), { level: 6 }));
      const rev = Date.now().toString(36);
      const parts = mine.doc(id).collection('parts');
      const n = Math.ceil(packed.length / PIECE);
      for (let i = 0; i < n; i++) await parts.doc(`${rev}-${i}`).set({ s: packed.slice(i * PIECE, (i + 1) * PIECE) });
      await mine.doc(id).set({ ...meta, kind: 'house', rev, n });
      if (old?.rev) for (let i = 0; i < old.n; i++) parts.doc(`${old.rev}-${i}`).delete().catch(() => {});
      if (old?.place === 'here') tx('readwrite', (s) => s.delete(house(id))).catch(() => {});
      return 'account';
    }
  } catch (e) { console.warn('Saving to the account:', e?.code || e?.message); if (e?.code === 'quota_exceeded') throw new Error('Your saved houses are full. Delete one you no longer need.'); }
  navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear it when space runs low
  await tx('readwrite', (s) => s.put({ ...about, json }, house(id)));
  return 'here';
}

// Every save of someone who may edit the page lies in homes/<id>, which everyone who can open the page reads and its editors write.
const homes = async () => (await use('db'))?.collection('homes') || null;
/** Whether this person may share homes with everyone. */
export const mayShare = async () => { try { return Boolean(await (await use('user'))?.canEdit()) && Boolean(await homes()); } catch { return false; } };
/** Calls `show(list)` with the shared homes now, and again whenever one is saved. */
export async function watchShared(show) {
  try { (await homes())?.onSnapshot((s) => { if (!s.metadata.fromCache) show(s.docs.map((d) => ({ ...d.data(), id: d.id, place: 'shared' })).sort((a, b) => b.at - a.at)); }, (e) => console.warn('Shared homes:', e?.code)); } catch (e) { console.warn('Shared homes:', e?.code || e?.message); }
}
/** Puts a home, or its next version, where everyone reads it. The version before stays, for those opening it just now. */
export async function shareHouse({ id, name, at, note, pic, own }, json) {
  const all = await homes();
  if (!all) throw new Error('Homes can only be shared where this page is signed in.');
  const packed = b64(gzipSync(strToU8(json), { level: 6 }));
  const rev = Date.now().toString(36);
  const n = Math.ceil(packed.length / PIECE);
  const old = (await all.doc(id).get()).data();
  const parts = all.doc(id).collection('parts');
  for (let i = 0; i < n; i++) await parts.doc(`${rev}-${i}`).set({ s: packed.slice(i * PIECE, (i + 1) * PIECE) });
  await all.doc(id).set({ name, at, note: note || '', pic: pic || null, own: own !== false, rev, n, prev: old ? { rev: old.rev, n: old.n } : null });
  if (old?.prev) for (let i = 0; i < old.prev.n; i++) parts.doc(`${old.prev.rev}-${i}`).delete().catch(() => {});
  return rev;
}
/** What the shared list holds of one home right now, or null. */
export const sharedNow = async (id) => { const d = await (await homes()).doc(id).get(); return d.exists ? d.data() : null; };
export const relabelShared = async (id, what) => { await (await homes()).doc(id).update(what); };
export async function unshareHouse(id) {
  const all = await homes();
  const old = (await all.doc(id).get()).data();
  await all.doc(id).delete();
  for (const v of [old, old?.prev]) for (let i = 0; i < (v?.n || 0); i++) all.doc(id).collection('parts').doc(`${v.rev}-${i}`).delete().catch(() => {});
}

export async function openHouse({ id, place, rev, n, json }) {
  if (place === 'given') return json;
  if (place === 'here') return (await tx('readonly', (s) => s.get(house(id)))).json;
  const parts = (place === 'shared' ? await homes() : await cloud()).doc(id).collection('parts');
  const got = await Promise.all(Array.from({ length: n }, (_, i) => parts.doc(`${rev}-${i}`).get()));
  if (got.some((g) => !g.exists)) throw new Error('Part of it is missing. Try again in a moment.');
  return strFromU8(gunzipSync(un64(got.map((g) => g.data().s).join(''))));
}

/** Changes what the list shows of a saved house: { name } or { pic, own }. */
export async function relabelHouse({ id, place }, what) {
  if (place === 'account') { await (await cloud()).doc(id).update(what); return; }
  const was = await tx('readonly', (s) => s.get(house(id)));
  await tx('readwrite', (s) => s.put({ ...was, ...what }, house(id)));
}

export async function deleteHouse({ id, place, rev, n }) {
  if (place === 'here') { await tx('readwrite', (s) => s.delete(house(id))); return; }
  const mine = await cloud();
  await mine.doc(id).delete();
  for (let i = 0; i < n; i++) mine.doc(id).collection('parts').doc(`${rev}-${i}`).delete().catch(() => {});
}
