/**
 * Pure client-side floor plan wall detector (HTML5 Canvas pixel pipeline).
 * Detects structural walls from uploaded floor plan images (PNG/JPG/WebP/SVG),
 * filters out thin annotations/furniture noise, merges collinear wall bands,
 * snaps corners/T-junctions, and converts coordinates to real-world meters.
 */

import { genId } from '../state/store.js';

/** The picture as grey levels, at most `max` pixels on its long side, on white where it is transparent. */
export function greyOf(img, max) {
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  const scale = Math.min(1, max / Math.max(W, H));
  const w = Math.max(32, Math.round(W * scale));
  const h = Math.max(32, Math.round(H * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return greyFrom(ctx.getImageData(0, 0, w, h).data, w, h, W, H);
}

export function greyFrom(rgba, w, h, W = w, H = h) {
  const lum = new Uint8Array(w * h);
  for (let i = 0, p = 0; p < lum.length; i += 4, p++) lum[p] = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  return { lum, w, h, scale: w / W, origW: W, origH: H };
}

/** Walls of one picture at one darkness. `outline` reads walls drawn as two thin lines. */
export function detectWalls({ lum, w, h, scale, origW, origH }, options = {}) {
  const {
    threshold = 145,
    pixelsPerMeter = 50,
    minWallMeters = 0.6,
    mergeGapMeters = 0.25,
    defaultWallHeight = 2.8,
    defaultWallThickness = 0.18,
    outline = false,
  } = options;
  let binary = new Uint8Array(w * h);
  for (let p = 0; p < lum.length; p++) binary[p] = lum[p] < threshold ? 1 : 0;
  if (outline) binary = closeLines(binary, w, h, Math.max(3, Math.round(0.36 * pixelsPerMeter * scale)));

  // 2. Light morphological cleanup: remove isolated 1px speckles while preserving 2px+ walls
  const cleaned = outline ? binary : removeSpeckles(binary, w, h);

  const scaledPxPerMeter = pixelsPerMeter * scale;
  const minRunPx = Math.max(10, Math.round(minWallMeters * scaledPxPerMeter));
  const maxThicknessPx = Math.max(6, Math.round(0.55 * scaledPxPerMeter));

  // 3. Extract horizontal and vertical wall bands
  // A window's thin lines can bridge two walls; the wall itself is only where it is thick
  const least = Math.max(6, Math.round(0.3 * scaledPxPerMeter));
  const horizBands = extractHorizontalBands(cleaned, w, h, minRunPx, maxThicknessPx).flatMap((b) => thickRuns(b.x1, b.x2, b.yCenter, b.thickness, least, (u, v) => (v >= 0 && v < h ? cleaned[v * w + u] : 0)).map(([x1, x2]) => ({ ...b, x1, x2 })));
  const vertBands = extractVerticalBands(cleaned, w, h, minRunPx, maxThicknessPx).flatMap((b) => thickRuns(b.y1, b.y2, b.xCenter, b.thickness, least, (u, v) => (v >= 0 && v < w ? cleaned[u * w + v] : 0)).map(([y1, y2]) => ({ ...b, y1, y2 })));

  // Convert bands to meter-space segments centered on the image center
  const halfOrigW = origW / 2;
  const halfOrigH = origH / 2;
  const toMetersX = (px) => (px / scale - halfOrigW) / pixelsPerMeter;
  const toMetersY = (py) => (py / scale - halfOrigH) / pixelsPerMeter;

  let segments = [];
  for (const b of horizBands) {
    const x1 = toMetersX(b.x1);
    const x2 = toMetersX(b.x2);
    const y = toMetersY(b.yCenter);
    const thick = clamp(b.thickness / scaledPxPerMeter, 0.1, 0.38);
    if (Math.abs(x2 - x1) >= minWallMeters * 0.5) {
      segments.push({ x1, y1: y, x2, y2: y, dir: 'h', thickness: thick, px: b.thickness, dark: darkness(lum, w, h, b.x1, b.x2, b.yCenter, b.yCenter) });
    }
  }
  for (const b of vertBands) {
    const y1 = toMetersY(b.y1);
    const y2 = toMetersY(b.y2);
    const x = toMetersX(b.xCenter);
    const thick = clamp(b.thickness / scaledPxPerMeter, 0.1, 0.38);
    if (Math.abs(y2 - y1) >= minWallMeters * 0.5) {
      segments.push({ x1: x, y1, x2: x, y2, dir: 'v', thickness: thick, px: b.thickness, dark: darkness(lum, w, h, b.xCenter, b.xCenter, b.y1, b.y2) });
    }
  }

  const rawBands = segments.length;

  let tracks = [];
  // Door leaves, closet tracks and furniture are drawn lighter than the walls around them
  if (!outline && segments.length > 3) {
    const long = [...segments].sort((a, b) => length(b) * b.px - length(a) * a.px).slice(0, Math.ceil(segments.length / 3));
    const wallDark = long.map((s) => s.dark).sort((a, b) => a - b)[Math.floor(long.length / 2)];
    tracks = segments.filter((s) => s.dark >= wallDark + 50);
    segments = segments.filter((s) => s.dark < wallDark + 50);
  }

  // 4. Merge collinear overlapping / nearly-touching segments
  segments = mergeCollinear(segments, mergeGapMeters, 0.24);

  // 5. Snap endpoints to nearby endpoints and perpendicular T-junctions
  snapEndpoints(segments, 0.28);

  // 6. Lines much thinner than the walls, that lead nowhere, are furniture and door leaves
  const touches = (s, x, y) => segments.some((o) => o !== s && o.dir !== s.dir && (o.dir === 'h' ? Math.abs(o.y1 - y) < 0.12 && x > o.x1 - 0.12 && x < o.x2 + 0.12 : Math.abs(o.x1 - x) < 0.12 && y > o.y1 - 0.12 && y < o.y2 + 0.12));
  const held = segments.map((s) => touches(s, s.x1, s.y1) + touches(s, s.x2, s.y2));
  const firm = segments.filter((s, i) => held[i] === 2 && length(s) > 1).map((s) => s.px);
  const usual = firm.length ? Math.min(...firm) : 0;
  segments = segments.filter((s, i) => held[i] === 2 || s.px > usual * (held[i] ? 0.5 : 0.62));

  const asWall = (s) => ({ id: genId('w'), x1: round3(s.x1), y1: round3(s.y1), x2: round3(s.x2), y2: round3(s.y2), thickness: round3(s.thickness || defaultWallThickness), height: defaultWallHeight });
  const walls = [];
  for (const s of segments) {
    if (length(s) < Math.max(0.35, minWallMeters * 0.7)) continue;
    walls.push(asWall(s));
  }
  // A lighter line from wall to wall is a closet's sliding door
  const closets = tracks.filter((s) => length(s) > 1 && [[s.x1, s.y1], [s.x2, s.y2]].every(([x, y]) => segments.some((o) => o.dir !== s.dir && (o.dir === 'h' ? Math.abs(o.y1 - y) < 0.3 && x > o.x1 && x < o.x2 : Math.abs(o.x1 - x) < 0.3 && y > o.y1 && y < o.y2))));
  snapEndpoints([...segments, ...closets], 0.28);
  return { walls, rawBands, closets: closets.map(asWall) };
}

const length = (s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

/** Stretches of a band that are at least half as thick as the band. Short thin spots do not break it. */
function thickRuns(from, to, centre, thickness, least, at) {
  if (thickness < 5) return [[from, to]];
  const half = Math.floor(thickness / 2);
  const runs = [];
  let thin = 0;
  for (let u = from; u <= to; u++) {
    let n = 0;
    for (let v = -half; v <= half; v++) n += at(u, Math.round(centre) + v);
    if (n < thickness * 0.5) { thin++; continue; }
    const last = runs[runs.length - 1];
    if (last && thin < least) last[1] = u; else runs.push([u, u]);
    thin = 0;
  }
  return runs.filter(([a, b]) => b - a >= Math.min(least, (to - from) / 2));
}

/** Middle grey level along the centreline of a band. */
function darkness(lum, w, h, x1, x2, y1, y2) {
  const v = [];
  const n = 40;
  for (let i = 1; i < n; i++) {
    const x = clamp(Math.round(x1 + ((x2 - x1) * i) / n), 0, w - 1);
    const y = clamp(Math.round(y1 + ((y2 - y1) * i) / n), 0, h - 1);
    v.push(lum[y * w + x]);
  }
  return v.sort((a, b) => a - b)[n >> 1];
}

/** Fills the space between two parallel lines up to `r` pixels apart, so a hollow wall reads as a solid one. */
function closeLines(bin, w, h, r) {
  const out = new Uint8Array(bin);
  for (const [along, across, step, jump] of [[h, w, 1, w], [w, h, w, 1]]) {
    for (let i = 0; i < along; i++) {
      let last = -1e9;
      for (let j = 0; j < across; j++) {
        const p = i * jump + j * step;
        if (!bin[p]) continue;
        if (j - last > 1 && j - last <= r) for (let k = last + 1; k < j; k++) out[i * jump + k * step] = 1;
        last = j;
      }
    }
  }
  return out;
}

function removeSpeckles(bin, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (!bin[idx]) continue;
      // Keep pixel if it has at least 2 orthogonal/diagonal neighbors
      const n =
        bin[idx - 1] +
        bin[idx + 1] +
        bin[idx - w] +
        bin[idx + w] +
        bin[idx - w - 1] +
        bin[idx - w + 1] +
        bin[idx + w - 1] +
        bin[idx + w + 1];
      if (n >= 2) out[idx] = 1;
    }
  }
  return out;
}

function extractHorizontalBands(bin, w, h, minRunPx, maxThicknessPx) {
  const rowRuns = [];
  const gapAllowance = 2;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let x = 0;
    while (x < w) {
      if (!bin[row + x]) {
        x++;
        continue;
      }
      const start = x;
      let gaps = 0;
      let lastSolid = x;
      x++;
      while (x < w) {
        if (bin[row + x]) {
          lastSolid = x;
          gaps = 0;
        } else {
          gaps++;
          if (gaps > gapAllowance) break;
        }
        x++;
      }
      const runLen = lastSolid - start + 1;
      if (runLen >= minRunPx) {
        rowRuns.push({ y, x1: start, x2: lastSolid });
      }
    }
  }

  // Group vertically adjacent runs with similar X extents into bands
  const active = [];
  const finished = [];

  let i = 0;
  while (i < rowRuns.length) {
    const y = rowRuns[i].y;
    const currentRow = [];
    while (i < rowRuns.length && rowRuns[i].y === y) {
      currentRow.push(rowRuns[i++]);
    }

    const usedActive = new Set();
    for (const run of currentRow) {
      let bestIdx = -1;
      let bestOverlap = 0;
      for (let a = 0; a < active.length; a++) {
        if (usedActive.has(a)) continue;
        const band = active[a];
        if (y - band.y2 > 2) continue;
        const ov = Math.min(run.x2, band.x2) - Math.max(run.x1, band.x1);
        const minLen = Math.min(run.x2 - run.x1, band.x2 - band.x1);
        if (ov > minLen * 0.55 && ov > bestOverlap) {
          bestOverlap = ov;
          bestIdx = a;
        }
      }
      if (bestIdx >= 0) {
        usedActive.add(bestIdx);
        const band = active[bestIdx];
        band.y2 = y;
        band.x1 = Math.min(band.x1, run.x1);
        band.x2 = Math.max(band.x2, run.x2);
        band.count++;
      } else {
        active.push({ x1: run.x1, x2: run.x2, y1: y, y2: y, count: 1 });
      }
    }

    for (let a = active.length - 1; a >= 0; a--) {
      if (y - active[a].y2 >= 2) {
        finished.push(active.splice(a, 1)[0]);
      }
    }
  }
  finished.push(...active);

  return finished
    .filter((b) => {
      const thickness = b.y2 - b.y1 + 1;
      const length = b.x2 - b.x1 + 1;
      return thickness >= 2 && thickness <= maxThicknessPx && length / thickness >= 2.0;
    })
    .map((b) => ({
      x1: b.x1,
      x2: b.x2,
      yCenter: (b.y1 + b.y2) / 2,
      thickness: b.y2 - b.y1 + 1,
    }));
}

