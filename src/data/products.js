/** Real products, one file each in src/products, with their listing photos. */
import { addPicture } from '../furniture/pictures.js';
import { productItem, productRef } from '../furniture/products.js';

const files = import.meta.glob('../products/*.json', { eager: true, import: 'default' });
const photos = import.meta.glob('../products/*.webp', { eager: true, query: '?inline', import: 'default' });
for (const [path, url] of Object.entries(photos)) addPicture(`product:${path.split('/').pop().replace('.webp', '')}`, url);

export const PRODUCTS = Object.values(files).map((raw) => ({ ...raw, item: () => productItem(raw), ref: productRef(raw.id) }));
