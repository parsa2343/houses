/**
 * The outside of a house: walls clad in brick, the other storeys, a roof over each part of the plan, and a
 * garden with a path to the street. None of it is part of the ray-traced rooms; it stands in plain sun and sky.
 * Everything is placed for the storey in view, whose floor is at height 0.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SLAB, isStairs, openingOf } from '../furniture/stairs.js';
import { facing } from '../geometry/faces.js';
import { sideOf, waysOut } from '../geometry/outer.js';
import { detectRooms, pointInPolygon, withoutBays } from '../geometry/rooms.js';
import { atticOf } from '../geometry/slopes.js';
import { wallMaterial } from './materials.js';
import { quality } from '../utils/quality.js';

const PITCH = 0.55; // rise of the roof for each metre inwards
const EAVE = 0.4;
const isLow = (name) => /base|sous|cellar|lower/i.test(name || '');
const rng = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

export const isApartment = (state) => state.settings?.kind === 'apartment';
/** Whether this home shows its outside: asked for, a house of more than one storey, or an apartment. */
export const hasOutside = (state) => (state.settings.outside ?? (state.levels.length > 1 || isApartment(state))) && state.walls.length > 2;
/** The storey that opens onto the garden; the lowest of an apartment. */
export function groundOf(state) {
  if (isApartment(state)) return 0;
  const i = state.levels.findIndex((l) => !isLow(l.name));
  return Math.max(0, i);
}

// ---------------------------------------------------------------- materials

const outdoors = (m) => { m.defines = { ...m.defines, OUTDOORS: 1 }; return m; };
let mats = null;

function painted(size, metres, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size, rng(size * 7 + metres * 100));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metres, 1 / metres);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function materials() {
  if (mats) return mats;
  const std = (o, defines = {}) => { const m = outdoors(new THREE.MeshStandardMaterial({ roughness: 0.95, ...o })); Object.assign(m.defines, defines); return m; };
  const brick = wallMaterial('brick').clone();
  brick.defines = { ...wallMaterial('brick').defines };
  outdoors(brick);
  const grass = painted(quality.fine ? 2048 : 1024, quality.fine ? 4.8 : 2.4, (c, n, r) => {
    c.fillStyle = '#5d7440';
    c.fillRect(0, 0, n, n);
    c.lineCap = 'round';
    for (let i = 0; i < (quality.fine ? 90000 : 26000); i++) {
      const [x, y, a, l] = [r() * n, r() * n, r() * 6.28, 7 + r() * 15];
      c.strokeStyle = `hsl(${74 + r() * 26} ${28 + r() * 24}% ${20 + r() * 27}%)`;
      c.lineWidth = 1 + r() * 1.5;
      for (const ox of [0, x < 25 ? n : x > n - 25 ? -n : 0]) for (const oy of [0, y < 25 ? n : y > n - 25 ? -n : 0]) { c.beginPath(); c.moveTo(x + ox, y + oy); c.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); c.stroke(); }
    }
  });
  const shingle = painted(1024, 2, (c, n, r) => {
    const rows = 14;
    const h = n / rows;
    for (let j = 0; j < rows; j++) {
      let x = -r() * 60;
      while (x < n) {
        const w = 46 + r() * 70;
        c.fillStyle = `hsl(${20 + r() * 20} ${3 + r() * 6}% ${21 + r() * 13}%)`;
        c.fillRect(x, j * h, w, h);
        c.fillStyle = 'rgba(0,0,0,.45)';
        c.fillRect(x, j * h, 2, h);
        x += w;
      }
      const g = c.createLinearGradient(0, j * h, 0, (j + 1) * h);
      g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(0.2, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(255,255,255,.07)');
      c.fillStyle = g;
      c.fillRect(0, j * h, n, h);
    }
    for (let i = 0; i < 60000; i++) { c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.09)' : 'rgba(0,0,0,.16)'; c.fillRect(r() * n, r() * n, 1.6, 1.6); }
  });
  const gravel = (lo, hi) => painted(512, 1.6, (c, n, r) => { c.fillStyle = `hsl(35 5% ${(lo + hi) / 2}%)`; c.fillRect(0, 0, n, n); for (let i = 0; i < 24000; i++) { c.fillStyle = `hsl(${30 + r() * 20} ${2 + r() * 6}% ${lo + r() * (hi - lo)}%)`; c.fillRect(r() * n, r() * n, 1 + r() * 2.4, 1 + r() * 2.4); } });
  mats = {
    brick, siding: std({ color: '#d9d4c8', map: painted(512, 1.2, (c, n, r) => { for (let j = 0; j < 8; j++) { const h = n / 8; const g = c.createLinearGradient(0, j * h, 0, (j + 1) * h); g.addColorStop(0, '#8d8d8d'); g.addColorStop(0.09, '#d8d8d8'); g.addColorStop(1, '#fff'); c.fillStyle = g; c.fillRect(0, j * h, n, h); } }), roughness: 0.75 }),
    stucco: std({ color: '#e4ddd0' }), blocks: std({ map: painted(1024, 2.4, (c, n, r) => { c.fillStyle = '#a79f92'; c.fillRect(0, 0, n, n); for (let j = 0; j < 12; j++) { let x = 0; const h = n / 12; while (x < n - 4) { const w = Math.min(n - x, 70 + r() * 130); c.fillStyle = `hsl(${28 + r() * 16} ${6 + r() * 10}% ${48 + r() * 24}%)`; c.fillRect(x + 3, j * h + 3, w - 6, h - 6); x += w; } } for (let i = 0; i < 20000; i++) { c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.08)'; c.fillRect(r() * n, r() * n, 2, 2); } }) }),
    grass: std({ map: grass, color: '#c8c6b4' }, { TILE_FREE: 1 }), roof: std({ map: shingle }), stone: std({ map: gravel(58, 76), roughness: 0.9 }), road: std({ map: gravel(20, 34) }, { TILE_FREE: 1 }),
    trim: std({ color: '#f1efe9', roughness: 0.6 }), fence: std({ color: '#9a7a5a', roughness: 0.85 }), door: std({ color: '#2f3d38', roughness: 0.45 }), bark: std({ color: '#5b4a3a' }),
    clear: std({ color: '#cfe0dd', roughness: 0.05, transparent: true, opacity: 0.2, depthWrite: false }),
    tiles: std({ color: '#ffffff', roughness: 0.6, map: painted(512, 1.2, (c, n, r) => { c.fillStyle = '#b9b6ae'; c.fillRect(0, 0, n, n); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { c.fillStyle = `hsl(40 5% ${88 + r() * 4}%)`; c.fillRect(i * n / 2 + 2, j * n / 2 + 2, n / 2 - 4, n / 2 - 4); } }) }),
    blades: std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 }),
    leaves: std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }),
    glass: std({ color: '#1f2a30', roughness: 0.06, metalness: 0.1, emissive: new THREE.Color('#ffc27a'), emissiveIntensity: 0 }),
  };
  return mats;
}

/** A material by key; `trim:#223344` is that material in that colour. */
function materialOf(key) {
  const m = materials();
  if (!m[key]) { const [base, color] = key.split(':'); m[key] = m[base].clone(); m[key].defines = { ...m[base].defines }; m[key].color.set(color); }
  return m[key];
}

/** Windows of the other storeys glow in the evening. */
export const outsideEvening = (on) => { if (mats) mats.glass.emissiveIntensity = on ? 0.75 : 0; };

// ---------------------------------------------------------------- parts

/** Collects geometry by material, and turns each lot into one mesh. */
class Lot {
  constructor() { this.by = new Map(); }

  add(key, g, matrix) {
    if (g.index) g = g.toNonIndexed();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (!this.by.has(key)) this.by.set(key, []);
    this.by.get(key).push(g);
  }

  box(key, x0, x1, y0, y1, z0, z1, matrix) {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    // Textures run in metres over whichever way the face looks
    const { position: p, normal: n, uv } = g.attributes;
    for (let i = 0; i < p.count; i++) { if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, p.getX(i), p.getZ(i)); else uv.setXY(i, Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i), p.getY(i)); }
    this.add(key, g, matrix);
  }

  into(group, shadow = () => true) {
    for (const [key, list] of this.by) {
      const mesh = new THREE.Mesh(mergeGeometries(list), materialOf(key));
      mesh.name = `Outside ${key}`;
      mesh.castShadow = key !== 'clear' && shadow(key);
      mesh.receiveShadow = true;
      group.add(mesh);
      for (const g of list) g.dispose();
    }
  }
}

