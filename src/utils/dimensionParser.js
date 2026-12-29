/**
 * Utilities for true-scale furniture:
 *  - Smart dimension parser (inches, cm, mm, feet, meters) from pasted product specs
 *  - Product photo color & texture sampler (ignores white e-commerce backgrounds)
 */

export const FURNITURE_PRESETS = {
  sofa: { label: 'Sofa', width: 2.1, depth: 0.92, height: 0.82, color: '#7d756d' },
  sectional: { label: 'L-Sectional Sofa', width: 2.55, depth: 1.65, height: 0.82, color: '#726b64' },
  bed: { label: 'Queen Bed', width: 1.6, depth: 2.05, height: 1.05, color: '#c9c2b8' },
  table: { label: 'Dining Table', width: 1.8, depth: 0.9, height: 0.76, color: '#9c7149' },
  'round-table': { label: 'Round Table', width: 1.2, depth: 1.2, height: 0.76, color: '#a0764e' },
  desk: { label: 'Desk', width: 1.4, depth: 0.7, height: 0.75, color: '#8f6743' },
  'coffee-table': { label: 'Coffee Table', width: 1.15, depth: 0.6, height: 0.42, color: '#9a714c' },
  chair: { label: 'Armchair', width: 0.82, depth: 0.84, height: 0.8, color: '#8c664a' },
  'tv-stand': { label: 'TV Console', width: 1.65, depth: 0.45, height: 0.55, color: '#5c4636' },
  bookshelf: { label: 'Bookshelf', width: 0.95, depth: 0.34, height: 1.9, color: '#7d5c3e' },
  rug: { label: 'Area Rug', width: 2.4, depth: 1.7, height: 0.02, color: '#c4b8a6' },
};

/**
 * Parses pasted dimension text like:
 *   84" W x 36" D x 32" H
 *   210 x 95 x 82 cm
 *   W 160cm D 205cm H 105cm
 *   1.8m x 0.9m x 0.76m
 * Returns { width, depth, height } in meters (or null if unparseable).
 */
export function parseDimensionsText(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  // Detect unit
  let factor = null;
  if (/\bmm\b/.test(text)) factor = 0.001;
  else if (/\bcm\b/.test(text)) factor = 0.01;
  else if (/"|\bin\b|\binch|\binches\b/.test(text)) factor = 0.0254;
  else if (/'|\bft\b|\bfeet\b|\bfoot\b/.test(text)) factor = 0.3048;
  else if (/\bm\b|\bmeter|\bmetre/.test(text)) factor = 1;

  // Try labeled values first (e.g., W: 84, D: 36, H: 32)
  const wMatch = text.match(/(?:w|width)[\s:=]*(\d+(?:\.\d+)?)/);
  const dMatch = text.match(/(?:d|depth|l|length)[\s:=]*(\d+(?:\.\d+)?)/);
  const hMatch = text.match(/(?:h|height)[\s:=]*(\d+(?:\.\d+)?)/);

  let wVal = wMatch ? parseFloat(wMatch[1]) : null;
  let dVal = dMatch ? parseFloat(dMatch[1]) : null;
  let hVal = hMatch ? parseFloat(hMatch[1]) : null;

  if (wVal === null || dVal === null) {
    // Fallback: extract up to 3 plain numbers in order W x D x H
    const nums = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((n) => n > 0);
    if (nums.length < 2) return null;
    wVal = nums[0];
    dVal = nums[1];
    hVal = nums[2] ?? null;
  }

  // Heuristic unit detection if user omitted units
  if (factor === null) {
    const maxVal = Math.max(wVal || 0, dVal || 0, hVal || 0);
    if (maxVal > 350) factor = 0.001; // mm
    else if (maxVal > 12) factor = 0.01; // cm (or inches; cm is safest default when ambiguous)
    else factor = 1; // meters
  }

  const clampM = (v, fallback) =>
    v !== null && Number.isFinite(v) ? Math.max(0.02, Math.min(12, Math.round(v * factor * 1000) / 1000)) : fallback;

  return {
    width: clampM(wVal, 1.0),
    depth: clampM(dVal, 0.8),
    height: hVal !== null ? clampM(hVal, 0.75) : null,
  };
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
