/**
 * Procedural materials. Every texture knows how many metres it covers, and all geometry carries UVs in
 * metres, so a weave or a plank has the same real size on a stool and on a 6 m floor.
 */

import * as THREE from 'three';
import { lampColor } from '../furniture/warmth.js';
import { canPaint, paintSurface } from './shaderPaint.js';
import { quality } from '../utils/quality.js';
import { fireMaterial } from './fire.js';

const SIZE = 512;
const textures = new Map();

const rng = (seed) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

/** Paints a pair of tileable canvases: `c` is a near-white tint map, `b` a height map. */
function paint(kind) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = SIZE; return c; };
  const cc = mk();
  const bc = mk();
  const c = cc.getContext('2d');
  const b = bc.getContext('2d');
  const r = rng(kind.length * 991 + kind.charCodeAt(0) * 37);
  const fill = (x, v) => { x.fillStyle = v; x.fillRect(0, 0, SIZE, SIZE); };
  fill(c, '#fff');
  fill(b, '#808080');
  // Draws at every wrapped position, so tiles have no seams
  const wrap = (x, y, m, fn) => { for (const dx of [0, SIZE, -SIZE]) for (const dy of [0, SIZE, -SIZE]) if (x + dx > -m && x + dx < SIZE + m && y + dy > -m && y + dy < SIZE + m) fn(x + dx, y + dy); };
  const grey = (v, a = 1) => `rgba(${v},${v},${v},${a})`;
  const speck = (x, n, a, s = 1) => { for (let i = 0; i < n; i++) { x.fillStyle = grey(r() > 0.5 ? 255 : 0, a * r()); x.fillRect(r() * SIZE, r() * SIZE, s, s); } };

  if (kind === 'wood') {
    fill(c, '#f4f0ea');
    for (let i = 0; i < 900; i++) {
      const y = r() * SIZE;
      const x = r() * SIZE;
      const len = 90 + r() * 330;
      const a = 0.03 + r() * 0.08;
      const w = 0.6 + r() * 1.8;
      const k = (r() - 0.5) * 7;
      wrap(x, y, SIZE, (px, py) => {
        c.strokeStyle = r() > 0.25 ? `rgba(70,38,14,${a})` : `rgba(255,255,255,${a * 1.4})`;
        c.lineWidth = w;
        c.beginPath(); c.moveTo(px, py); c.bezierCurveTo(px + len / 3, py + k, px + (len * 2) / 3, py - k, px + len, py); c.stroke();
        b.strokeStyle = grey(70, a * 1.6); b.lineWidth = w;
        b.beginPath(); b.moveTo(px, py); b.bezierCurveTo(px + len / 3, py + k, px + (len * 2) / 3, py - k, px + len, py); b.stroke();
      });
    }
    for (let i = 0; i < 1500; i++) { const x = r() * SIZE; const y = r() * SIZE; c.fillStyle = `rgba(60,30,10,${0.1 + r() * 0.12})`; c.fillRect(x, y, 4 + r() * 9, 0.8); }
  } else if (kind === 'linen' || kind === 'cotton' || kind === 'rug') {
    const n = kind === 'cotton' ? 128 : kind === 'rug' ? 42 : 80;
    const s = SIZE / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const up = (i + j) % 2;
      const v = 205 + r() * 50;
      c.fillStyle = grey(Math.round(up ? v : v - 16));
      c.fillRect(i * s, j * s, s + 0.5, s + 0.5);
      const g = b.createLinearGradient(i * s, j * s, up ? (i + 1) * s : i * s, up ? j * s : (j + 1) * s);
      g.addColorStop(0, grey(40)); g.addColorStop(0.5, grey(up ? 225 : 190)); g.addColorStop(1, grey(40));
      b.fillStyle = g;
      b.fillRect(i * s, j * s, s, s);
    }
    if (kind === 'linen') for (let i = 0; i < 130; i++) { const h = r() > 0.5; c.fillStyle = grey(r() > 0.4 ? 255 : 90, 0.1 + r() * 0.16); const q = Math.floor(r() * n) * s; const o = r() * SIZE; const l = 50 + r() * 200; wrap(h ? o : q, h ? q : o, l, (x, y) => c.fillRect(x, y, h ? l : s, h ? s : l)); }
    if (kind === 'rug') speck(c, 9000, 0.25, 2);
  } else if (kind === 'boucle') {
    fill(c, '#cfcfcf'); fill(b, '#303030');
    for (let i = 0; i < 2600; i++) {
      const x = r() * SIZE; const y = r() * SIZE; const q = 5 + r() * 9; const v = 215 + r() * 40; const a0 = r() * 6;
      wrap(x, y, 20, (px, py) => {
        c.strokeStyle = grey(Math.round(v), 0.75); c.lineWidth = 3; c.beginPath(); c.arc(px, py, q, a0, a0 + 4.4); c.stroke();
        b.strokeStyle = grey(150 + Math.round((v - 215) * 2.4), 0.8); b.lineWidth = 4; b.beginPath(); b.arc(px, py, q, a0, a0 + 4.4); b.stroke();
      });
    }
  } else if (kind === 'velvet') {
    speck(c, 26000, 0.08); speck(b, 40000, 0.35);
    for (let i = 0; i < 40; i++) { const x = r() * SIZE; const y = r() * SIZE; const q = 40 + r() * 90; const l = r() > 0.5 ? 255 : 0; wrap(x, y, q, (px, py) => { const g = c.createRadialGradient(px, py, 0, px, py, q); g.addColorStop(0, grey(l, 0.07)); g.addColorStop(1, grey(l, 0)); c.fillStyle = g; c.fillRect(px - q, py - q, q * 2, q * 2); }); }
  } else if (kind === 'leather') {
    fill(b, '#b8b8b8');
    for (let i = 0; i < 3600; i++) {
      const x = r() * SIZE; const y = r() * SIZE; const n = 5 + Math.floor(r() * 3); const q = 4 + r() * 6;
      const pts = Array.from({ length: n }, (_, k) => { const a = (k / n) * 6.283 + r() * 0.5; return [Math.cos(a) * q, Math.sin(a) * q]; });
      wrap(x, y, 14, (px, py) => {
        b.strokeStyle = grey(50, 0.3); b.lineWidth = 1.2; b.beginPath(); pts.forEach(([u, v], k) => b[k ? 'lineTo' : 'moveTo'](px + u, py + v)); b.closePath(); b.stroke();
        c.strokeStyle = 'rgba(0,0,0,0.05)'; c.lineWidth = 1; c.beginPath(); pts.forEach(([u, v], k) => c[k ? 'lineTo' : 'moveTo'](px + u, py + v)); c.closePath(); c.stroke();
      });
    }
  } else if (kind === 'marble') {
    for (let i = 0; i < 34; i++) {
      let x = r() * SIZE; let y = r() * SIZE; let a = 0.6 + r() * 0.5; const w = r() > 0.8 ? 4 : 1 + r() * 1.4; const o = r() > 0.8 ? 0.3 : 0.14;
      for (let k = 0; k < 46; k++) { const nx = x + Math.cos(a) * 9; const ny = y + Math.sin(a) * 9; wrap(x, y, 14, (px, py) => { c.strokeStyle = `rgba(92,96,104,${o * (0.4 + r() * 0.6)})`; c.lineWidth = w; c.beginPath(); c.moveTo(px, py); c.lineTo(px + nx - x, py + ny - y); c.stroke(); }); x = (nx + SIZE) % SIZE; y = (ny + SIZE) % SIZE; a += (r() - 0.5) * 0.7; }
    }
    c.filter = 'none';
  } else if (kind === 'flake') {
    for (let i = 0; i < 9000; i++) { c.fillStyle = ['#3a3a3c', '#a0937f', '#b9bbbf', '#ffffff'][Math.floor(r() * 4)]; const s = 1 + r() * 3; c.fillRect(r() * SIZE, r() * SIZE, s, s); }
  } else if (kind === 'stone' || kind === 'concrete') {
    speck(c, 16000, 0.12, 2); speck(c, 1200, 0.18, 3); speck(b, 9000, 0.12, 2);
    if (kind === 'concrete') for (let i = 0; i < 70; i++) { const x = r() * SIZE; const y = r() * SIZE; const q = 30 + r() * 110; const l = r() > 0.5 ? 255 : 60; wrap(x, y, q, (px, py) => { const g = c.createRadialGradient(px, py, 0, px, py, q); g.addColorStop(0, grey(l, 0.09)); g.addColorStop(1, grey(l, 0)); c.fillStyle = g; c.fillRect(px - q, py - q, q * 2, q * 2); }); }
  } else if (kind === 'rattan') {
    fill(c, '#a08f76'); fill(b, '#202020');
    const n = 16; const s = SIZE / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const h = (i + j) % 2; const x = i * s; const y = j * s; const o = (k * s) / 3; const v = 225 + r() * 30;
      const rect = (z, col) => { z.fillStyle = col; z.fillRect(h ? x : x + o + 0.8, h ? y + o + 0.8 : y, h ? s : s / 3 - 1.6, h ? s / 3 - 1.6 : s); };
      rect(c, grey(Math.round(v))); rect(b, grey(200));
    }
  } else if (kind === 'metal') {
    for (let i = 0; i < 900; i++) { const y = r() * SIZE; c.fillStyle = grey(r() > 0.5 ? 255 : 120, 0.07); c.fillRect(0, y, SIZE, 1); }
  } else if (kind === 'plaster') {
    speck(c, 9000, 0.03, 2); speck(b, 16000, 0.16, 2);
  } else if (kind === 'foliage') {
    for (let i = 0; i < 26; i++) { c.fillStyle = grey(r() > 0.5 ? 255 : 0, 0.07); c.fillRect(0, r() * SIZE, SIZE, 2 + r() * 8); }
  } else if (kind === 'planks' || kind === 'strip' || kind === 'herringbone') {
    const grain = paint('wood').c;
    fill(c, '#5a4a3a'); fill(b, '#101010');
    const board = (x, y, w, h) => {
      const strip = kind === 'strip'; // maple and the like: soft grain, and boards that differ more
      const l = (strip ? 0.8 : 0.82) + r() * (strip ? 0.24 : 0.2); const ox = r() * SIZE; const oy = r() * SIZE;
      for (const dx of [0, SIZE, -SIZE]) for (const dy of [0, SIZE, -SIZE]) {
        if (x + dx > SIZE || y + dy > SIZE || x + dx + w < 0 || y + dy + h < 0) continue;
        c.save(); c.beginPath(); c.rect(x + dx + 0.6, y + dy + 0.6, w - 1.2, h - 1.2); c.clip();
        c.translate(x + dx, y + dy); if (h > w) { c.translate(w, 0); c.rotate(Math.PI / 2); }
        c.drawImage(grain, -ox, -oy); c.drawImage(grain, SIZE - ox, -oy); c.drawImage(grain, -ox, SIZE - oy); c.drawImage(grain, SIZE - ox, SIZE - oy);
        c.restore();
        if (strip) { c.fillStyle = 'rgba(255,252,246,0.52)'; c.fillRect(x + dx + 0.6, y + dy + 0.6, w - 1.2, h - 1.2); }
        c.fillStyle = l < 0.92 ? `rgba(60,34,14,${(0.92 - l) * 1.6})` : `rgba(255,250,240,${(l - 0.92) * 1.2})`;
        c.fillRect(x + dx + 0.6, y + dy + 0.6, w - 1.2, h - 1.2);
        b.fillStyle = grey(175 + Math.round(l * 30)); b.fillRect(x + dx + 1, y + dy + 1, w - 2, h - 2);
      }
    };
    if (kind !== 'herringbone') { const n = kind === 'strip' ? 32 : 8; const h = SIZE / n; for (let i = 0; i < n; i++) { const o = r() * SIZE; const cut = SIZE * (0.4 + r() * 0.2); board(o, i * h, cut, h); board(o + cut, i * h, SIZE - cut, h); } }
    else { const w = SIZE / 8; for (let j = -1; j < 9; j++) for (let i = -1; i < 3; i++) { const x = i * w * 8 + j * w; board(x, j * w, w * 4, w); board(x + w * 4, j * w, w, w * 4); } }
  } else if (kind === 'tile') {
    fill(c, '#b9b4aa'); fill(b, '#303030');
    for (const x of [0, 256]) for (const y of [0, 256]) { c.fillStyle = grey(244 + Math.round(r() * 10)); c.fillRect(x + 1.5, y + 1.5, 253, 253); b.fillStyle = grey(215); b.fillRect(x + 2, y + 2, 252, 252); }
    speck(c, 7000, 0.05, 2);
  } else if (kind === 'brick') {
    fill(c, '#d8d0c4'); fill(b, '#404040');
    for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) { const x = i * 128 + (j % 2) * 64; const t = Math.round((r() - 0.5) * 34); for (const dx of [0, -SIZE]) { c.fillStyle = `rgb(${168 + t},${92 + t * 0.6},${70 + t * 0.5})`; c.fillRect(x + dx + 3, j * 64 + 3, 122, 58); b.fillStyle = grey(200 + Math.round(t * 0.6)); b.fillRect(x + dx + 4, j * 64 + 4, 120, 56); } }
    speck(c, 14000, 0.12, 2); speck(b, 12000, 0.3, 2);
  }
  return { c: cc, b: bc };
}

