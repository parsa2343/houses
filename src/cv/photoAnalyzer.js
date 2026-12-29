/**
 * Pure client-side Room Photo Analyzer (HTML5 Canvas).
 * Extracts realistic architectural appearance from uploaded room photos:
 *  - Dominant wall color & seamless wall texture patch
 *  - Dominant floor color & seamless mirror-tiled floor texture patch
 *  - Ceiling tint & lighting warmth/brightness
 *  - Clean cropped wall elevation texture for per-wall photo mapping
 */

/**
 * Analyzes an array of HTMLImageElement room photos and returns extracted
 * colors, seamless canvas data URLs, and interior lighting parameters.
 */
export function analyzeRoomPhotos(images) {
  if (!images || images.length === 0) return null;

  const wallSamples = [];
  const floorSamples = [];
  const ceilingSamples = [];
  let warmthAccum = 0;
  let lumAccum = 0;
  let bestWallPatch = null;
  let bestWallScore = Infinity;
  let bestFloorPatch = null;
  let bestFloorScore = Infinity;

  for (const img of images) {
    const w = 240;
    const h = Math.max(120, Math.round((img.height / Math.max(1, img.width)) * w));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    // Sample regions:
    // Top 0..16% -> Ceiling
    // Middle 20..56% -> Walls
    // Bottom 70..96% -> Floor
    const ceilEnd = Math.floor(h * 0.16);
    const wallStart = Math.floor(h * 0.2);
    const wallEnd = Math.floor(h * 0.56);
    const floorStart = Math.floor(h * 0.7);
    const floorEnd = Math.floor(h * 0.96);

    let imgWarmth = 0;
    let imgLum = 0;
    let imgCount = 0;

    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

        imgWarmth += (r - b) / 255;
        imgLum += lum / 255;
        imgCount++;

        // Ignore blown-out window glare and pitch-black shadows for surface sampling
        if (lum > 246 || lum < 22) continue;

        if (y < ceilEnd && sat < 0.35) {
          ceilingSamples.push([r, g, b]);
        } else if (y >= wallStart && y <= wallEnd && sat < 0.55) {
          wallSamples.push([r, g, b]);
        } else if (y >= floorStart && y <= floorEnd) {
          floorSamples.push([r, g, b]);
        }
      }
    }

    if (imgCount > 0) {
      warmthAccum += imgWarmth / imgCount;
      lumAccum += imgLum / imgCount;
    }

    // Find the cleanest, most uniform patch in the wall band & floor band for seamless tiling
    const wallCandidate = findCleanestPatch(canvas, data, w, h, wallStart, wallEnd);
    if (wallCandidate && wallCandidate.variance < bestWallScore) {
      bestWallScore = wallCandidate.variance;
      bestWallPatch = wallCandidate.canvas;
    }

    const floorCandidate = findCleanestPatch(canvas, data, w, h, floorStart, floorEnd);
    if (floorCandidate && floorCandidate.variance < bestFloorScore) {
      bestFloorScore = floorCandidate.variance;
      bestFloorPatch = floorCandidate.canvas;
    }
  }

  const wallRGB = dominantColor(wallSamples, [238, 234, 226]);
  const floorRGB = dominantColor(floorSamples, [182, 146, 108]);
  const ceilingRGB = dominantColor(ceilingSamples, [246, 245, 241]);

  const avgWarmth = warmthAccum / images.length; // typically -0.15 (cool) to +0.25 (warm)
  const avgLum = lumAccum / images.length; // typically 0.25 to 0.78

  // Build seamless mirror-tiled 256x256 textures from the cleanest extracted patches
  const wallTextureUrl = bestWallPatch ? makeSeamlessTileDataUrl(bestWallPatch, 256, 0.35, wallRGB) : null;
  const floorTextureUrl = bestFloorPatch ? makeSeamlessTileDataUrl(bestFloorPatch, 256, 0.85, floorRGB) : null;

  // Estimate floor roughness (more contrasty wood/carpet -> slightly higher roughness)
  const floorRoughness = clamp(0.42 + Math.min(0.45, bestFloorScore / 1800), 0.35, 0.88);

  return {
    wallColor: rgbToHex(wallRGB),
    floorColor: rgbToHex(floorRGB),
    ceilingColor: rgbToHex(ceilingRGB),
    wallTextureUrl,
    floorTextureUrl,
    floorRoughness,
    lightWarmth: clamp(avgWarmth, -0.2, 0.3),
    lightBrightness: clamp(0.75 + avgLum * 0.75, 0.8, 1.45),
    photoCount: images.length,
  };
}

/**
 * Finds the square patch with the lowest color variance inside [yStart..yEnd]
 * (avoids furniture edges/clutter to isolate clean wall or floor material).
 */
