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
  const grayMask = new Uint8Array(w * h);

  // 1. Grayscale wall mask (dark structural walls) + neutral-gray architectural door mask
  //    (catches gray sliding closet tracks, gray hinged door leaves, and gray bifold/double doors
  //     while ignoring warm beige wood flooring where max-min channel spread is higher).
  for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
    const r = imgData[i];
    const g = imgData[i + 1];
    const b = imgData[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (lum < threshold) {
      binary[p] = 1;
    } else if (spread <= 24 && lum >= 92 && lum <= 212) {
      grayMask[p] = 1;
    }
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
  const toPxX = (mx) => Math.round((mx * pixelsPerMeter + halfOrigW) * scale);
  const toPxY = (my) => Math.round((my * pixelsPerMeter + halfOrigH) * scale);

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
  const { bridgedSegments, detectedOpenings } = bridgeDoorwayGaps(segments, 0.45, 2.4, 0.28);

  // 7. Build final wall + door list from collinear doorway bridges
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
      const doorWidth = round3(clamp(op.gapWidth, 0.72, Math.min(2.25, len - 0.14)));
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

  // 8. Detect neutral-gray sliding closet doors spanning between walls (e.g. bedroom reach-in closets)
  const grayClosets = detectGraySlidingDoors(
    grayMask,
    w,
    h,
    scaledPxPerMeter,
    toMetersX,
    toMetersY,
    walls,
    defaultWallHeight
  );
  for (const gc of grayClosets) {
    const wallId = genId('w');
    walls.push({
      id: wallId,
      x1: round3(gc.x1),
      y1: round3(gc.y1),
      x2: round3(gc.x2),
      y2: round3(gc.y2),
      thickness: 0.14,
      height: defaultWallHeight,
    });
    const len = Math.hypot(gc.x2 - gc.x1, gc.y2 - gc.y1);
    doors.push({
      id: genId('d'),
      wallId,
      t: 0.5,
      width: round3(clamp(len - 0.14, 0.85, 2.5)),
      height: 2.1,
      style: 'closet',
      swingDir: 1,
      hingeSide: 'start',
    });
  }

  // 9. Detect neutral-gray bifold/double doors spanning between parallel wall endpoints (e.g. laundry/closets)
  const endpointDoors = detectGrayEndpointDoors(
    grayMask,
    w,
    h,
    toPxX,
    toPxY,
    walls,
    defaultWallHeight
  );
  for (const ed of endpointDoors) {
    const wallId = genId('w');
    walls.push({
      id: wallId,
      x1: round3(ed.x1),
      y1: round3(ed.y1),
      x2: round3(ed.x2),
      y2: round3(ed.y2),
      thickness: 0.14,
      height: defaultWallHeight,
    });
    const len = Math.hypot(ed.x2 - ed.x1, ed.y2 - ed.y1);
    doors.push({
      id: genId('d'),
      wallId,
      t: 0.5,
      width: round3(clamp(len - 0.08, 0.65, 2.2)),
      height: 2.1,
      style: ed.style,
      swingDir: 1,
      hingeSide: 'start',
    });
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
    .map((s) => ({ ...s, x1: Math.min(s.x1, s.x2), x2: Math.max(s.x1, s.x2) }));
  const vert = segments
    .filter((s) => s.dir === 'v')
    .map((s) => ({ ...s, y1: Math.min(s.y1, s.y2), y2: Math.max(s.y1, s.y2) }));

  const detectedOpenings = new Map();

  // Cluster horizontal segments into Y-bands FIRST, then sort strictly by x1 ascending!
  const yBands = [];
  for (const s of horiz) {
    let band = yBands.find((b) => Math.abs(b.y - s.y1) <= perpTol);
    if (!band) {
      band = { y: s.y1, items: [] };
      yBands.push(band);
    }
    band.items.push(s);
  }

  const finalH = [];
  for (const band of yBands) {
    band.items.sort((a, b) => a.x1 - b.x1);
    let current = band.items[0];
    for (let i = 1; i < band.items.length; i++) {
      const next = band.items[i];
      const gap = next.x1 - current.x2;
      if (gap >= minDoorGap && gap <= maxDoorGap) {
        const cx = (current.x2 + next.x1) / 2;
        const cy = (current.y1 + next.y1) / 2;
        current.x2 = Math.max(current.x2, next.x2);
        current.y1 = current.y2 = cy;
        current.thickness = Math.max(current.thickness, next.thickness);
        if (!detectedOpenings.has(current)) detectedOpenings.set(current, []);
        detectedOpenings.get(current).push({ cx, cy, gapWidth: gap });
      } else {
        finalH.push(current);
        current = next;
      }
    }
    if (current) finalH.push(current);
  }

  // Cluster vertical segments into X-bands FIRST, then sort strictly by y1 ascending!
  const xBands = [];
  for (const s of vert) {
    let band = xBands.find((b) => Math.abs(b.x - s.x1) <= perpTol);
    if (!band) {
      band = { x: s.x1, items: [] };
      xBands.push(band);
    }
    band.items.push(s);
  }

  const finalV = [];
  for (const band of xBands) {
    band.items.sort((a, b) => a.y1 - b.y1);
    let current = band.items[0];
    for (let i = 1; i < band.items.length; i++) {
      const next = band.items[i];
      const gap = next.y1 - current.y2;
      if (gap >= minDoorGap && gap <= maxDoorGap) {
        const cx = (current.x1 + next.x1) / 2;
        const cy = (current.y2 + next.y1) / 2;
        current.y2 = Math.max(current.y2, next.y2);
        current.x1 = current.x2 = cx;
        current.thickness = Math.max(current.thickness, next.thickness);
        if (!detectedOpenings.has(current)) detectedOpenings.set(current, []);
        detectedOpenings.get(current).push({ cx, cy, gapWidth: gap });
      } else {
        finalV.push(current);
        current = next;
      }
    }
    if (current) finalV.push(current);
  }

  return {
    bridgedSegments: [...finalH, ...finalV],
    detectedOpenings,
  };
}

/**
 * Finds straight neutral-gray sliding closet door tracks spanning between two perpendicular walls.
 */
function detectGraySlidingDoors(grayMask, w, h, scaledPxPerMeter, toMetersX, toMetersY, walls) {
  const minRunPx = Math.max(18, Math.round(0.95 * scaledPxPerMeter));
  const maxThickPx = Math.max(8, Math.round(0.32 * scaledPxPerMeter));
  const hBands = extractHorizontalBands(grayMask, w, h, minRunPx, maxThickPx);
  const vBands = extractVerticalBands(grayMask, w, h, minRunPx, maxThickPx);

  const results = [];
  const nearExistingWall = (x1, y1, x2, y2) => {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    for (const wall of walls) {
      const d = pointToSegDist(mx, my, wall.x1, wall.y1, wall.x2, wall.y2);
      if (d < 0.32) return true;
    }
    return false;
  };

  const touchesPerpWall = (px, py, targetDir) => {
    for (const wall of walls) {
      const isH = Math.abs(wall.y2 - wall.y1) < 0.12;
      const isV = Math.abs(wall.x2 - wall.x1) < 0.12;
      if (targetDir === 'h' && !isH) continue;
      if (targetDir === 'v' && !isV) continue;
      const d = pointToSegDist(px, py, wall.x1, wall.y1, wall.x2, wall.y2);
      if (d < 0.35) return wall;
    }
    return null;
  };

  for (const b of vBands) {
    const x = toMetersX(b.xCenter);
    const y1 = toMetersY(b.y1);
    const y2 = toMetersY(b.y2);
    if (Math.abs(y2 - y1) < 0.95) continue;
    if (nearExistingWall(x, y1, x, y2)) continue;
    const topW = touchesPerpWall(x, y1, 'h');
    const botW = touchesPerpWall(x, y2, 'h');
    if (topW && botW) {
      results.push({ x1: x, y1: topW.y1, x2: x, y2: botW.y1 });
    }
  }

  for (const b of hBands) {
    const y = toMetersY(b.yCenter);
    const x1 = toMetersX(b.x1);
    const x2 = toMetersX(b.x2);
    if (Math.abs(x2 - x1) < 0.95) continue;
    if (nearExistingWall(x1, y, x2, y)) continue;
    const leftW = touchesPerpWall(x1, y, 'v');
    const rightW = touchesPerpWall(x2, y, 'v');
    if (leftW && rightW) {
      results.push({ x1: leftW.x1, y1: y, x2: rightW.x1, y2: y });
    }
  }

  return results;
}

/**
 * Finds neutral-gray bifold/double doors spanning between aligned endpoints of two parallel walls
 * (e.g. Laundry room or hallway closet openings).
 */
function detectGrayEndpointDoors(grayMask, w, h, toPxX, toPxY, walls) {
  const results = [];
  const sampleGrayDensity = (x1, y1, x2, y2) => {
    const px1 = toPxX(x1);
    const py1 = toPxY(y1);
    const px2 = toPxX(x2);
    const py2 = toPxY(y2);
    const minX = clamp(Math.min(px1, px2) - 8, 0, w - 1);
    const maxX = clamp(Math.max(px1, px2) + 8, 0, w - 1);
    const minY = clamp(Math.min(py1, py2) - 8, 0, h - 1);
    const maxY = clamp(Math.max(py1, py2) + 8, 0, h - 1);
    let hits = 0;
    let total = 0;
    for (let y = minY; y <= maxY; y += 2) {
      const row = y * w;
      for (let x = minX; x <= maxX; x += 2) {
        if (grayMask[row + x]) hits++;
        total++;
      }
    }
    return total > 0 ? hits / total : 0;
  };

  const hasWallBetween = (x1, y1, x2, y2) => {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    for (const wall of walls) {
      if (pointToSegDist(mx, my, wall.x1, wall.y1, wall.x2, wall.y2) < 0.28) return true;
    }
    return false;
  };

  const vWalls = walls.filter((wl) => Math.abs(wl.x2 - wl.x1) < 0.12);
  const hWalls = walls.filter((wl) => Math.abs(wl.y2 - wl.y1) < 0.12);

  // Horizontal bifold/double doors between two vertical walls' aligned endpoints
  for (let i = 0; i < vWalls.length; i++) {
    for (let j = i + 1; j < vWalls.length; j++) {
      const a = vWalls[i];
      const b = vWalls[j];
      const gap = Math.abs(a.x1 - b.x1);
      if (gap < 0.55 || gap > 2.15) continue;
      for (const ya of [a.y1, a.y2]) {
        for (const yb of [b.y1, b.y2]) {
          if (Math.abs(ya - yb) > 0.3) continue;
          const y = (ya + yb) / 2;
          if (hasWallBetween(a.x1, y, b.x1, y)) continue;
          if (sampleGrayDensity(a.x1, y, b.x1, y) >= 0.06) {
            results.push({ x1: a.x1, y1: y, x2: b.x1, y2: y, style: gap >= 1.15 ? 'double' : 'single' });
          }
        }
      }
    }
  }

  // Vertical bifold/double doors between two horizontal walls' aligned endpoints
  for (let i = 0; i < hWalls.length; i++) {
    for (let j = i + 1; j < hWalls.length; j++) {
      const a = hWalls[i];
      const b = hWalls[j];
      const gap = Math.abs(a.y1 - b.y1);
      if (gap < 0.55 || gap > 2.15) continue;
      for (const xa of [a.x1, a.x2]) {
        for (const xb of [b.x1, b.x2]) {
          if (Math.abs(xa - xb) > 0.3) continue;
          const x = (xa + xb) / 2;
          if (hasWallBetween(x, a.y1, x, b.y1)) continue;
          if (sampleGrayDensity(x, a.y1, x, b.y1) >= 0.06) {
            results.push({ x1: x, y1: a.y1, x2: x, y2: b.y1, style: gap >= 1.15 ? 'double' : 'single' });
          }
        }
      }
    }
  }

  return results;
}

function pointToSegDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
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