/** Brick on every outward face of a storey, open where its doors and windows are. */
function clad(lot, panes, level, rooms, y0, y1, base, finish) {
  for (const w of level.walls) {
    const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (l < 0.1) continue;
    const [ux, uz] = [(w.x2 - w.x1) / l, (w.y2 - w.y1) / l];
    const t = (w.thickness || 0.18) / 2;
    const at = facing(w, rooms);
    const n = Math.max(10, Math.round(l / 0.05));
    for (const side of [1, -1]) {
      const runs = [];
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) * l) / n;
        const out = at(side, u) === null;
        if (!out) { if (runs.at(-1)) runs.at(-1).done = true; } else if (runs.at(-1) && !runs.at(-1).done) runs.at(-1).b = u; else runs.push({ a: u, b: u });
      }
      const off = t + 0.02;
      // Side 1 looks along (-uz, ux); a plane in x and y looks along +z once turned to face that way
      const [nx, nz] = [-uz * side, ux * side];
      const place = new THREE.Matrix4().makeBasis(new THREE.Vector3(nz, 0, -nx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz)).setPosition(w.x1 + nx * off, base, w.y1 + nz * off);
      const way = Math.sign(nz * ux - nx * uz); // how u runs along the plane's x
      const shift = w.x1 * nz - w.y1 * nx; // brick lines carry on from wall to wall
      for (const { a, b } of runs) {
        if (b - a < 0.16) continue;
        const [p, q] = [a < 0.16 ? -off : a - 0.03, b > l - 0.16 ? l + off : b + 0.03];
        const [x0, x1] = [p * way, q * way].sort((m, k) => m - k);
        const roofed = level.attic && ((u) => { const a = level.attic; const [x, z] = [w.x1 + ux * u, w.y1 + uz * u]; return a.at(x, z, 99) + 0.16; });
        const tops = roofed ? [p, ...level.attic.bends(w, true).filter((u) => u > p && u < q).flatMap((u) => [u - 0.001, u + 0.001]), q].map((u, i, l) => [u * way, roofed(Math.max(0, Math.min(l.at(-1), u + (i ? -0.001 : 0.001))))]).reverse() : null;
        const shape = new THREE.Shape((tops ? [[p * way, y0], [q * way, y0], ...tops] : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]).map((v) => new THREE.Vector2(...v)));
        const hole = (o, bottom, height, door) => {
          const c = o.t * l * way;
          if (o.wallId !== w.id || o.t * l < p || o.t * l > q) return;
          const [h0, h1, k0, k1] = [c - o.width / 2, c + o.width / 2, Math.max(y0 + 0.01, bottom), Math.min((roofed ? Math.min(roofed(o.t * l - o.width / 2), roofed(o.t * l + o.width / 2)) - 0.12 : y1) - 0.05, bottom + height)];
          if (k1 - k0 < 0.2) return;
          if (h0 < x0 + 0.02 || h1 > x1 - 0.02) return;
          shape.holes.push(new THREE.Path([[h0, k0], [h0, k1], [h1, k1], [h1, k0]].map((v) => new THREE.Vector2(...v))));
          // White surround and stone sill, and on other storeys something in the hole while you are not on that storey
          for (const [a0, a1, b0, b1] of [[h0 - 0.05, h0 + 0.01, k0, k1 + 0.05], [h1 - 0.01, h1 + 0.05, k0, k1 + 0.05], [h0, h1, k1 - 0.01, k1 + 0.05]]) lot.box('trim', a0, a1, b0, b1, -0.03, 0.03, place);
          if (!door) lot.box('stone', h0 - 0.09, h1 + 0.09, k0 - 0.08, k0, -0.03, 0.07, place);
          panes.box(door && !['french', 'patio'].includes(o.style) && !o.balcony?.high ? 'door' : 'glass', h0, h1, k0, k1, -0.09, -0.06, place);
          if (!door) { const m = (h0 + h1) / 2; panes.box('trim', m - 0.02, m + 0.02, k0, k1, -0.07, -0.03, place); if (k1 - k0 > 1) panes.box('trim', h0, h1, (k0 + k1) / 2 - 0.02, (k0 + k1) / 2 + 0.02, -0.07, -0.035, place); }
        };
        for (const d of level.doors) hole(d, 0, d.height || 2.1, true);
        for (const v of level.windows) hole(v, v.sillHeight ?? 0.9, v.height || 1.35, false);
        const g = new THREE.ShapeGeometry(shape);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + shift, uv.getY(i) + base);
        lot.add(finish, g, place);
      }
    }
  }
}

/** A pointed roof over a bay window, leaning on the wall behind it, or running into the main roof. */
function bayRoof(lot, { pts, a, b }, y, under) {
  const [mx, my, w] = [(a.x + b.x) / 2, (a.y + b.y) / 2, Math.hypot(b.x - a.x, b.y - a.y)];
  const deep = pts.reduce((m, p) => Math.max(m, Math.abs(((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / w)), 0);
  const mid = pts.slice(1, -1).reduce((s, p) => ({ x: s.x + p.x / (pts.length - 2), y: s.y + p.y / (pts.length - 2) }), { x: 0, y: 0 });
  const l = Math.hypot(mid.x - mx, mid.y - my) || 1;
  const [ox, oy] = [(mid.x - mx) / l, (mid.y - my) / l];
  const back = under ? w * 0.45 : 0; // how far behind the wall its point lies
  const top = [mx - ox * back, y + (deep + back) * (under ? PITCH * 1.25 : 0.75), my - oy * back];
  const edge = pts.map((p, i) => { const e = i && i < pts.length - 1 ? 0.22 : 0.12; const [dx, dy] = [p.x - mx, p.y - my]; const d = Math.hypot(dx, dy) || 1; return [p.x + (dx / d) * e, y, p.y + (dy / d) * e]; });
  if (under) edge.forEach((p, i) => { if (!i || i === edge.length - 1) { p[0] -= ox * back; p[2] -= oy * back; } });
  const up = (tri, down) => { const [p, q, r] = tri.map((v) => new THREE.Vector3(...v)); return (q.clone().sub(p).cross(r.clone().sub(p)).y > 0) === !down ? tri : [tri[0], tri[2], tri[1]]; };
  const face = (key, tri, down) => {
    const t = up(tri, down);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3));
    const [o, r] = [new THREE.Vector3(...tri[0]), new THREE.Vector3(...tri[1]).sub(new THREE.Vector3(...tri[0])).normalize()];
    g.setAttribute('uv', new THREE.Float32BufferAttribute(t.flatMap((v) => { const q = new THREE.Vector3(...v).sub(o); const u = q.dot(r); return [u, q.addScaledVector(r, -u).length()]; }), 2));
    g.computeVertexNormals();
    lot.add(key, g);
  };
  for (let i = 0; i + 1 < edge.length; i++) {
    const [p, q] = [edge[i], edge[i + 1]];
    face('roof', [p, q, top]);
    const drop = (v) => [v[0], v[1] - 0.14, v[2]];
    for (const tri of [[p, q, drop(q)], [p, drop(q), drop(p)]]) for (const t of [tri, [tri[0], tri[2], tri[1]]]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2));
      g.computeVertexNormals();
      lot.add('trim', g);
    }
    face('trim', [drop(p), drop(q), [mx, y - 0.14, my]], true);
  }
}