/** metres covered by one tile, bump strength */
const META = {
  wood: [1.1, 0.4], linen: [0.32, 1.6], cotton: [0.2, 0.7], rug: [0.6, 4], boucle: [0.3, 3.5], velvet: [0.35, 0.5], leather: [0.32, 0.8],
  marble: [1.4, 0], stone: [0.7, 0.3], concrete: [2.4, 0.5], flake: [1.1, 0.3], rattan: [0.12, 1.6], metal: [0.5, 0], plaster: [1.2, 0.3], foliage: [0.12, 0], leaf: [1, 0], soil: [0.22, 0], bark: [0.3, 0], fine: [0.5, 0],
  planks: [2.56, 0.8], strip: [2.56, 0.8], slabs: [2.4, 0.5], herringbone: [1.6, 0.8], tile: [1.2, 1.2], brick: [0.88, 4],
};

function tex(kind) {
  if (typeof document === 'undefined') return null;
  if (!textures.has(kind)) textures.set(kind, detailed(kind) || drawn(kind));
  return textures.get(kind);
}

/** Paints the surfaces in use again after the detail setting changed. */
export function repaintSurfaces() {
  for (const [kind, set] of textures) {
    const next = detailed(kind);
    if (!next) continue;
    for (const k of ['map', 'normalMap', 'roughnessMap']) {
      if (!set?.[k] || !next[k]) continue;
      set[k].dispose(); // a texture on the graphics card cannot change size in place
      set[k].image = next[k].image;
      set[k].needsUpdate = true;
    }
  }
}