function findCleanestPatch(srcCanvas, data, w, h, yStart, yEnd) {
  const bandH = yEnd - yStart;
  const patchSize = Math.min(56, Math.max(24, Math.floor(bandH * 0.75)));
  if (patchSize < 20 || w < patchSize + 8) return null;

  let best = null;
  const stepX = Math.max(12, Math.floor((w - patchSize) / 6));
  const stepY = Math.max(10, Math.floor((bandH - patchSize) / 2));

  for (let py = yStart; py + patchSize <= yEnd; py += stepY) {
    for (let px = 6; px + patchSize <= w - 6; px += stepX) {
      let sumR = 0, sumG = 0, sumB = 0, count = 0;
      for (let y = py; y < py + patchSize; y += 2) {
        for (let x = px; x < px + patchSize; x += 2) {
          const idx = (y * w + x) * 4;
          sumR += data[idx];
          sumG += data[idx + 1];
          sumB += data[idx + 2];
          count++;
        }
      }
      if (count === 0) continue;
      const meanR = sumR / count;
      const meanG = sumG / count;
      const meanB = sumB / count;
      const meanLum = 0.299 * meanR + 0.587 * meanG + 0.114 * meanB;
      // Avoid blown-out windows or pure black voids
      if (meanLum > 242 || meanLum < 25) continue;

      let varSum = 0;
      for (let y = py; y < py + patchSize; y += 2) {
        for (let x = px; x < px + patchSize; x += 2) {
          const idx = (y * w + x) * 4;
          const dr = data[idx] - meanR;
          const dg = data[idx + 1] - meanG;
          const db = data[idx + 2] - meanB;
          varSum += dr * dr + dg * dg + db * db;
        }
      }
      const variance = varSum / count;
      if (!best || variance < best.variance) {
        best = { px, py, patchSize, variance };
      }
    }
  }

  if (!best) return null;
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = best.patchSize;
  patchCanvas.height = best.patchSize;
  const pctx = patchCanvas.getContext('2d');
  pctx.drawImage(
    srcCanvas,
    best.px,
    best.py,
    best.patchSize,
    best.patchSize,
    0,
    0,
    best.patchSize,
    best.patchSize
  );
  return { canvas: patchCanvas, variance: best.variance };
}

/**
 * Turns a small material patch into a seamless 2x2 mirrored tile
 * so there are zero visible borders when repeated across walls or floors.
 */
function makeSeamlessTileDataUrl(patchCanvas, outSize = 256, blendStrength = 0.75, fallbackRGB = [230, 230, 230]) {
  const half = outSize / 2;
  const c = document.createElement('canvas');
  c.width = outSize;
  c.height = outSize;
  const ctx = c.getContext('2d');

  // Base solid color fill
  ctx.fillStyle = `rgb(${fallbackRGB[0]},${fallbackRGB[1]},${fallbackRGB[2]})`;
  ctx.fillRect(0, 0, outSize, outSize);

  ctx.save();
  ctx.globalAlpha = blendStrength;
  // Top-left (normal)
  ctx.drawImage(patchCanvas, 0, 0, half, half);
  // Top-right (flipped X)
  ctx.save();
  ctx.translate(outSize, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(patchCanvas, 0, 0, half, half);
  ctx.restore();
  // Bottom-left (flipped Y)
  ctx.save();
  ctx.translate(0, outSize);
  ctx.scale(1, -1);
  ctx.drawImage(patchCanvas, 0, 0, half, half);
  ctx.restore();
  // Bottom-right (flipped XY)
  ctx.save();
  ctx.translate(outSize, outSize);
  ctx.scale(-1, -1);
  ctx.drawImage(patchCanvas, 0, 0, half, half);
  ctx.restore();
  ctx.restore();

  return c.toDataURL('image/jpeg', 0.84);
}

/**
 * Quantized color histogram to find the most frequent architectural surface color.
 */
function dominantColor(samples, fallback) {
  if (!samples || samples.length === 0) return fallback;
  const buckets = new Map();
  const q = 16; // 16-level bucket step
  for (const [r, g, b] of samples) {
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
  let best = null;
  for (const entry of buckets.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  if (!best) return fallback;
  return [
    Math.round(best.r / best.count),
    Math.round(best.g / best.count),
    Math.round(best.b / best.count),
  ];
}

/**
 * Downscales an uploaded photo (for per-wall texture or exterior window view)
 * to a crisp, memory-friendly data URL so 3D rendering & .glb export stay fast.
 */
export function resizeImageToDataUrl(img, maxDim = 1024, quality = 0.85) {
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(origW, origH));
  const w = Math.max(16, Math.round(origW * scale));
  const h = Math.max(16, Math.round(origH * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', quality);
}

function rgbToHex([r, g, b]) {
  return (
    '#' +
    [r, g, b]
      .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}
