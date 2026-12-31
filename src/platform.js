/**
 * What the app gets from where it runs. As a claude.ai artifact it can ask Claude to model a piece
 * and save files through the host; as a plain website it uses ordinary downloads.
 */
import { strToU8, zipSync } from 'three/addons/libs/fflate.module.js';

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