/** How the shader hides the repeat of each surface (see TILES in lightShader.js). */
const LOOSE = new Set(['linen', 'cotton', 'rug', 'boucle', 'velvet', 'leather', 'marble', 'stone', 'concrete', 'plaster', 'soil']);
function hideRepeat(m, kind) {
  if (CLOTH.has(kind)) m.defines.CLOTH = 1;
  if (kind === 'leaf') m.defines.LEAF = 1;
  if (!m.map && !m.normalMap) return m;
  if (LOOSE.has(kind)) m.defines.TILE_FREE = 1;
  else if (kind === 'planks') m.defines.TILE_ROWS = 16;
  else if (kind === 'strip') m.defines.TILE_ROWS = 32;
  else if (kind === 'tile' || kind === 'slabs') m.defines.TILE_CELLS = 2;
  return m;
}

const CLOTH = new Set(['linen', 'cotton', 'rug', 'boucle']);

function wrapped(canvas, m, srgb, sharp = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / m, 1 / m);
  t.anisotropy = sharp; // sharpness at a slant, which only floors need much of
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SHINY = new Set(['planks', 'strip', 'herringbone', 'tile', 'slabs', 'marble', 'concrete', 'flake', 'wood', 'leather', 'leaf', 'metal', 'fine', 'rattan']);

