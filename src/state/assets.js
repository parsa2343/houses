/** Imported 3D files and pictures of the view live here by id, outside the undo history, and travel with saved projects. */
const files = new Map();
export const putAsset = (id, dataUrl) => { files.set(id, dataUrl); return id; };
export const getAsset = (id) => files.get(id) || null;
export const assetsFor = (furniture, views = []) => Object.fromEntries([...furniture.map((f) => f.glb), ...views.map((v) => v.id)].filter((k) => k && files.has(k)).map((k) => [k, files.get(k)]));
export const loadAssets = (map) => { for (const [k, v] of Object.entries(map || {})) if (typeof v === 'string') files.set(k, v); };
