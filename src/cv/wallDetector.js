/**
 * Pure client-side floor plan wall detector (HTML5 Canvas pixel pipeline).
 * Detects structural walls from uploaded floor plan images (PNG/JPG/WebP/SVG),
 * filters out thin annotations/furniture noise, merges collinear wall bands,
 * snaps corners/T-junctions, and converts coordinates to real-world meters.
 */

import { genId } from '../state/store.js';

export function detectWallsFromImage(img, options = {}) {
  const {
    threshold = 145,
    pixelsPerMeter = 50,
    minWallMeters = 0.6,
    mergeGapMeters = 0.25,
    defaultWallHeight = 2.8,
    defaultWallThickness = 0.18,
  } = options;

  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) return { walls: [], stats: { rawBands: 0, finalWalls: 0 } };

  // Work at a clean processing resolution (max 760px on longest side)
  const maxDim = 760;
  const scale = Math.min(1, maxDim / Math.max(origW, origH));
  const w = Math.max(32, Math.round(origW * scale));
  const h = Math.max(32, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h).data;
  const binary = new Uint8Array(w * h);

  // 1. Grayscale & darkness threshold (ignore transparent pixels by compositing over white)
  for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
    const lum = 0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2];
    binary[p] = lum < threshold ? 1 : 0;
  }

  // 2. Light morphological cleanup: remove isolated 1px speckles while preserving 2px+ walls
  const cleaned = removeSpeckles(binary, w, h);

  const scaledPxPerMeter = pixelsPerMeter * scale;
  const minRunPx = Math.max(10, Math.round(minWallMeters * scaledPxPerMeter));
  const maxThicknessPx = Math.max(6, Math.round(0.55 * scaledPxPerMeter));

  // 3. Extract horizontal and vertical wall bands
  const horizBands = extractHorizontalBands(cleaned, w, h, minRunPx, maxThicknessPx);
  const vertBands = extractVerticalBands(cleaned, w, h, minRunPx, maxThicknessPx);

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
    if (Math.abs(x2 - x1) >= minWallMeters) {
      segments.push({ x1, y1: y, x2, y2: y, dir: 'h', thickness: thick });
    }
  }
  for (const b of vertBands) {
    const y1 = toMetersY(b.y1);
    const y2 = toMetersY(b.y2);
    const x = toMetersX(b.xCenter);
    const thick = clamp(b.thickness / scaledPxPerMeter, 0.1, 0.38);
    if (Math.abs(y2 - y1) >= minWallMeters) {
      segments.push({ x1: x, y1, x2: x, y2, dir: 'v', thickness: thick });
    }
  }

  const rawBands = segments.length;

  // 4. Merge collinear overlapping / nearly-touching segments
  segments = mergeCollinear(segments, mergeGapMeters, 0.24);

  // 5. Snap endpoints to nearby endpoints and perpendicular T-junctions
  snapEndpoints(segments, 0.28);

  // 6. Detect doorway-sized gaps between collinear walls, bridge them, and place actual doors
  const { bridgedSegments, detectedOpenings } = bridgeDoorwayGaps(segments, 0.52, 2.35, 0.24);

  // 7. Final deduplication and cleanup
  const walls = [];
  const doors = [];
  for (const s of bridgedSegments) {
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (len < Math.max(0.35, minWallMeters * 0.7)) continue;
    const wallId = genId('w');
    walls.push({
      id: wallId,
      x1: round3(s.x1),
      y1: round3(s.y1),
      x2: round3(s.x2),
      y2: round3(s.y2),
      thickness: round3(s.thickness || defaultWallThickness),
      height: defaultWallHeight,
    });

    const openings = detectedOpenings.get(s) || [];
    for (const op of openings) {
      const distFromStart = Math.hypot(op.cx - s.x1, op.cy - s.y1);
      const t = clamp(distFromStart / len, 0.08, 0.92);
      const doorWidth = round3(clamp(op.gapWidth, 0.74, Math.min(2.2, len - 0.16)));
      let style = 'single';
      if (doorWidth >= 1.55) style = 'double';
      else if (doorWidth >= 1.18) style = 'closet';

      doors.push({
        id: genId('d'),
        wallId,
        t: round3(t),
        width: doorWidth,
        height: 2.1,
        style,
        swingDir: 1,
        hingeSide: 'start',
      });
    }
  }

  return {
    walls,
    doors,
    stats: {
      rawBands,
      finalWalls: walls.length,
      finalDoors: doors.length,
    },
  };
}