/** Large surfaces: fine colour, relief and gloss maps painted on the graphics card. */
function detailed(kind) {
  if (!canPaint(kind)) return null;
  const m = META[kind][0];
  const small = quality.smallTextures ? 2 : 1;
  const size = (['planks', 'strip', 'herringbone', 'wood', 'leaf', 'slabs'].includes(kind) ? 2048 : ['soil', 'bark', 'fine'].includes(kind) ? 512 : 1024) / small;
  const map = paintSurface(kind, 'map', size, m);
  if (!map) return null;
  return {
    map: kind === 'plaster' || kind === 'fine' ? null : wrapped(map, m, true, kind === 'planks' || kind === 'strip' || kind === 'herringbone' || kind === 'tile' || kind === 'slabs' ? 8 : 2), // plaster is all relief
    normalMap: kind === 'marble' ? null : wrapped(paintSurface(kind, 'normal', size, m), m),
    roughnessMap: SHINY.has(kind) ? wrapped(paintSurface(kind, 'rough', size / 2, m), m) : null,
  };
}

function drawn(kind) {
  if (kind === 'slabs') return drawn('marble');
  if (kind === 'leaf' || kind === 'soil' || kind === 'bark' || kind === 'fine') return null;
  const { c, b } = paint(kind);
  const [m, bump] = META[kind];
  return { map: wrapped(c, m, true), bumpMap: bump ? wrapped(b, m) : null, bumpScale: bump };
}

