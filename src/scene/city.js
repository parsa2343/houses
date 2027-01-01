/**
 * What an apartment looks out on, in the round: streets, buildings, trees, hills and water, laid out as the pictures
 * of the home show each side. Pictures of the real view stand in front of it where there are any.
 */
import * as THREE from 'three';
import { quality } from '../utils/quality.js';

const REACH = 335;
const HAZE = new THREE.Color('#b4bfca');
const SIDE = (x, z) => (Math.abs(x) > Math.abs(z) ? (x > 0 ? 'right' : 'left') : z > 0 ? 'front' : 'back');
const WALLS = ['#b9a88f', '#a8705a', '#c9c2b4', '#8f8c88', '#9a5f4c', '#d3cbbb', '#777f86'];
const GLASSY = ['#8fa6b5', '#6f8794', '#9fb0b3'];
const GREENS = ['#4f6b35', '#5d7a3c', '#6a7f45'];

/** What lies on a side when nothing tells: lower streets around low floors, towers around high ones. */
export const landOf = (scenery, side, drop) => scenery?.sides?.[side]?.land || (drop > 24 ? 'towers' : 'blocks');

/** Adds the surroundings to `lot`, centred on the home, with the street at height `y` and the home's floor `drop` above it. */
export function layCity(lot, r, { y, drop, hw, hd, scenery }) {
  const soft = (c, k) => { const g = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return c.lerp(new THREE.Color(g, g, g), k); }; // colours read off pictures look stronger on large sunlit faces
  const faded = (color, d, k = 1) => `#${soft(new THREE.Color(color), 0.38).multiplyScalar(k).lerp(HAZE, Math.min(0.62, Math.max(0, d - 60) / 420)).getHexString()}`;
  // Few shades, each in a few depths of haze, so that it all goes out in a handful of draws
  const ring = (d) => (d < 110 ? 80 : d < 200 ? 155 : 270);
  const [bx, bz, road] = [66, 54, 13];
  const disc = new THREE.CircleGeometry(REACH + 25, 72);
  disc.rotateX(-Math.PI / 2);
  { const { position: p, uv } = disc.attributes; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i)); }
  disc.translate(0, y - 0.05, 0);
  lot.add('road', disc);
  const tree = (x, z, h, colors, d) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const p = g.attributes.position;
    const k = new Map();
    for (let i = 0; i < p.count; i++) { const id = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`; if (!k.has(id)) k.set(id, 0.78 + r() * 0.4); const f = k.get(id); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); }
    g.computeVertexNormals();
    g.scale(h * 0.36, h * 0.44, h * 0.36);
    g.translate(x, y + h * 0.56, z);
    lot.add(`canopy:${faded(colors[Math.floor(r() * colors.length)], ring(d))}`, g);
  };
  const many = quality.fine ? 1 : 0.5;
  for (let i = -6; i <= 6; i++) for (let j = -7; j <= 7; j++) {
    const [x, z] = [i * bx, j * bz];
    const d = Math.hypot(x, z);
    if (d > REACH - 20) continue;
    const side = SIDE(x, z);
    const s = scenery?.sides?.[side] || {};
    const land = landOf(scenery, side, drop);
    const colors = s.treeColors?.length ? s.treeColors : GREENS;
    const walls = s.colors?.length ? [...s.colors, ...WALLS.slice(0, 2)] : WALLS;
    const [w, l] = [bx - road, bz - road];
    if (land === 'water' && d > 70) { const g = new THREE.BoxGeometry(bx + 0.2, 0.1, bz + 0.2); g.translate(x, y + 0.02, z); lot.add('water', g); continue; }
    const green = land === 'trees' || land === 'fields';
    lot.box(green ? 'grass' : 'stone', x - w / 2, x + w / 2, y - 0.3, y + 0.12, z - l / 2, z + l / 2);
    const home = !i && !j;
    const grow = (n) => { for (let k = 0; k < n * many; k++) { const [tx, tz] = [x + (r() - 0.5) * (w - 5), z + (r() - 0.5) * (l - 5)]; if (home && Math.abs(tx) < hw + 5 && Math.abs(tz) < hd + 5) continue; tree(tx, tz, 6 + r() * 7, colors, d); } };
    if (home) { grow(8); continue; }
    if (green) { grow(land === 'trees' ? 34 : 4); continue; }
    if (r() < 0.1) { grow(24); continue; } // a small park
    const [nx, nz] = land === 'houses' ? [5, 2] : land === 'towers' ? [2, r() < 0.5 ? 1 : 2] : [3, 2];
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      if (r() < 0.12) continue;
      const [cw, cl] = [w / nx, l / nz];
      const [px, pz] = [x - w / 2 + cw * (a + 0.5), z - l / 2 + cl * (b + 0.5)];
      const [ww, ll] = [cw * (0.66 + r() * 0.24) / 2, cl * (0.62 + r() * 0.26) / 2];
      const tall = land === 'towers' ? r() < 0.62 : land === 'blocks' ? r() < 0.07 : false;
      let h = land === 'houses' ? 6 + r() * 3 : tall ? 32 + r() * 62 : 9 + Math.floor(r() * 6) * 3;
      const near = Math.hypot(px, pz);
      if (near < 130) h = Math.min(h, Math.max(9, drop * (0.5 + r() * 0.5))); // the view stays open
      const glassy = tall && r() < 0.35;
      const color = faded((glassy ? GLASSY : walls)[Math.floor(r() * (glassy ? GLASSY : walls).length)], ring(near), 0.92 + Math.floor(r() * 2) * 0.12);
      lot.box(`${glassy ? 'curtain' : 'facade'}:${color}`, px - ww, px + ww, y, y + h, pz - ll, pz + ll);
      const top = faded('#8d8a84', ring(near));
      lot.box(`plain:${top}`, px - ww - 0.15, px + ww + 0.15, y + h, y + h + 0.7, pz - ll - 0.15, pz + ll + 0.15);
      if (h > 20) lot.box(`plain:${top}`, px - ww * 0.4, px + ww * 0.3, y + h + 0.7, y + h + 3.6, pz - ll * 0.4, pz + ll * 0.3);
    }
    if (r() < 0.6) for (let k = -2; k <= 2; k++) tree(x + k * 11 + r() * 2, z + l / 2 + 1.5, 5 + r() * 3, colors, d);
  }
  // Hills close the view where the pictures show them
  for (const side of ['front', 'back', 'left', 'right']) {
    const s = scenery?.sides?.[side];
    if (!s?.hills) continue;
    const mid = { front: Math.PI / 2, back: -Math.PI / 2, left: Math.PI, right: 0 }[side];
    const colors = s.treeColors?.length ? s.treeColors : GREENS;
    const high = (t) => (drop * 0.8 + 30 + 9 * Math.sin(t * 5 + 1) + 6 * Math.sin(t * 11)) * Math.max(0, Math.cos(t * 1.55)) ** 0.5;
    const n = Math.round(260 * many);
    for (let k = 0; k < n; k++) {
      const t = (r() - 0.5) * 1.9;
      const up = Math.sqrt(r());
      const d = 300 + up * 50;
      const g = new THREE.IcosahedronGeometry(1, 1);
      g.scale(15 + r() * 8, 9 + r() * 5, 15 + r() * 8);
      g.translate(Math.cos(mid + t) * d, y + high(t) * up - 4, Math.sin(mid + t) * d);
      lot.add(`canopy:${faded(colors[Math.floor(r() * colors.length)], 250)}`, g);
    }
  }
}