/** The biggest rectangles that together cover a plan (less what `minus` covers), at its outer faces. */
export function blocks(rooms, minus = []) {
  [rooms, minus] = [rooms, minus].map((l) => l.map((r) => ({ outer: withoutBays(r.outer).outer })));
  const all = [...rooms, ...minus];
  if (!rooms.length) return [];
  const pts = all.flatMap((r) => r.outer);
  const line = (k) => [...new Set(pts.map((p) => Math.round(p[k] * 100) / 100))].sort((a, b) => a - b).filter((v, i, l) => !i || v - l[i - 1] > 0.04);
  const [xs, ys] = [line('x'), line('y')];
  const whole = { x0: xs[0], x1: xs.at(-1), y0: ys[0], y1: ys.at(-1) };
  // An angled wall between two rooms does not show from outside
  const inner = (p, q) => { const l = Math.hypot(q.x - p.x, q.y - p.y); const [u, v] = [(-(q.y - p.y) / l) * 0.15, ((q.x - p.x) / l) * 0.15]; return [1, -1].every((s) => all.some((r) => pointInPolygon((p.x + q.x) / 2 + u * s, (p.y + q.y) / 2 + v * s, r.outer))); };
  const slanted = all.some((r) => r.outer.some((p, i) => { const q = r.outer[(i + 1) % r.outer.length]; return Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > 0.08 && !inner(p, q); }));
  if (slanted || xs.length > 40 || ys.length > 40) return minus.length ? [] : [whole];
  const [nx, ny] = [xs.length - 1, ys.length - 1];
  const inside = (list, x, y) => list.some((r) => pointInPolygon(x, y, r.outer));
  const cell = Array.from({ length: nx }, (_, i) => Array.from({ length: ny }, (_, j) => { const [x, y] = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2]; return inside(rooms, x, y) && !inside(minus, x, y); }));
  const out = [];
  for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) {
    let most = ny;
    for (let i1 = i0; i1 < nx && cell[i1][j0]; i1++) {
      let j = j0;
      while (j < most && cell[i1][j]) j++;
      most = j;
      out.push({ i0, i1: i1 + 1, j0, j1: j });
    }
  }
  const kept = out.filter((a) => a.j1 > a.j0 && !out.some((b) => b !== a && b.i0 <= a.i0 && b.i1 >= a.i1 && b.j0 <= a.j0 && b.j1 >= a.j1 && (b.i1 - b.i0) * (b.j1 - b.j0) > (a.i1 - a.i0) * (a.j1 - a.j0)));
  return kept.map((a) => ({ x0: xs[a.i0], x1: xs[a.i1], y0: ys[a.j0], y1: ys[a.j1] }));
}

/** A roof over one rectangle. Several of the same slope run into each other as a real roof does. */
function roof(lot, b, y, kind, finish) {
  if (kind === 'flat') {
    const [a, c] = [[b.x0 - 0.06, b.x1 + 0.06], [b.y0 - 0.06, b.y1 + 0.06]];
    lot.box('stone', ...a, y - 0.18, y + 0.04, ...c);
    for (const [p, q, m, n] of [[a[0], a[1], c[0], c[0] + 0.2], [a[0], a[1], c[1] - 0.2, c[1]], [a[0], a[0] + 0.2, ...c], [a[1] - 0.2, a[1], ...c]]) { lot.box(finish, p, q, y - 0.18, y + 0.42, m, n); lot.box('trim', p - 0.03, q + 0.03, y + 0.42, y + 0.47, m - 0.03, n + 0.03); }
    return y + 0.47;
  }
  const inset = kind === 'gable' ? 0 : 1;
  const [x0, x1, z0, z1] = [b.x0 - EAVE, b.x1 + EAVE, b.y0 - EAVE, b.y1 + EAVE];
  const half = Math.min(x1 - x0, z1 - z0) / 2;
  const top = y + half * PITCH;
  const wide = x1 - x0 >= z1 - z0;
  const [p, q] = wide ? [[x0 + half * inset, top, (z0 + z1) / 2], [x1 - half * inset, top, (z0 + z1) / 2]] : [[(x0 + x1) / 2, top, z0 + half * inset], [(x0 + x1) / 2, top, z1 - half * inset]];
  const [a, c, d, e] = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]; // clockwise from above
  const slopes = wide ? [[c, a, p, q], [e, d, q, p], [a, e, p], [d, c, q]] : [[a, e, q, p], [d, c, p, q], [c, a, p], [e, d, q]];
  for (const s of slopes) {
    const [o, r] = [new THREE.Vector3(...s[0]), new THREE.Vector3(...s[1]).sub(new THREE.Vector3(...s[0])).normalize()];
    const tri = s.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2];
    const g = new THREE.BufferGeometry();
    const pos = tri.flatMap((i) => s[i]);
    const len = Math.sqrt(1 + 1 / PITCH ** 2);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(tri.flatMap((i) => [new THREE.Vector3(...s[i]).sub(o).dot(r), (s[i][1] - y) * len]), 2));
    g.computeVertexNormals();
    // The upright end of a gable is wall, set back under the edge of the roof
    const end = !inset && s.length === 3;
    if (end) { const n = g.attributes.normal; g.translate(-n.getX(0) * (EAVE - 0.02), 0, -n.getZ(0) * (EAVE - 0.02)); }
    lot.add(end ? finish : 'roof', g);
  }
  lot.box('trim', x0, x1, y - 0.16, y - 0.002, z0, z1); // fascia and soffit
  return top;
}

const DARK = 0.22; // from the ceiling to the top of the roof above it