const surface = (kind, extra) => {
  const t = tex(kind);
  if (!t) return extra;
  const out = { ...extra };
  if (t.map) out.map = t.map;
  if (t.bumpMap) Object.assign(out, { bumpMap: t.bumpMap, bumpScale: t.bumpScale });
  if (t.normalMap) out.normalMap = t.normalMap;
  // The gloss map stores half values, so grout can be rougher than the tile around it
  if (t.roughnessMap) Object.assign(out, { roughnessMap: t.roughnessMap, roughness: extra.roughness * 2 });
  return out;
};

function abstractArt(color) {
  const c = document.createElement('canvas');
  c.width = 384; c.height = 512;
  const x = c.getContext('2d');
  const base = new THREE.Color(color);
  const hsl = base.getHSL({});
  const tone = (h, s, l) => `#${new THREE.Color().setHSL((hsl.h + h + 1) % 1, s, l).getHexString()}`;
  x.fillStyle = tone(0.03, 0.25, 0.9); x.fillRect(0, 0, 384, 512);
  x.fillStyle = `#${base.getHexString()}`; x.beginPath(); x.arc(235, 170, 92, 0, 7); x.fill();
  x.fillStyle = tone(0.5, 0.18, 0.38); x.beginPath(); x.moveTo(0, 330); x.bezierCurveTo(120, 230, 230, 420, 384, 290); x.lineTo(384, 512); x.lineTo(0, 512); x.fill();
  x.fillStyle = tone(0.06, 0.4, 0.7); x.beginPath(); x.moveTo(0, 420); x.bezierCurveTo(140, 340, 260, 480, 384, 390); x.lineTo(384, 512); x.lineTo(0, 512); x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const imageCache = new Map();
export function imageTexture(url, metres = 0) {
  const key = `${metres}|${url}`;
  if (!imageCache.has(key)) {
    const t = new THREE.TextureLoader().load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    if (metres) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / metres, 1 / metres); }
    imageCache.set(key, t);
  }
  return imageCache.get(key);
}