function extractVerticalBands(bin, w, h, minRunPx, maxThicknessPx) {
  const colRuns = [];
  const gapAllowance = 2;

  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!bin[y * w + x]) {
        y++;
        continue;
      }
      const start = y;
      let gaps = 0;
      let lastSolid = y;
      y++;
      while (y < h) {
        if (bin[y * w + x]) {
          lastSolid = y;
          gaps = 0;
        } else {
          gaps++;
          if (gaps > gapAllowance) break;
        }
        y++;
      }
      const runLen = lastSolid - start + 1;
      if (runLen >= minRunPx) {
        colRuns.push({ x, y1: start, y2: lastSolid });
      }
    }
  }

  const active = [];
  const finished = [];

  let i = 0;
  while (i < colRuns.length) {
    const x = colRuns[i].x;
    const currentCol = [];
    while (i < colRuns.length && colRuns[i].x === x) {
      currentCol.push(colRuns[i++]);
    }

    const usedActive = new Set();
    for (const run of currentCol) {
      let bestIdx = -1;
      let bestOverlap = 0;
      for (let a = 0; a < active.length; a++) {
        if (usedActive.has(a)) continue;
        const band = active[a];
        if (x - band.x2 > 2) continue;
        const ov = Math.min(run.y2, band.y2) - Math.max(run.y1, band.y1);
        const minLen = Math.min(run.y2 - run.y1, band.y2 - band.y1);
        if (ov > minLen * 0.55 && ov > bestOverlap) {
          bestOverlap = ov;
          bestIdx = a;
        }
      }
      if (bestIdx >= 0) {
        usedActive.add(bestIdx);
        const band = active[bestIdx];
        band.x2 = x;
        band.y1 = Math.min(band.y1, run.y1);
        band.y2 = Math.max(band.y2, run.y2);
        band.count++;
      } else {
        active.push({ y1: run.y1, y2: run.y2, x1: x, x2: x, count: 1 });
      }
    }

    for (let a = active.length - 1; a >= 0; a--) {
      if (x - active[a].x2 >= 2) {
        finished.push(active.splice(a, 1)[0]);
      }
    }
  }
  finished.push(...active);

  return finished
    .filter((b) => {
      const thickness = b.x2 - b.x1 + 1;
      const length = b.y2 - b.y1 + 1;
      return thickness >= 2 && thickness <= maxThicknessPx && length / thickness >= 2.0;
    })
    .map((b) => ({
      y1: b.y1,
      y2: b.y2,
      xCenter: (b.x1 + b.x2) / 2,
      thickness: b.x2 - b.x1 + 1,
    }));
}

