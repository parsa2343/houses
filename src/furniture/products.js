/** Turns a product file (src/products/README.md) into a piece that can be placed. */
import { normaliseSpec } from './parts.js';

export const productRef = (id, top = false) => `product:${id}${top ? '-top' : ''}`;

export function productItem(raw) {
  const s = normaliseSpec(raw);
  // Published sizes as they are: a flatwoven rug is thinner than the smallest size a typed model may have
  for (const k of ['width', 'depth', 'height']) if (raw[k] > 0) s[k] = raw[k] / 100;
  for (const [k, m] of Object.entries(raw.materials || {})) if (m.picture && s.slots[k]) s.slots[k].picture = productRef(raw.id, true);
  const table = raw.group === 'Tables' && s.height > 0.6 && raw.category === 'solid';
  const item = {
    name: String(raw.name).slice(0, 60), category: table ? 'table' : raw.category || 'solid', width: s.width, depth: s.depth, height: s.height, elevation: s.elevation,
    options: {}, slots: {}, spec: { slots: s.slots, parts: s.parts }, specId: productRef(raw.id),
    source: { brand: raw.brand, price: raw.price, url: raw.url, description: raw.description, photo: productRef(raw.id), checked: raw.checked, text: raw.listed ? `Listed size: ${raw.listed}` : '' },
  };
  if (['Tables', 'Storage'].includes(raw.group) && raw.category === 'solid') item.surface = true;
  // Bulb position as a share of the size, so that it stays put if the lamp is resized
  if (raw.lamp) item.lamp = { at: raw.lamp.at.map((v, i) => (v * 0.01) / [s.width, s.height, s.depth][i]), power: Math.max(1, Math.min(14, raw.lamp.power || 7)) };
  return item;
}