const cache = new Map();
/** How much is seen in a flat face of each kind, which decides what gets a true reflection (reflections.js). */
const SHINE = { mirror: 1, screen: 0.4, metal: 0.35, marble: 0.25, gloss: 0.25, glass: 0.2, ceramic: 0.12 };

/** A shared material for a slot. Colours are used as given, with no hidden tint. */
export function slotMaterial(slot) {
  const { kind, color, image } = slot;
  const key = `${kind}|${color}|${slot.warmth || ''}|${slot.on ?? ''}|${image ? image.length + image.slice(-40) : ''}`;
  if (cache.has(key)) return cache.get(key);
  const col = new THREE.Color(color || '#bbbbbb');
  const std = (p) => new THREE.MeshStandardMaterial({ color: col, ...p });
  const phys = (p) => new THREE.MeshPhysicalMaterial({ color: col, ...p });
  const sheen = col.clone().lerp(new THREE.Color('#ffffff'), 0.35);
  let m;
  switch (kind) {
    case 'linen': case 'cotton': m = std(surface(kind, { roughness: 0.95 })); break;
    case 'boucle': m = std(surface(kind, { roughness: 1 })); break;
    case 'velvet': m = phys(surface(kind, { roughness: 0.85, sheen: 1, sheenRoughness: 0.35, sheenColor: sheen })); break;
    case 'leather': m = std(surface(kind, { roughness: 0.46 })); break;
    case 'rug': m = std(surface(kind, { roughness: 1 })); break;
    case 'wood': m = std(surface(kind, { roughness: 0.53 })); break;
    case 'painted': m = std(surface('fine', { roughness: 0.55 })); break;
    case 'gloss': m = phys({ ...surface('fine', { roughness: 0.18 }), normalMap: null, clearcoat: 0.7, clearcoatRoughness: 0.08 }); break;
    case 'metal': m = std(surface(kind, { roughness: 0.34, metalness: 0.62 })); break;
    case 'plastic': m = std(surface('fine', { roughness: 0.42 })); break;
    case 'marble': m = phys(surface(kind, { roughness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.1 })); break;
    case 'stone': m = std(surface(kind, { roughness: 0.6 })); break;
    case 'ceramic': m = phys({ ...surface('fine', { roughness: 0.14 }), clearcoat: 0.6, clearcoatRoughness: 0.06 }); break;
    case 'glass': m = std({ roughness: 0.03, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }); break;
    case 'frost': m = std({ roughness: 0.55, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide }); break;
    case 'mirror': m = std({ roughness: 0.02, metalness: 1 }); break;
    case 'rattan': m = std(surface(kind, { roughness: 0.75 })); break;
    case 'foliage': m = std(surface(kind, { roughness: 0.6, side: THREE.DoubleSide })); break;
    case 'leaf': m = std(surface(kind, { roughness: 0.42, side: THREE.DoubleSide })); if (m.map) m.color.multiplyScalar(2.5); break;
    case 'soil': m = std(surface(kind, { roughness: 1 })); break;
    case 'bark': m = std(surface(kind, { roughness: 0.9 })); break;
    case 'light': m = std({ roughness: 0.8, emissive: col, emissiveIntensity: 0.35, side: THREE.DoubleSide }); m.userData.lamp = true; m.userData.on = slot.on; if (slot.warmth) m.emissive.setRGB(...lampColor(slot.warmth)); break;
    case 'fire': case 'ember': m = fireMaterial(kind); break;
    case 'lining': m = std(surface('plaster', { roughness: 0.95, emissive: new THREE.Color('#ff6a1c'), emissiveIntensity: 0.10 })); break;
    case 'screen': m = phys({ roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 }); break;
    case 'art': m = std({ color: 0xffffff, roughness: 0.9 }); if (typeof document !== 'undefined') m.map = image ? imageTexture(image) : abstractArt(color); m.userData.fitUV = true; break;
    default: m = std({ roughness: 0.7 });
  }
  hideRepeat(m, kind);
  if (image && slot.picture && kind !== 'art') {
    for (const k of ['TILE_FREE', 'TILE_ROWS', 'TILE_CELLS']) delete m.defines[k];
    m.map = new THREE.TextureLoader().load(image);
    Object.assign(m.map, { colorSpace: THREE.SRGBColorSpace, channel: 1, anisotropy: 8 });
    m.userData.fitUV = m.userData.weave = true;
    m.color.set(0xffffff);
  } else if (image && kind !== 'art') { for (const k of ['TILE_FREE', 'TILE_ROWS', 'TILE_CELLS']) delete m.defines[k]; m.map = imageTexture(image, 0.5); m.color.set(0xffffff); }
  m.userData.shared = true;
  m.userData.shine = SHINE[kind] || 0;
  cache.set(key, m);
  return m;
}

