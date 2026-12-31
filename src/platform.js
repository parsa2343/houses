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
export const loadAutosave = async () => { try { return await tx('readonly', (s) => s.get('project')); } catch { return null; } };
export const writeAutosave = async (v) => { try { await tx('readwrite', (s) => s.put(v, 'project')); return true; } catch { return false; } };