/** Two pieces of one wall: side by side they add up to its thickness, end to end the longer one sets its line. */
function joinAcross(m, s, u, v) {
  const both = Math.min(m[`${u}2`], s[`${u}2`]) - Math.max(m[`${u}1`], s[`${u}1`]);
  if (both > 0.6 * Math.min(length(m), length(s))) {
    const lo = Math.min(m[`${v}1`] - m.thickness / 2, s[`${v}1`] - s.thickness / 2);
    const hi = Math.max(m[`${v}1`] + m.thickness / 2, s[`${v}1`] + s.thickness / 2);
    m.px = Math.max(m.px, s.px, (m.px * (hi - lo)) / m.thickness);
    m.thickness = Math.min(0.38, hi - lo);
    m[`${v}1`] = m[`${v}2`] = (lo + hi) / 2;
  } else {
    if (length(s) > length(m)) m[`${v}1`] = m[`${v}2`] = s[`${v}1`];
    m.px = Math.max(m.px, s.px);
    m.thickness = Math.max(m.thickness, s.thickness);
  }
}

function mergeCollinear(segments, gapTol, perpTol) {
  const horiz = segments.filter((s) => s.dir === 'h').sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  const vert = segments.filter((s) => s.dir === 'v').sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1);

  const mergedH = [];
  for (const s of horiz) {
    let merged = false;
    for (const m of mergedH) {
      if (Math.abs(m.y1 - s.y1) <= perpTol) {
        if (s.x1 <= m.x2 + gapTol && s.x2 >= m.x1 - gapTol) {
          joinAcross(m, s, 'x', 'y');
          m.x1 = Math.min(m.x1, s.x1);
          m.x2 = Math.max(m.x2, s.x2);
          merged = true;
          break;
        }
      }
    }
    if (!merged) mergedH.push({ ...s });
  }

  const mergedV = [];
  for (const s of vert) {
    let merged = false;
    for (const m of mergedV) {
      if (Math.abs(m.x1 - s.x1) <= perpTol) {
        if (s.y1 <= m.y2 + gapTol && s.y2 >= m.y1 - gapTol) {
          joinAcross(m, s, 'y', 'x');
          m.y1 = Math.min(m.y1, s.y1);
          m.y2 = Math.max(m.y2, s.y2);
          merged = true;
          break;
        }
      }
    }
    if (!merged) mergedV.push({ ...s });
  }

  return [...mergedH, ...mergedV];
}

function snapEndpoints(segments, snapDist) {
  // Snap horizontal endpoints to nearby vertical walls and vice versa (L-corners & T-junctions)
  for (const s of segments) {
    if (s.dir === 'h') {
      for (const other of segments) {
        if (other.dir !== 'v') continue;
        if (s.y1 >= other.y1 - snapDist && s.y1 <= other.y2 + snapDist) {
          if (Math.abs(s.x1 - other.x1) <= snapDist) s.x1 = other.x1;
          if (Math.abs(s.x2 - other.x1) <= snapDist) s.x2 = other.x1;
        }
      }
    } else {
      for (const other of segments) {
        if (other.dir !== 'h') continue;
        if (s.x1 >= other.x1 - snapDist && s.x1 <= other.x2 + snapDist) {
          if (Math.abs(s.y1 - other.y1) <= snapDist) s.y1 = other.y1;
          if (Math.abs(s.y2 - other.y1) <= snapDist) s.y2 = other.y1;
        }
      }
    }
  }
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}