/** Shades glow when lit; by day an unlit one still lets some daylight through. */
export function setLampLevel(evening) {
  for (const m of cache.values()) if (m.userData.lamp) m.emissiveIntensity = m.userData.on ?? evening ? 1.5 : evening ? 0.02 : 0.35;
}

export const FLOORS = {
  oak: { label: 'Oak planks', kind: 'planks', color: '#cda57a', roughness: 0.6 },
  strip: { label: 'Narrow wood strips', kind: 'strip', color: '#d3a878', roughness: 0.38 },
  walnut: { label: 'Walnut planks', kind: 'planks', color: '#7d583f', roughness: 0.55 },
  ash: { label: 'Pale ash planks', kind: 'planks', color: '#e3d2b8', roughness: 0.62 },
  herringbone: { label: 'Oak herringbone', kind: 'herringbone', color: '#c49b6d', roughness: 0.55 },
  tile: { label: 'Stone tile, 60 cm', kind: 'tile', color: '#dedad2', roughness: 0.35 },
  concrete: { label: 'Polished concrete', kind: 'concrete', color: '#b9b7b1', roughness: 0.4 },
  flake: { label: 'Speckled garage floor', kind: 'flake', color: '#c9c6be', roughness: 0.45 },
  marble: { label: 'Marble tile, 60 × 120 cm', kind: 'slabs', color: '#f0eeea', roughness: 0.2 },
  carpet: { label: 'Carpet', kind: 'rug', color: '#cfc7ba', roughness: 1 },
};

export function floorMaterial(style, color) {
  const f = FLOORS[style] || FLOORS.oak;
  const key = `floor|${style}|${color}`;
  if (!cache.has(key)) {
    const m = new THREE.MeshStandardMaterial(surface(f.kind, { color: new THREE.Color(color || f.color), roughness: f.roughness }));
    hideRepeat(m, f.kind);
    m.userData.shared = true;
    m.userData.shine = Math.max(0, 0.42 - 0.6 * f.roughness);
    cache.set(key, m);
  }
  return cache.get(key);
}

export function wallMaterial(style, color) {
  const key = `wall|${style}|${color}`;
  if (!cache.has(key)) {
    const kind = { brick: 'brick', concrete: 'concrete' }[style] || 'plaster';
    const dflt = { brick: '#ffffff', concrete: '#c4c2bd', 'warm-stone': '#e3d9c9' }[style] || '#f4f1eb';
    const m = new THREE.MeshStandardMaterial(surface(kind, { color: new THREE.Color(color || dflt), roughness: 0.92 }));
    hideRepeat(m, kind);
    m.userData.shared = true;
    cache.set(key, m);
  }
  return cache.get(key);
}