/** The roof over sloped ceilings: it runs on over the storey below, open where dormers and skylights are. */
function atticRoof(lot, a, base, under, finish) {
  const key = a.alongX ? ['y0', 'y1'] : ['x0', 'x1'];
  const [vlo, vhi] = [Math.min(a.lo - 0.1, ...under.map((b) => b[key[0]] - 0.1)), Math.max(a.hi + 0.1, ...under.map((b) => b[key[1]] + 0.1))];
  const h = (b) => a.raw(b) + DARK;
  const long = Math.hypot(1, a.pitch);
  const P = (u, y, b) => { const p = a.P(u, b); return [p.x, base + y, p.y]; };
  const tri = (k, pts, up) => {
    const [p, q, r] = pts.map((o) => new THREE.Vector3(...o));
    const n = q.clone().sub(p).cross(r.clone().sub(p));
    const list = up === undefined ? [...pts, pts[0], pts[2], pts[1]] : (n.y > 0) === up ? pts : [pts[0], pts[2], pts[1]];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(list.flatMap((o) => [a.alongX ? o[2] : o[0], o[1]]), 2));
    g.computeVertexNormals();
    lot.add(k, g);
  };
  const [ua, ub] = [a.u0 - 0.1, a.u1 + 0.1];
  for (const s of [-1, 1]) {
    // Down to the outer wall below and a little past it, but not into that storey
    const wall = s < 0 ? vlo : vhi;
    const low = a.edge(s) + s * ((a.knee + DARK + SLAB + 0.2) / a.pitch);
    const eave = s < 0 ? Math.max(wall - EAVE, low) : Math.min(wall + EAVE, low);
    const holes = [...a.skylights.filter((k) => k.s === s).map((k) => [k.a0, k.a1, k.b0, k.b1]), ...a.dormers.filter((d) => d.s === s).map((d) => { const [m, n] = [a.edge(s) + s * (0.08 + d.out), a.edge(s) - s * (d.deep - 0.02)]; return [d.a, d.b, Math.min(m, n), Math.max(m, n)]; })];
    for (const [k, drop, up] of [['roof', 0, true], ['trim', 0.08, false]]) {
      const shape = new THREE.Shape([[ua - 0.15, eave], [ub + 0.15, eave], [ub + 0.15, a.middle], [ua - 0.15, a.middle]].map((q) => new THREE.Vector2(...q)));
      shape.holes = holes.map(([m, n, o, q]) => new THREE.Path([[m, o], [n, o], [n, q], [m, q]].map((t) => new THREE.Vector2(...t))));
      const g = new THREE.ShapeGeometry(shape).toNonIndexed();
      const { position: p, uv } = g.attributes;
      for (let i = 0; i < p.count; i++) { const [u, b] = [p.getX(i), p.getY(i)]; p.setXYZ(i, ...P(u, h(b) - drop, b)); uv.setXY(i, u, Math.abs(b - eave) * long); }
      const [x, y, z] = [0, 1, 2].map((i) => new THREE.Vector3().fromBufferAttribute(p, i));
      if ((y.sub(x).cross(z.sub(x)).y > 0) !== up) for (const t of [p, uv]) for (let i = 0; i < t.count; i += 3) for (let c = 0; c < t.itemSize; c++) { const q = t.getComponent(i + 1, c); t.setComponent(i + 1, c, t.getComponent(i + 2, c)); t.setComponent(i + 2, c, q); }
      g.computeVertexNormals();
      lot.add(k, g);
    }
    const bar = (k, u0, u1, y0, y1, b0, b1) => { const [p, q] = [P(u0, y0, b0), P(u1, y1, b1)]; lot.box(k, Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), Math.min(p[2], q[2]), Math.max(p[2], q[2])); };
    bar('trim', ua - 0.15, ub + 0.15, h(eave) - 0.2, h(eave) - 0.005, eave - 0.03, eave + 0.03); // gutter board
    for (const u of [ua - 0.15, ub + 0.15]) { const [p, q, r, t] = [P(u, h(eave) - 0.16, eave), P(u, h(eave), eave), P(u, h(a.middle), a.middle), P(u, h(a.middle) - 0.16, a.middle)]; tri('trim', [p, q, r]); tri('trim', [p, r, t]); }
    // The ends of the house beside the low walls, up to the roof, and what is left between the storey below and the eave
    if ((wall - a.edge(s)) * s > 0.2) {
      for (const u of [ua - 0.01, ub + 0.01]) {
        const far = Math.abs(wall - a.edge(s)) > Math.abs(eave - a.edge(s)) ? eave : wall;
        const [p, q, r, t] = [P(u, -SLAB, far), P(u, Math.max(-SLAB, h(far) - 0.06), far), P(u, h(a.edge(s)) - 0.06, a.edge(s)), P(u, -SLAB, a.edge(s))];
        tri(finish, [p, q, r]); tri(finish, [p, r, t]);
      }
      if (h(wall) - 0.1 > -SLAB) bar('trim', ua, ub, -SLAB, h(wall) - 0.1, wall - 0.02, wall + 0.02);
    }
    for (const k of a.skylights.filter((q) => q.s === s)) for (const [m, n, o, q] of [[k.a0 - 0.05, k.a0, k.b0, k.b1], [k.a1, k.a1 + 0.05, k.b0, k.b1], [k.a0 - 0.05, k.a1 + 0.05, k.b0 - 0.05, k.b0], [k.a0 - 0.05, k.a1 + 0.05, k.b1, k.b1 + 0.05]]) {
      const c = [[m, o], [n, o], [n, q], [m, q]].map(([u, b]) => [P(u, h(b) + 0.06, b), P(u, a.raw(b) - 0.005, b)]);
      tri('trim', [c[0][0], c[1][0], c[2][0]], true); tri('trim', [c[0][0], c[2][0], c[3][0]], true);
      c.forEach((e, i) => { const f = c[(i + 1) % 4]; tri('trim', [e[0], f[0], f[1]]); tri('trim', [e[0], f[1], e[1]]); });
    }
    for (const d of a.dormers.filter((q) => q.s === s)) {
      const back = a.edge(s) - s * ((d.top + 0.2 - a.knee) / a.pitch);
      const face = a.edge(s) + s * (d.out + 0.1);
      const g = d.out ? 0.21 : 0.02;
      for (const u of [d.a - g, d.b + g]) { tri('trim', [P(u, h(face) - 0.1, face), P(u, d.top + 0.2, face), P(u, d.top + 0.2, back)]); }
      const [e, f] = [a.P(d.a - g, face), a.P(d.b + g, back)];
      const cut = EAVE - 0.14;
      roof(lot, { x0: Math.min(e.x, f.x) + cut, x1: Math.max(e.x, f.x) - cut, y0: Math.min(e.y, f.y) + cut, y1: Math.max(e.y, f.y) - cut }, base + d.top + 0.3, 'hip', finish);
    }
  }
  return base + h(a.middle);
}

/**
 * A balcony, or a landing with steps down to the garden, outside a door. Returns how high you stand there:
 * at(x, z) is null beside it. `drop` is how far the garden lies below; 0 for a balcony or a terrace. Its look is the
 * door's `balcony`: rail, railColor, railHeight, floor, floorColor, covered, screens, screenColor.
 */
function deck(lot, { d, x, z, nx, nz }, base, drop, turn, { roofAt = 2.5, roofed = true } = {}) {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(nz, 0, -nx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz)).setPosition(x, base, z);
  const off = drop > 0.1 ? 0 : (d.balcony?.shift || 0) * (nz - nx); // a balcony can run on further to one side of its door
  if (off) m.multiply(new THREE.Matrix4().makeTranslation(off, 0, 0));
  const box = (k, ...q) => lot.box(k, ...q, m);
  const w = Math.max(d.width + 0.3, d.balcony?.width || d.width + 0.9) / 2;
  const steps = drop > 0.1 ? Math.ceil(drop / 0.18) : 0;
  const rise = steps ? drop / steps : 0;
  const s = steps ? turn : 0;
  const deep = Math.max(0.8, d.balcony?.depth || 1.4, s ? 2.15 : 0);
  const RUN = 0.28;
  const look = d.balcony || {};
  const toned = (k, c) => (c ? `${k}:${c}` : k);
  const top = toned({ wood: 'fence', tile: 'tiles' }[look.floor] || 'stone', look.floorColor);
  if (look.floor === 'wood') {
    box('stone', -w, w, -0.2, -0.05, 0.1, deep);
    const n = Math.max(1, Math.round((deep - 0.1) / 0.14));
    for (let i = 0; i < n; i++) { const [p, q] = [0, 1].map((k) => 0.1 + ((deep - 0.1) * (i + k)) / n); box(top, -w, w, -0.05, -0.02, p, q - 0.006); }
  } else box(top, -w, w, -0.2, -0.02, 0.1, deep);
  const metal = toned('trim', look.railColor);
  const post = (a, v, y0, y1) => box(metal, a - 0.012, a + 0.012, y0, y1, v - 0.012, v + 0.012);
  const high = look.railHeight || 1;
  const rail = (a0, v0, a1, v1) => {
    const l = Math.hypot(a1 - a0, v1 - v0);
    if (l < 0.1) return;
    const kind = steps ? 'bars' : look.rail || 'bars';
    const along = a0 === a1 ? 'v' : 'a';
    // A flat piece of the railing from p to q metres along it, `thick` across
    const flat = (k, p, q, y0, y1, thick) => { const o = along === 'a' ? Math.min(a0, a1) : Math.min(v0, v1); if (along === 'a') box(k, o + p, o + q, y0, y1, v0 - thick / 2, v0 + thick / 2); else box(k, a0 - thick / 2, a0 + thick / 2, y0, y1, o + p, o + q); };
    if (kind === 'solid') { flat(toned('stucco', look.railColor), -0.05, l + 0.05, -0.2, high - 0.03, 0.1); flat('stone', -0.07, l + 0.07, high - 0.03, high + 0.01, 0.15); return; }
    if (kind === 'glass') {
      const n = Math.max(1, Math.round(l / 1.3));
      for (let i = 0; i < n; i++) flat('clear', (l * i) / n + 0.03, (l * (i + 1)) / n - 0.03, 0.06, high - 0.04, 0.012);
      for (let i = 0; i <= n; i++) flat(metal, Math.max(-0.025, (l * i) / n - 0.025), Math.min(l + 0.025, (l * i) / n + 0.025), -0.02, high, 0.04);
      for (const y of [0.05, high]) flat(metal, -0.025, l + 0.025, y - 0.02, y + 0.02, 0.05);
      return;
    }
    if (kind === 'wood') {
      const [wood, n] = [toned('fence', look.railColor), Math.max(1, Math.round(l / 0.14))];
      for (let i = 0; i < n; i++) flat(wood, (l * i) / n + 0.006, (l * (i + 1)) / n - 0.006, 0.03, high - 0.04, 0.022);
      flat(wood, -0.05, l + 0.05, high - 0.04, high, 0.11);
      return;
    }
    const n = Math.max(1, Math.round(l / 0.12));
    for (let i = 0; i <= n; i++) post(a0 + ((a1 - a0) * i) / n, v0 + ((v1 - v0) * i) / n, -0.02, high);
    for (const y of [0.08, high]) flat(metal, -0.025, l + 0.025, y - 0.025, y + 0.025, 0.05);
    for (const [a, v] of [[a0, v0], [a1, v1]]) box(metal, a - 0.045, a + 0.045, -0.02, high + 0.08, v - 0.045, v + 0.045);
  };
  const shut = (k) => !steps && (look.screens === 'both' || look.screens === (k > 0 ? 'left' : 'right')); // seen from inside, +a is on the left
  for (const k of [-1, 1]) if (shut(k)) box(toned('stucco', look.screenColor), Math.min(k * w, k * (w - 0.1)), Math.max(k * w, k * (w - 0.1)), -0.2, roofAt, 0.08, deep);
  if (look.covered && !steps && roofed) {
    box('stucco', -w, w, roofAt, roofAt + 0.16, 0.08, deep + 0.05);
    for (const k of [-1, 1]) if (!shut(k)) box(metal, k * (w - 0.08) - 0.05, k * (w - 0.08) + 0.05, -0.02, roofAt, deep - 0.13, deep - 0.03);
  }
  const e = 0.05;
  const wide = Math.min(w - e, 0.7); // half the width of steps straight out
  const [v0, v1] = [deep - 1.05, deep]; // steps to one side keep to the outer edge, clear of the wall
  if (steps || drop <= 0.1) {
    const fenced = steps || base > 0.5 || d.balcony?.high;
    if (fenced) {
      for (const k of [-1, 1]) if (shut(k)) continue; else if (s === k) rail(k * (w - e), 0.16, k * (w - e), v0); else rail(k * (w - e), 0.16, k * (w - e), deep - e);
      if (steps && !s) { rail(-w + e, deep - e, -wide, deep - e); rail(wide, deep - e, w - e, deep - e); } else rail(-w + e, deep - e, w - e, deep - e);
    }
  }
  for (let i = 0; i < steps - 1; i++) {
    const y = -(i + 1) * rise;
    const [p, q] = [i * RUN, (i + 1) * RUN];
    if (s) box('stone', Math.min(s * (w + p), s * (w + q)), Math.max(s * (w + p), s * (w + q)), -drop - 0.1, y, v0, v1);
    else box('stone', -wide, wide, -drop - 0.1, y, deep + p, deep + q);
    for (const k of [0, 1]) for (const g of [0.07, 0.21]) { if (s) post(s * (w + p + g), k ? v1 - 0.04 : v0 + 0.04, y, y + 1 - (g - 0.07)); else post(k ? wide - 0.04 : -wide + 0.04, deep + p + g, y, y + 1 - (g - 0.07)); }
  }
  if (steps > 1) for (const k of [0, 1]) {
    const run = (steps - 1) * RUN;
    const slope = Math.atan2(rise, RUN);
    const l = run / Math.cos(slope);
    const at = s ? new THREE.Matrix4().makeRotationZ(-s * slope).setPosition(s * w, 1 - rise * 0.6, k ? v1 - 0.04 : v0 + 0.04) : new THREE.Matrix4().makeRotationX(slope).setPosition(k ? wide - 0.04 : -wide + 0.04, 1 - rise * 0.6, deep);
    at.premultiply(m);
    if (s) lot.box('trim', s > 0 ? 0 : -l, s > 0 ? l : 0, -0.025, 0.025, -0.03, 0.03, at); else lot.box('trim', -0.03, 0.03, -0.025, 0.025, 0, l, at);
  }
  const run = Math.max(0, steps - 1) * RUN;
  return {
    id: d.id, end: s ? { a: s * (w + run + 0.6), v: (v0 + v1) / 2 } : { a: 0, v: deep + run },
    at(px, pz) {
      const [a, v] = [(px - x) * nz - (pz - z) * nx, (px - x) * nx + (pz - z) * nz];
      if (v < -0.3) return null;
      if (Math.abs(a - off) < w - 0.12 && v < deep - 0.12) return v < 0.15 && Math.abs(a) > d.width / 2 ? null : 0;
      const p = s ? a * s - w + 0.12 : v - deep + 0.12;
      if (p < 0 || p >= run + 0.12 || (s ? v < v0 + 0.1 || v > v1 - 0.1 : Math.abs(a) > wide - 0.1)) return null;
      return -Math.min(steps - 1, Math.floor(Math.max(0, p - 0.12) / RUN) + 1) * rise;
    },
  };
}

