/** Pictures that belong to catalogue products. A project stores only the reference ("product:<id>"), not the picture. */
const pictures = new Map();
export const addPicture = (ref, url, color) => pictures.set(ref, { url, color });
export const pictureOf = (ref) => pictures.get(ref)?.url || null;
/** The ordinary web address or data URL behind either kind of reference. */
export const resolvePicture = (ref) => (String(ref || '').startsWith('product:') ? pictureOf(ref) : ref || null);