function bridgeDoorwayGaps(segments, minDoorGap, maxDoorGap, perpTol) {
  const horiz = segments
    .filter((s) => s.dir === 'h')
    .map((s) => ({ ...s, x1: Math.min(s.x1, s.x2), x2: Math.max(s.x1, s.x2) }))
    .sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  const vert = segments
    .filter((s) => s.dir === 'v')
    .map((s) => ({ ...s, y1: Math.min(s.y1, s.y2), y2: Math.max(s.y1, s.y2) }))
    .sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1);

  const detectedOpenings = new Map();

  // Group horizontal walls by Y band and bridge doorway gaps
  const finalH = [];
  for (const s of horiz) {
    let bridged = false;
    for (const m of finalH) {
      if (Math.abs(m.y1 - s.y1) <= perpTol) {
        const gap = s.x1 - m.x2;
        if (gap >= minDoorGap && gap <= maxDoorGap) {
          const cx = (m.x2 + s.x1) / 2;
          const cy = (m.y1 + s.y1) / 2;
          m.x2 = Math.max(m.x2, s.x2);
          m.y1 = m.y2 = cy;
          m.thickness = Math.max(m.thickness, s.thickness);
          if (!detectedOpenings.has(m)) detectedOpenings.set(m, []);
          detectedOpenings.get(m).push({ cx, cy, gapWidth: gap });
          bridged = true;
          break;
        }
      }
    }
    if (!bridged) finalH.push(s);
  }

  // Group vertical walls by X band and bridge doorway gaps
  const finalV = [];
  for (const s of vert) {
    let bridged = false;
    for (const m of finalV) {
      if (Math.abs(m.x1 - s.x1) <= perpTol) {
        const gap = s.y1 - m.y2;
        if (gap >= minDoorGap && gap <= maxDoorGap) {
          const cx = (m.x1 + s.x1) / 2;
          const cy = (m.y2 + s.y1) / 2;
          m.y2 = Math.max(m.y2, s.y2);
          m.x1 = m.x2 = cx;
          m.thickness = Math.max(m.thickness, s.thickness);
          if (!detectedOpenings.has(m)) detectedOpenings.set(m, []);
          detectedOpenings.get(m).push({ cx, cy, gapWidth: gap });
          bridged = true;
          break;
        }
      }
    }
    if (!bridged) finalV.push(s);
  }

  return {
    bridgedSegments: [...finalH, ...finalV],
    detectedOpenings,
  };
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

function mergeCollinear(segments, gapTol, perpTol) {
  const horiz = segments.filter((s) => s.dir === 'h').sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  const vert = segments.filter((s) => s.dir === 'v').sort((a, b) => a.x1 - b.x1 || a.y1 - b.y1);

  const mergedH = [];
  for (const s of horiz) {
    let merged = false;
    for (const m of mergedH) {
      if (Math.abs(m.y1 - s.y1) <= perpTol) {
        if (s.x1 <= m.x2 + gapTol && s.x2 >= m.x1 - gapTol) {
          m.x1 = Math.min(m.x1, s.x1);
          m.x2 = Math.max(m.x2, s.x2);
          m.y1 = m.y2 = (m.y1 + s.y1) / 2;
          m.thickness = Math.max(m.thickness, s.thickness);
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
          m.y1 = Math.min(m.y1, s.y1);
          m.y2 = Math.max(m.y2, s.y2);
          m.x1 = m.x2 = (m.x1 + s.x1) / 2;
          m.thickness = Math.max(m.thickness, s.thickness);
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