/** A tree or a bush: many small leaves over a few rounded masses, darker underneath. */
function leafy(lot, r, x, y, z, height, spread, leaves, trunk = true) {
  if (quality.fine) leaves *= 2.5;
  const crown = trunk ? height * 0.62 : height / 2;
  const middle = y + height - crown;
  if (trunk) {
    const g = new THREE.CylinderGeometry(height * 0.014, height * 0.026, height - crown * 1.2, 7);
    g.translate(x, y + (height - crown * 1.2) / 2, z);
    lot.add('bark', g);
  }
  const puffs = Array.from({ length: trunk ? 9 : 4 }, () => { const [a, k] = [r() * 6.28, Math.sqrt(r()) * 0.6]; return [Math.cos(a) * spread * k, (r() - 0.45) * crown * 1.0, Math.sin(a) * spread * k, 0.42 + r() * 0.24]; });
  const pos = [];
  const nor = [];
  const col = [];
  const [v, n, s, t] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const c = new THREE.Color();
  const hue = 0.22 + r() * 0.06;
  const size = Math.sqrt((spread * crown) / leaves) * 1.75;
  for (let i = 0; i < leaves; i++) {
    const [px, py, pz, k] = puffs[i % puffs.length];
    const [a, up] = [r() * 6.283, r() * 2 - 1];
    n.set(Math.cos(a) * Math.sqrt(1 - up * up), up, Math.sin(a) * Math.sqrt(1 - up * up));
    const d = 0.72 + 0.28 * Math.cbrt(r());
    v.set(x + px + n.x * spread * k * d, middle + py + n.y * crown * k * 0.8 * d, z + pz + n.z * spread * k * d);
    if (v.y < y + 0.02) continue;
    s.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    t.crossVectors(s, n).normalize();
    s.crossVectors(t, n).addScaledVector(n, (r() - 0.5) * 1.2).normalize();
    const q = size * (0.7 + r() * 0.6);
    const depth = 0.55 + 0.45 * THREE.MathUtils.clamp((v.y - (middle - crown * 0.7)) / (crown * 1.4), 0, 1);
    c.setHSL(hue + (r() - 0.5) * 0.03, 0.36 + r() * 0.16, (0.15 + r() * 0.12) * depth);
    const corner = [[0, -1], [0.55, 0], [0, 1], [-0.55, 0]].map(([m, o]) => [v.x + t.x * m * q + s.x * o * q, v.y + t.y * m * q + s.y * o * q, v.z + t.z * m * q + s.z * o * q]);
    for (const m of [0, 1, 2, 0, 2, 3]) { pos.push(...corner[m]); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  lot.add('leaves', g);
}

/** Tufts of real grass on the lawn around the house, where you walk close by. */
function turf(lot, r, [x0, x1, z0, z1], y, bare) {
  const n = quality.fine ? 34000 : 7000;
  const [pos, nor, uvs, col] = [[], [], [], []];
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const [x, z] = [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)];
    if (bare(x, z)) continue;
    const dry = r();
    for (let k = 0; k < 3; k++) {
      const [a, h, w] = [r() * 6.283, 0.035 + r() * 0.05, 0.004 + r() * 0.004];
      const [px, pz, lx, lz] = [x + (r() - 0.5) * 0.06, z + (r() - 0.5) * 0.06, Math.cos(a), Math.sin(a)];
      const lean = h * (0.2 + r() * 0.7);
      pos.push(px - lz * w, y, pz + lx * w, px + lz * w, y, pz - lx * w, px + lx * lean, y + h, pz + lz * lean);
      for (let j = 0; j < 3; j++) {
        nor.push(lx * 0.25, 1, lz * 0.25);
        uvs.push(0, 0);
        c.setHSL(0.21 + dry * 0.06, 0.34 + r() * 0.1, j < 2 ? 0.13 : 0.27 + dry * 0.07);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  if (!pos.length) return;
  const g = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', pos, 3], ['normal', nor, 3], ['uv', uvs, 2], ['color', col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  lot.add('blades', g);
}

// ---------------------------------------------------------------- the whole

/** The rest of the building an apartment is in: the same storey below and above, and the street with its trees. Returns the street. */
function building({ group, own, panes, porch, open, at, floor, storey, slope, sun, pictured, outs }) {
  const balconies = new THREE.Group();
  porch.into(balconies);
  group.add(balconies);
  const [y0, y1] = [floor[0], floor.at(-1) + at.at(-1).height];
  const pitch = y1 - y0 + SLAB;
  const below = Math.ceil((storey - 1) / at.length);
  const above = slope ? 0 : 2;
  const again = (from, rows) => {
    if (!rows.length) return;
    for (const m of from.children) {
      const q = new THREE.InstancedMesh(m.geometry, m.material, rows.length);
      rows.forEach((k, i) => q.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, k * pitch, 0)));
      q.computeBoundingSphere();
      q.receiveShadow = true;
      q.name = m.name;
      group.add(q);
    }
  };
  const down = Array.from({ length: below }, (_, i) => -i - 1);
  const up = Array.from({ length: above }, (_, i) => i + 1);
  for (const g of [own, ...panes.filter(Boolean)]) again(g, [...down, ...up]);
  again(balconies, open ? down : [...down, ...up]);
  const cap = new Lot();
  if (!slope) for (const b of blocks(at.at(-1).rooms)) { const y = y1 + above * pitch; cap.box('trim', b.x0 - 0.2, b.x1 + 0.2, y, y + 0.45, b.y0 - 0.2, b.y1 + 0.2); }
  const all = at.flatMap((l) => l.walls.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]));
  const [x0, x1, z0, z1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const street = y0 - SLAB - below * pitch;
  cap.box('stone', x0 - 0.12, x1 + 0.12, street - 0.5, street + 0.01, z0 - 0.12, z1 + 0.12);
  const caps = new THREE.Group();
  cap.into(caps);
  group.add(caps);

  // The street lies on the side the balcony looks to, drawn at +z and turned there
  const look = outs.flat().find((o) => o.d.balcony);
  const a = { front: 0, right: 1, back: 2, left: 3 }[look ? sideOf(look) : 'front'] * (Math.PI / 2);
  const side = Math.abs(Math.sin(a)) > 0.5;
  const [hw, hd] = side ? [(z1 - z0) / 2, (x1 - x0) / 2] : [(x1 - x0) / 2, (z1 - z0) / 2];
  const lot = new Lot();
  const r = rng(911);
  const reach = Math.min(330, 160 + (y0 - street) * 4);
  const lawn = new THREE.CircleGeometry(reach, 64);
  lawn.rotateX(-Math.PI / 2);
  { const { position: p, uv } = lawn.attributes; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i)); }
  lawn.translate(0, street - 0.02, 0);
  lot.add('grass', lawn);
  const front = hd + 8;
  lot.box('stone', -hw - 3, hw + 3, street - 0.2, street, -hd - 3, hd + 3);
  for (const z of [front, front + 11.2]) lot.box('stone', -reach * 0.9, reach * 0.9, street - 0.2, street + 0.05, z, z + 1.8);
  lot.box('road', -reach * 0.9, reach * 0.9, street - 0.2, street + 0.01, front + 1.8, front + 11.2);
  for (let x = -reach * 0.5; x < reach * 0.5; x += 5) lot.box('trim', x, x + 2.2, street, street + 0.016, front + 6.44, front + 6.56);
  const [sx, sz] = [sun.x * Math.cos(a) - sun.z * Math.sin(a), sun.x * Math.sin(a) + sun.z * Math.cos(a)];
  const tree = (x, z, h) => { const d = Math.hypot(x, z); if ((x * sx + z * sz) / (d * Math.hypot(sx, sz) || 1) < 0.75 || d - Math.max(hw, hd) > h) leafy(lot, r, x, street - 0.2, z, h, h * 0.36, 700); };
  for (let x = -49; x < 50; x += 9) { tree(x + r() * 2, front - 1.6, 6 + r() * 2.5); tree(x + 4 + r() * 2, front + 14.6, 6.5 + r() * 3); }
  for (let i = 0; i < 70; i++) { const t = r() * 6.283; const d = 40 + r() * 60; const [x, z] = [Math.cos(t) * d, Math.sin(t) * d]; if (z > front - 3 && z < front + 16) continue; tree(x, z, 8 + r() * 6); }
  const far = new THREE.Group();
  far.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
  far.rotation.y = a;
  lot.into(far, () => false);
  group.add(far);
  group.traverse((o) => { o.updateMatrix(); });
  return pictured ? far : null;
}

