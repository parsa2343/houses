/** Imported 3D files live here by id, outside the undo history, and travel with saved projects. */
const files = new Map();
export const putAsset = (id, dataUrl) => { files.set(id, dataUrl); return id; };
export const getAsset = (id) => files.get(id) || null;
export const assetsFor = (furniture) => Object.fromEntries(furniture.filter((f) => f.glb && files.has(f.glb)).map((f) => [f.glb, files.get(f.glb)]));
export const loadAssets = (map) => { for (const [k, v] of Object.entries(map || {})) if (typeof v === 'string') files.set(k, v); };
