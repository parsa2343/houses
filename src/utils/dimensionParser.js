/**
 * Product dimension text parser and product photo colour/texture sampler.
 */
import { NUMBER_SRC, parseNumber, unitFactor } from './units.js';

const UNIT = `(?:mm|cm|metres?|meters?|m|inches|inch|in|feet|foot|ft|"|')`;
const LABELS = {
  width: 'width|wide|w|largeur|larg',
  depth: 'depth|deep|d|length|long|l|profondeur|prof',
  height: 'height|high|tall|h|hauteur|haut',
};

/**
 * Reads pasted dimensions into metres: {width, depth, height}, height may be null.
 * Handles label-before ("W 160 x D 205 cm"), label-after (`84"W x 36"D x 32"H`), any label order,
 * fractions (35 1/2"), feet and inches (6' 3") and unlabelled W x D x H.
 */
export function parseDimensionsText(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw
    .toLowerCase()
    .replace(/[’′]/g, "'").replace(/[”″]|''/g, '"')
    .replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4')
    .replace(/×|\*/g, ' x ')
    .trim();
  if (!text) return null;

  // Every "number unit" token; feet followed by inches become one value.
  const tokens = [];
  const re = new RegExp(`(${NUMBER_SRC})\\s*(${UNIT})?(?![a-z]*\\d*[a-z]{4})`, 'g');
  let m;
  while ((m = re.exec(text))) {
    let unit = m[2] || null;
    // "84 w" must not read w as a unit, and "10 metal" is not metres
    if (unit && /[a-z]$/.test(unit) && /^[a-z]/.test(text.slice(m.index + m[0].length)) ) {
      const after = text.slice(m.index + m[0].length);
      if (!/^(w|d|h|l)\b/.test(after)) unit = null;
    }
    tokens.push({ v: parseNumber(m[1]), unit, at: m.index, end: m.index + m[0].length });
  }
  const values = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!Number.isFinite(t.v) || t.v <= 0) continue;
    const next = tokens[i + 1];
    const isFeet = t.unit && unitFactor(t.unit) === 0.3048;
    if (isFeet && next && /^\s*$/.test(text.slice(t.end, next.at)) && (!next.unit || unitFactor(next.unit) === 0.0254)) {
      values.push({ m: t.v * 0.3048 + next.v * 0.0254, at: t.at, end: next.end });
      i++;
    } else {
      values.push({ v: t.v, f: t.unit ? unitFactor(t.unit) : null, at: t.at, end: t.end });
    }
  }
  if (values.length === 0) return null;

  // A unit stated once applies to the rest; without any unit, guess from magnitude.
  let common = [...values].reverse().find((x) => x.f)?.f ?? null;
  if (common === null) {
    const max = Math.max(...values.map((x) => x.v || 0));
    common = max > 350 ? 0.001 : max > 12 ? 0.01 : 1;
  }
  for (const x of values) if (x.m === undefined) x.m = x.v * (x.f ?? common);

  const out = { width: null, depth: null, height: null };
  const used = new Set();
  const labelAt = (str, end) => {
    for (const [k, src] of Object.entries(LABELS)) {
      if (new RegExp(end ? `(?:^|[^a-z])(?:${src})\\.?[\\s:=(]*$` : `^[\\s.)]*(?:${src})(?![a-z])`).test(str)) return k;
    }
    return null;
  };
  const before = values.map((x, i) => labelAt(text.slice(i ? values[i - 1].end : 0, x.at), true));
  const after = values.map((x, i) => labelAt(text.slice(x.end, values[i + 1]?.at ?? text.length), false));
  // Whichever side labels the first number is the convention for the whole string.
  const labels = before[0] ? before : after.some(Boolean) ? after : before;
  values.forEach((x, i) => {
    const k = labels[i];
    if (k && out[k] === null) { out[k] = x.m; used.add(i); }
  });
  if (/\b(?:diameter|diam|dia)\b|ø/.test(text) && out.width === null) {
    const i = values.findIndex((_, j) => !used.has(j));
    if (i >= 0) { out.width = out.depth = values[i].m; used.add(i); }
  }
  const rest = values.filter((_, i) => !used.has(i));
  for (const k of ['width', 'depth', 'height']) if (out[k] === null && rest.length) out[k] = rest.shift().m;
  if (out.width === null || out.depth === null) return null;

  const clamp = (v) => (v === null ? null : Math.max(0.005, Math.min(15, Math.round(v * 10000) / 10000)));
  return { width: clamp(out.width), depth: clamp(out.depth), height: clamp(out.height) };
}

/**
 * Extracts the dominant non-white color and a small seamless texture swatch
 * from a furniture product photo (ignoring studio white/near-white backgrounds).
 */
export function sampleProductPhoto(img) {
  const size = 160;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;

  const buckets = new Map();
  const q = 18;
  // Focus on center 70% where the furniture product sits
  const minP = Math.floor(size * 0.15);
  const maxP = Math.floor(size * 0.85);

  for (let y = minP; y < maxP; y += 2) {
    for (let x = minP; x < maxP; x += 2) {
      const idx = (y * size + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a < 180) continue;
      // Skip pure studio white background
      if (r > 240 && g > 240 && b > 240) continue;
      const key = `${Math.floor(r / q)},${Math.floor(g / q)},${Math.floor(b / q)}`;
      let entry = buckets.get(key);
      if (!entry) {
        entry = { r: 0, g: 0, b: 0, count: 0 };
        buckets.set(key, entry);
      }
      entry.r += r;
      entry.g += g;
      entry.b += b;
      entry.count++;
    }
  }

  let best = null;
  for (const e of buckets.values()) {
    if (!best || e.count > best.count) best = e;
  }

  const rgb = best
    ? [Math.round(best.r / best.count), Math.round(best.g / best.count), Math.round(best.b / best.count)]
    : [138, 124, 110];

  const color =
    '#' +
    rgb
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
      .join('');

  // Extract a clean 64x64 center material swatch mirrored into a 128x128 tile
  const crop = document.createElement('canvas');
  crop.width = 128;
  crop.height = 128;
  const cctx = crop.getContext('2d');
  const sx = Math.floor(size * 0.35);
  const sy = Math.floor(size * 0.35);
  const sw = Math.floor(size * 0.3);
  cctx.fillStyle = color;
  cctx.fillRect(0, 0, 128, 128);
  cctx.globalAlpha = 0.45;
  cctx.drawImage(c, sx, sy, sw, sw, 0, 0, 64, 64);
  cctx.save();
  cctx.translate(128, 0);
  cctx.scale(-1, 1);
  cctx.drawImage(c, sx, sy, sw, sw, 0, 0, 64, 64);
  cctx.restore();
  cctx.save();
  cctx.translate(0, 128);
  cctx.scale(1, -1);
  cctx.drawImage(c, sx, sy, sw, sw, 0, 0, 64, 64);
  cctx.restore();
  cctx.save();
  cctx.translate(128, 128);
  cctx.scale(-1, -1);
  cctx.drawImage(c, sx, sy, sw, sw, 0, 0, 64, 64);
  cctx.restore();

  return {
    color,
    textureUrl: crop.toDataURL('image/jpeg', 0.8),
  };
}