/**
 * Builds the outside of `levels`, whose floors lie at the heights `floor`. Returns { group, panes, yard, top, ground }:
 * `panes` fill the windows of each storey while it is not drawn, `yard` says where you may walk and where the
 * front door is (null without one), `top` is the height of the roof and `ground` the storey at the garden.
 * `far` is what pictures of the view replace; it only shows from the street.
 */
export function buildOutside({ levels, settings }, sun, floor) {
  const look = settings?.look || {};
  const paint = materials();
  const FINISH = { brick: 'brick', stone: 'blocks', siding: 'siding', stucco: 'stucco' };
  const [low, high] = [FINISH[look.walls] || 'brick', FINISH[look.upper] || FINISH[look.walls] || 'brick'];
  for (const k of ['brick', 'blocks']) paint[k].color.set('#ffffff');
  paint.siding.color.set('#d9d4c8');
  paint.stucco.color.set('#e4ddd0');
  // Brick and stone carry their own colours, so theirs is only pulled towards the one asked for
  const tint = (k, c, base) => { if (c) { const q = new THREE.Color(c); if (base) { const b = new THREE.Color(base); q.setRGB(...['r', 'g', 'b'].map((v) => THREE.MathUtils.clamp(q[v] / b[v], 0.25, 2.6))); } paint[k].color.copy(q); } };
  const NATURAL = { brick: '#a55e48', blocks: '#a0988b' };
  tint(low, look.wallColor, NATURAL[low]);
  if (high !== low) tint(high, look.upperColor, NATURAL[high]);
  paint.roof.color.set('#ffffff');
  tint('roof', look.roofColor, '#4a4644');
  paint.door.color.set(look.doorColor || '#2f3d38');
  const flat = isApartment({ settings });
  const pictured = Boolean(settings?.views?.length); // pictures of the view stand behind, so nothing is put in front of them
  const ground = groundOf({ levels, settings });
  const slope = atticOf(levels.at(-1), levels.length - 1, levels.length, settings);
  const raise = flat ? 0 : Math.max(0, Math.min(3, settings.raise || 0));
  const at = levels.map(({ walls, doors, windows }, i) => ({ attic: i === levels.length - 1 ? slope : null, walls, doors, windows, height: Math.max(2, ...walls.map((w) => w.height || 0)), rooms: detectRooms(walls) }));
  const group = new THREE.Group();
  group.name = 'Outside';
  const house = new Lot();
  const panes = [];
  let top = 0;
  for (let i = ground; i < at.length; i++) {
    const l = at[i];
    if (!l.rooms.length) continue;
    const last = i === at.length - 1;
    const fill = new Lot();
    const covered = slope && i === at.length - 2; // the roof of the attic reaches over it
    // The entrance of an apartment opens into the building
    const seen = flat ? { ...l, doors: l.doors.filter((d) => d.balcony || ['patio', 'french'].includes(d.style)) } : l;
    clad(house, fill, seen, l.rooms, flat || i !== ground || (raise && ground) ? -SLAB : -0.06 - raise, l.height + (last ? 0.02 : 0.001), floor[i], i === ground || flat ? low : high);
    panes[i] = new THREE.Group();
    fill.into(panes[i], () => false);
    group.add(panes[i]);
    if (flat && last && !slope) { top = floor[i] + l.height; continue; } // more storeys follow
    const eave = floor[i] + l.height + 0.18;
    for (const r of l.rooms) for (const bay of withoutBays(r.outer).bays) {
      const m = bay.pts[Math.floor(bay.pts.length / 2)];
      const [px, py] = [(m.x * 2 + bay.a.x / 2 + bay.b.x / 2) / 3, (m.y * 2 + bay.a.y / 2 + bay.b.y / 2) / 3];
      if (last && slope) continue;
      if (last || !at[i + 1].rooms.some((q) => pointInPolygon(px, py, q.outer))) bayRoof(house, bay, last ? eave : floor[i] + l.height + 0.16, (last && look.roof !== 'flat') || Boolean(covered));
    }
    if (last && slope) top = Math.max(top, atticRoof(house, slope, floor[i], i > ground ? blocks(at[i - 1].rooms) : [], high));
    else if (covered) continue;
    else if (last) for (const b of blocks(l.rooms)) top = Math.max(top, roof(house, b, eave, look.roof, high));
    else for (const b of blocks(l.rooms, at[i + 1].rooms)) { const y = floor[i] + l.height; house.box('trim', b.x0 - 0.25, b.x1 + 0.25, y + 0.02, y + 0.2, b.y0 - 0.25, b.y1 + 0.25); house.box('stone', b.x0 - 0.2, b.x1 + 0.2, y + 0.2, y + 0.215, b.y0 - 0.2, b.y1 + 0.2); }
  }
  // A raised house shows its basement, and stands on a base where bay windows stick out
  if (raise && ground && at[ground - 1].rooms.length) {
    const l = at[ground - 1];
    const fill = new Lot();
    clad(house, fill, l, l.rooms, -0.06, l.height + 0.001, floor[ground - 1], 'stucco');
    panes[ground - 1] = new THREE.Group();
    fill.into(panes[ground - 1], () => false);
    group.add(panes[ground - 1]);
  }
  if (raise) for (const room of at[ground].rooms) for (const { pts } of withoutBays(room.outer).bays) {
    const c = { x: pts.reduce((s, p) => s + p.x / pts.length, 0), y: pts.reduce((s, p) => s + p.y / pts.length, 0) };
    const o = pts.map((p) => { const l = Math.hypot(p.x - c.x, p.y - c.y) || 1; return [p.x + ((p.x - c.x) / l) * 0.13, p.y + ((p.y - c.y) / l) * 0.13]; });
    for (let i = 0; i + 1 < o.length; i++) {
      const [[ax, az], [bx, bz]] = [o[i], o[i + 1]];
      const l = Math.hypot(bx - ax, bz - az);
      house.box('stucco', 0, l, floor[ground] - raise - 0.1, floor[ground] - SLAB * (ground ? 1 : 0.2), -0.05, 0.005, new THREE.Matrix4().makeRotationY(-Math.atan2(bz - az, bx - ax)).setPosition(ax, 0, az));
    }
  }
  const decks = [];
  const ledge = flat ? new Lot() : house;
  let open = false;
  const outs = at.map((l) => waysOut(l));
  const below = ground ? outs[ground - 1] : [];
  for (let i = ground; i < at.length; i++) {
    decks[i] = [];
    for (const o of outs[i]) {
      const drop = i === ground ? raise : 0;
      if (!(drop > 0.1 || o.d.balcony)) continue;
      // Over a garage door the steps go to one side: as chosen, else to the side with more house
      const over = below.some((q) => q.nx * o.nx + q.nz * o.nz > 0.9 && Math.hypot(q.x - o.x, q.z - o.z) < 3);
      const l = at[i].walls.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]).map(([x, z]) => (x - o.x) * o.nz - (z - o.z) * o.nx);
      const turn = o.d.steps === 'right' ? 1 : o.d.steps === 'left' ? -1 : o.d.steps === 'front' || !over ? 0 : Math.max(...l) > -Math.min(...l) ? 1 : -1;
      if (o.d.balcony?.covered === false) open = true;
      decks[i].push(deck(ledge, i > ground || flat ? { ...o, d: { ...o.d, balcony: { ...o.d.balcony, high: true } } } : o, floor[i], drop, turn, flat ? { roofAt: at[i].height + SLAB - 0.2, roofed: Boolean(slope) } : {}));
    }
  }
  const own = new THREE.Group();
  house.into(own);
  group.add(own);
  if (flat) return { group, panes, yard: null, top, ground, decks, far: building({ group, own, panes, porch: ledge, open, at, floor, storey: settings.floor || 3, slope, settings, sun, pictured, outs }) };

  // The garden is laid out with the street at +z, then turned to the side the front door is on
  const g = at[ground];
  const pts = g.walls.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]);
  const [x0, x1, z0, z1] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))];
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  let door = null;
  for (const d of g.doors) {
    const w = g.walls.find((q) => q.id === d.wallId);
    if (!w) continue;
    const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
    const side = [1, -1].find((s) => facing(w, g.rooms)(s, d.t * l) === null);
    if (!side || facing(w, g.rooms)(-side, d.t * l) === null) continue;
    const q = { x: w.x1 + (w.x2 - w.x1) * d.t, z: w.y1 + (w.y2 - w.y1) * d.t, nx: (-(w.y2 - w.y1) / l) * side, nz: ((w.x2 - w.x1) / l) * side, width: d.width, id: d.id };
    if (!door || q.nz > door.nz + 0.5) door = q; // plans have their street at the bottom
  }
  const quarter = door ? Math.round(Math.atan2(door.nx, door.nz) / (Math.PI / 2)) : 0;
  const a = quarter * (Math.PI / 2);
  const [cos, sin] = [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
  const toLocal = (x, z) => [(x - cx) * cos - (z - cz) * sin, (x - cx) * sin + (z - cz) * cos];
  const [W, D] = quarter % 2 ? [z1 - z0, x1 - x0] : [x1 - x0, z1 - z0];
  const [hw, hd] = [W / 2, D / 2];
  const [front, back, side] = [hd + 7, -hd - 9, hw + 4.5];
  const dx = door ? toLocal(door.x, door.z)[0] : 0;
  const y = floor[ground] - 0.03 - raise;
  const lot = new Lot();
  const r = rng(4711);
  // The lawn runs on under the house, but not across the stairs down to a basement
  const round = new THREE.Shape(pictured ? [[-side, back], [side, back], [side, front + 1.6], [-side, front + 1.6]].map(([u, v]) => new THREE.Vector2(u, -v)) : new THREE.EllipseCurve(0, 0, 160, 160).getPoints(64).slice(0, 64));
  const wide = pictured ? side : 70;
  // The way down to a garage under a raised house
  const garage = raise > 0.2 && door ? below.filter((q) => q.d.width > 1.7 && q.nx * door.nx + q.nz * door.nz > 0.9).map((q) => { const [gx, gz] = toLocal(q.x, q.z); const w = q.d.width / 2 + 0.25; return { x0: gx - w, x1: gx + w, z0: gz + 0.02, z1: Math.min(front - 1, Math.max(hd, gz) + 4.5), y: floor[ground - 1] - 0.03 }; })[0] : null;
  const rampAt = (px, pz, g = garage) => g.y + (y - g.y) * THREE.MathUtils.clamp((pz - g.z0 - 1.2) / (g.z1 - g.z0 - 1.2), 0, 1);
  const twinX = (v) => 2 * -(dx > 0 ? -1 : 1) * (hw + 0.12) - v;
  const ramps = garage ? [garage, ...(look.house === 'semi' || look.house === 'row' ? [{ ...garage, x0: twinX(garage.x1), x1: twinX(garage.x0) }] : [])] : [];
  const path = (x0, x1, z0, z1) => round.holes.push(new THREE.Path([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([u, v]) => new THREE.Vector2(u, -v))));
  for (const r of ramps) path(r.x0, r.x1, r.z0, r.z1);
  if (raise > 0.2 && ground) for (const b of blocks(g.rooms)) { const [p, q] = [toLocal(b.x0, b.y0), toLocal(b.x1, b.y1)]; path(Math.min(p[0], q[0]) + 0.05, Math.max(p[0], q[0]) - 0.05, Math.min(p[1], q[1]) + 0.05, Math.max(p[1], q[1]) - 0.05); }
  else for (const q of (levels[ground - 1]?.furniture || []).filter(isStairs)) round.holes.push(new THREE.Path(openingOf(q).map((e) => { const [u, v] = toLocal(e.a.x, e.a.y); return new THREE.Vector2(u, -v); })));
  const lawn = new THREE.ShapeGeometry(round);
  lawn.rotateX(-Math.PI / 2);
  { const { position: p, uv } = lawn.attributes; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i)); }
  lawn.translate(0, y - 0.01, 0);
  lot.add('grass', lawn);
  const doorZ = door ? toLocal(door.x, door.z)[1] : hd;
  const porch = door && decks[ground].find((q) => q.id === door.id);
  const [px0, pz0] = porch ? [dx + porch.end.a, doorZ + porch.end.v - (porch.end.a ? 0.5 : 0)] : [dx, doorZ + 1.6];
  if (!porch) lot.box('stone', dx - 0.95, dx + 0.95, y - 0.1, y + 0.026, doorZ + 0.05, doorZ + 1.6); // the step
  lot.box('stone', px0 - 0.6, px0 + 0.6, y - 0.1, y + 0.012, pz0, front);
  for (const r of ramps) {
    const flat = r.z0 + 1.2;
    lot.box('road', r.x0, r.x1, r.y - 0.1, r.y, r.z0, flat);
    const tilt = Math.atan2(y - r.y, r.z1 - flat);
    lot.box('road', r.x0, r.x1, -0.1, 0, 0, Math.hypot(y - r.y, r.z1 - flat), new THREE.Matrix4().makeRotationX(-tilt).setPosition(0, r.y, flat));
    lot.box('road', r.x0, r.x1, y - 0.1, y + 0.004, r.z1 - 0.02, front);
    for (const [p, q] of [[r.x0 - 0.2, r.x0], [r.x1, r.x1 + 0.2]]) lot.box('stone', p, q, r.y - 0.1, y + 0.22, r.z0 + 0.1, r.z1 - 0.3);
  }
  lot.box('stone', -wide, wide, y - 0.1, y + 0.014, front, front + 1.6);
  if (!pictured) { lot.box('road', -70, 70, y - 0.1, y - 0.004, front + 1.75, front + 9); lot.box('stone', -70, 70, y - 0.1, y + 0.05, front + 1.6, front + 1.75); }
  const drive = dx > 0 ? -1 : 1; // on the side away from the door
  // The other half of a semi-detached house, or the neighbours in a row: this one, mirrored
  const joined = look.house === 'row' ? [-1, 1] : look.house === 'semi' ? [-drive] : [];
  for (const s of joined) {
    const wx = Math.round(cos) !== 0;
    const wall = (wx ? cx : cz) + s * (wx ? cos : -sin) * (hw + 0.12);
    for (const from of [own, ...panes.filter(Boolean)]) {
      const twin = from.clone();
      twin.scale[wx ? 'x' : 'z'] = -1;
      twin.position[wx ? 'x' : 'z'] = 2 * wall;
      group.add(twin);
    }
  }
  if (joined.length < 2 && !garage) lot.box('road', Math.min(drive * (hw + 0.6), drive * (hw + 3.6)), Math.max(drive * (hw + 0.6), drive * (hw + 3.6)), y - 0.1, y + 0.006, -hd * 0.2, front);
  const fence = (ax, az, bx, bz) => {
    const l = Math.hypot(bx - ax, bz - az);
    const m = new THREE.Matrix4().makeRotationY(-Math.atan2(bz - az, bx - ax)).setPosition(ax, y, az);
    for (let u = 0; u <= l + 0.01; u += l / Math.round(l / 2)) lot.box('fence', u - 0.05, u + 0.05, 0, 1.75, -0.05, 0.05, m);
    for (let u = 0.08; u < l; u += 0.155) lot.box('fence', u, Math.min(l, u + 0.14), 0.06, 1.62 + (Math.round(u * 100) % 3) * 0.004, 0.05, 0.072, m);
  };
  const [left, right] = [joined.includes(-1) ? -hw - 0.1 : -side, joined.includes(1) ? hw + 0.1 : side];
  if (!pictured) { fence(left, joined.includes(-1) ? -hd : hd, left, back); fence(left, back, right, back); fence(right, back, right, joined.includes(1) ? -hd : hd); }
  // No tree stands where it would take the sun from the windows
  const [sx, sz] = [sun.x * cos - sun.z * sin, sun.x * sin + sun.z * cos];
  const clear = (x, z, h) => { if (pictured) return false; const d = Math.hypot(x, z); return (x * sx + z * sz) / (d * Math.hypot(sx, sz) || 1) < 0.75 || (d - Math.max(hw, hd)) * 0.6 > h; };
  for (const [x, z, h, s] of [[-side + 1.6, back + 1.8, 6.5, 2.1], [side - 1.8, back + 2.2, 5.4, 1.8], [hw * 0.2, back + 1.5, 4.2, 1.5], [-drive * (hw + 2.6), front - 2.2, 6, 2], [-side - 5, hd * 0.4, 7.5, 2.6], [side + 5, -hd * 0.5, 8, 2.7], [-side - 4, front - 1.5, 6.4, 2.2], [side + 7, front - 2, 7, 2.3]]) if (clear(x, z, h) && Math.abs(x - dx) > s * 0.6 && !joined.some((k) => x * k > hw - s && x * k < hw * 3 + 1 && Math.abs(z) < hd + s)) leafy(lot, r, x, y, z, h * (0.9 + r() * 0.2), s, 1500);
  for (let x = -hw + 0.5; x < hw - 0.3; x += 0.95) if (Math.abs(x - dx) > 1.6 && Math.abs(x - px0) > 0.9 && !(porch?.end.a && (x - dx) * porch.end.a > 0 && Math.abs(x - dx) < Math.abs(porch.end.a) + 0.8) && !ramps.some((r) => x > r.x0 - 0.7 && x < r.x1 + 0.7)) leafy(lot, r, x, y, hd + 0.75, 0.62 + r() * 0.25, 0.55, 260, false);
  if (!pictured) for (let i = 0; i < 64; i++) { const t = (i / 64) * 6.283 + r() * 0.06; const d = 44 + r() * 26; const [x, z] = [Math.cos(t) * d, Math.sin(t) * d]; if (z > front - 1 && z < front + 11) continue; leafy(lot, r, x, y - 0.3, z, 8 + r() * 5, 4 + r() * 2, 420); }
  const [dr0, dr1] = [Math.min(drive * (hw + 0.6), drive * (hw + 3.6)), Math.max(drive * (hw + 0.6), drive * (hw + 3.6))];
  turf(lot, r, [-side, side, back, front - 0.03], y - 0.01, (px, pz) => (Math.abs(px) < hw + 0.15 && Math.abs(pz) < hd + 0.15) || (Math.abs(px - dx) < 1 && pz > doorZ && pz < doorZ + 1.65) || (Math.abs(px - px0) < 0.63 && pz > doorZ) || ramps.some((r) => px > r.x0 - 0.25 && px < r.x1 + 0.25 && pz > r.z0) || (joined.length < 2 && !garage && px > dr0 - 0.03 && px < dr1 + 0.03 && pz > -hd * 0.2 - 0.03) || joined.some((k) => px * k > hw && Math.abs(pz) < hd + 0.15));
  const garden = new THREE.Group();
  garden.position.set(cx, 0, cz);
  garden.rotation.y = a;
  lot.into(garden, (k) => !['grass', 'road', 'stone', 'blades'].includes(k));
  group.add(garden);
  group.traverse((o) => { o.updateMatrix(); });

  const yard = door ? {
    door, contains(x, z) { const [p, q] = toLocal(x, z); return p > (joined.includes(-1) ? -hw : 0.35 - side) && p < (joined.includes(1) ? hw : side - 0.35) && q > back + 0.35 && q < front + 1.3; },
    /** How high you stand in the garden, on the steps or on the way to the garage, from the ground floor. */
    height(x, z) {
      for (const q of decks[ground]) { const v = q.at(x, z); if (v !== null) return v; }
      const [p, q] = toLocal(x, z);
      return garage && p > garage.x0 && p < garage.x1 && q > garage.z0 && q < garage.z1 ? rampAt(p, q) + 0.03 - floor[ground] : -raise;
    },
    /** A few steps in front of the door, facing the house. */
    stand: (() => { const d = Math.min(garage ? 6.6 : 5.5 + raise, front - doorZ - 0.4); const [u, v] = toLocal(door.x + door.nx * d, door.z + door.nz * d); return { x: door.x + door.nx * d, z: door.z + door.nz * d, feet: garage && u > garage.x0 && u < garage.x1 && v < garage.z1 ? rampAt(u, v) + 0.03 - floor[ground] : -raise, yaw: Math.atan2(door.nx, door.nz), pitch: 0.08, outside: true }; })(),
  } : null;
  return { group, panes, yard, top, ground, decks };
}
