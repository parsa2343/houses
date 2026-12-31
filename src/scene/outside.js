/**
 * The outside of a house: walls clad in brick, the other storeys, a roof over each part of the plan, and a
 * garden with a path to the street. None of it is part of the ray-traced rooms; it stands in plain sun and sky.
 * Everything is placed for the storey in view, whose floor is at height 0.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SLAB, isStairs, openingOf } from '../furniture/stairs.js';
import { facing } from '../geometry/faces.js';
import { detectRooms, pointInPolygon } from '../geometry/rooms.js';
import { wallMaterial } from './materials.js';
import { quality } from '../utils/quality.js';

const PITCH = 0.55; // rise of the roof for each metre inwards
const EAVE = 0.4;
const isLow = (name) => /base|sous|cellar|lower/i.test(name || '');
const rng = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647);

/** Whether this home shows its outside: asked for, or a house of more than one storey. */
export const hasOutside = (state) => (state.settings.outside ?? state.levels.length > 1) && state.walls.length > 2;
/** The storey that opens onto the garden. */
export function groundOf(state) {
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
    blades: std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 }),
    leaves: std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }),
    glass: std({ color: '#1f2a30', roughness: 0.06, metalness: 0.1, emissive: new THREE.Color('#ffc27a'), emissiveIntensity: 0 }),
  };
  return mats;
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
    const m = materials();
    for (const [key, list] of this.by) {
      const mesh = new THREE.Mesh(mergeGeometries(list), m[key]);
      mesh.name = `Outside ${key}`;
      mesh.castShadow = shadow(key);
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
        const shape = new THREE.Shape([[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((v) => new THREE.Vector2(...v)));
        const hole = (o, bottom, height, door) => {
          const c = o.t * l * way;
          if (o.wallId !== w.id || o.t * l < p || o.t * l > q) return;
          const [h0, h1, k0, k1] = [c - o.width / 2, c + o.width / 2, Math.max(y0 + 0.01, bottom), Math.min(y1 - 0.05, bottom + height)];
          if (h0 < x0 + 0.02 || h1 > x1 - 0.02) return;
          shape.holes.push(new THREE.Path([[h0, k0], [h0, k1], [h1, k1], [h1, k0]].map((v) => new THREE.Vector2(...v))));
          // White surround and stone sill, and on other storeys something in the hole while you are not on that storey
          for (const [a0, a1, b0, b1] of [[h0 - 0.05, h0 + 0.01, k0, k1 + 0.05], [h1 - 0.01, h1 + 0.05, k0, k1 + 0.05], [h0, h1, k1 - 0.01, k1 + 0.05]]) lot.box('trim', a0, a1, b0, b1, -0.03, 0.03, place);
          if (!door) lot.box('stone', h0 - 0.09, h1 + 0.09, k0 - 0.08, k0, -0.03, 0.07, place);
          panes.box(door && !['french', 'patio'].includes(o.style) ? 'door' : 'glass', h0, h1, k0, k1, -0.09, -0.06, place);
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

/** An outline without its bay windows, and those: [{ pts, a, b }], a and b being where each one meets its wall. */
function withoutBays(outer) {
  const n = outer.length;
  const slant = (p, q) => Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > 0.08;
  const turn = Math.sign(outer.reduce((s, p, i) => { const q = outer[(i + 1) % n]; return s + p.x * q.y - q.x * p.y; }, 0));
  const gone = new Set();
  const bays = [];
  for (let i = 0; i < n; i++) {
    if (!slant(outer[i], outer[(i + 1) % n]) || slant(outer[(i + n - 1) % n], outer[i])) continue;
    for (let k = 3; k <= 7 && k < n - 2; k++) {
      const [a, b] = [outer[i], outer[(i + k) % n]];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const pts = Array.from({ length: k + 1 }, (_, m) => outer[(i + m) % n]);
      if (slant(a, b) || d < 0.8 || !slant(pts[k - 1], b)) continue;
      const out = pts.slice(1, -1).map((p) => -turn * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / d);
      if (Math.min(...out) < 0.05 || Math.max(...out) > d) continue;
      for (let m = 1; m < k; m++) gone.add((i + m) % n);
      bays.push({ pts, a, b });
      break;
    }
  }
  return { outer: outer.filter((_, i) => !gone.has(i)), bays };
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
  const slanted = all.some((r) => r.outer.some((p, i) => { const q = r.outer[(i + 1) % r.outer.length]; return Math.min(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > 0.08; }));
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

/**
 * Builds the outside of `levels`, whose floors lie at the heights `floor`. Returns { group, panes, yard, top, ground }:
 * `panes` fill the windows of each storey while it is not drawn, `yard` says where you may walk and where the
 * front door is (null without one), `top` is the height of the roof and `ground` the storey at the garden.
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
  const ground = groundOf({ levels });
  const at = levels.map(({ walls, doors, windows }) => ({ walls, doors, windows, height: Math.max(2, ...walls.map((w) => w.height || 0)), rooms: detectRooms(walls) }));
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
    clad(house, fill, l, l.rooms, i === ground ? -0.06 : -SLAB, l.height + (last ? 0.02 : 0.001), floor[i], i === ground ? low : high);
    panes[i] = new THREE.Group();
    fill.into(panes[i], () => false);
    group.add(panes[i]);
    const eave = floor[i] + l.height + 0.18;
    for (const r of l.rooms) for (const bay of withoutBays(r.outer).bays) {
      const m = bay.pts[Math.floor(bay.pts.length / 2)];
      const [px, py] = [(m.x * 2 + bay.a.x / 2 + bay.b.x / 2) / 3, (m.y * 2 + bay.a.y / 2 + bay.b.y / 2) / 3];
      if (last || !at[i + 1].rooms.some((q) => pointInPolygon(px, py, q.outer))) bayRoof(house, bay, last ? eave : floor[i] + l.height + 0.16, last && look.roof !== 'flat');
    }
    if (last) for (const b of blocks(l.rooms)) top = Math.max(top, roof(house, b, eave, look.roof, high));
    else for (const b of blocks(l.rooms, at[i + 1].rooms)) { const y = floor[i] + l.height; house.box('trim', b.x0 - 0.25, b.x1 + 0.25, y + 0.02, y + 0.2, b.y0 - 0.25, b.y1 + 0.25); house.box('stone', b.x0 - 0.2, b.x1 + 0.2, y + 0.2, y + 0.215, b.y0 - 0.2, b.y1 + 0.2); }
  }
  const own = new THREE.Group();
  house.into(own);
  group.add(own);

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
    const q = { x: w.x1 + (w.x2 - w.x1) * d.t, z: w.y1 + (w.y2 - w.y1) * d.t, nx: (-(w.y2 - w.y1) / l) * side, nz: ((w.x2 - w.x1) / l) * side, width: d.width };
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
  const y = floor[ground] - 0.03;
  const lot = new Lot();
  const r = rng(4711);
  // The lawn runs on under the house, but not across the stairs down to a basement
  const round = new THREE.Shape(new THREE.EllipseCurve(0, 0, 160, 160).getPoints(64).slice(0, 64));
  for (const q of (levels[ground - 1]?.furniture || []).filter(isStairs)) round.holes.push(new THREE.Path(openingOf(q).map((e) => { const [u, v] = toLocal(e.a.x, e.a.y); return new THREE.Vector2(u, -v); })));
  const lawn = new THREE.ShapeGeometry(round);
  lawn.rotateX(-Math.PI / 2);
  { const { position: p, uv } = lawn.attributes; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i)); }
  lawn.translate(0, y - 0.01, 0);
  lot.add('grass', lawn);
  const doorZ = door ? toLocal(door.x, door.z)[1] : hd;
  lot.box('stone', dx - 0.95, dx + 0.95, y - 0.1, y + 0.026, doorZ + 0.05, doorZ + 1.6); // the step
  lot.box('stone', dx - 0.6, dx + 0.6, y - 0.1, y + 0.012, doorZ + 1.6, front);
  lot.box('stone', -70, 70, y - 0.1, y + 0.014, front, front + 1.6);
  lot.box('road', -70, 70, y - 0.1, y - 0.004, front + 1.75, front + 9);
  lot.box('stone', -70, 70, y - 0.1, y + 0.05, front + 1.6, front + 1.75);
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
  if (joined.length < 2) lot.box('road', Math.min(drive * (hw + 0.6), drive * (hw + 3.6)), Math.max(drive * (hw + 0.6), drive * (hw + 3.6)), y - 0.1, y + 0.006, -hd * 0.2, front);
  const fence = (ax, az, bx, bz) => {
    const l = Math.hypot(bx - ax, bz - az);
    const m = new THREE.Matrix4().makeRotationY(-Math.atan2(bz - az, bx - ax)).setPosition(ax, y, az);
    for (let u = 0; u <= l + 0.01; u += l / Math.round(l / 2)) lot.box('fence', u - 0.05, u + 0.05, 0, 1.75, -0.05, 0.05, m);
    for (let u = 0.08; u < l; u += 0.155) lot.box('fence', u, Math.min(l, u + 0.14), 0.06, 1.62 + (Math.round(u * 100) % 3) * 0.004, 0.05, 0.072, m);
  };
  const [left, right] = [joined.includes(-1) ? -hw - 0.1 : -side, joined.includes(1) ? hw + 0.1 : side];
  fence(left, joined.includes(-1) ? -hd : hd, left, back);
  fence(left, back, right, back);
  fence(right, back, right, joined.includes(1) ? -hd : hd);
  // No tree stands where it would take the sun from the windows
  const [sx, sz] = [sun.x * cos - sun.z * sin, sun.x * sin + sun.z * cos];
  const clear = (x, z, h) => { const d = Math.hypot(x, z); return (x * sx + z * sz) / (d * Math.hypot(sx, sz) || 1) < 0.75 || (d - Math.max(hw, hd)) * 0.6 > h; };
  for (const [x, z, h, s] of [[-side + 1.6, back + 1.8, 6.5, 2.1], [side - 1.8, back + 2.2, 5.4, 1.8], [hw * 0.2, back + 1.5, 4.2, 1.5], [-drive * (hw + 2.6), front - 2.2, 6, 2], [-side - 5, hd * 0.4, 7.5, 2.6], [side + 5, -hd * 0.5, 8, 2.7], [-side - 4, front - 1.5, 6.4, 2.2], [side + 7, front - 2, 7, 2.3]]) if (clear(x, z, h) && Math.abs(x - dx) > s * 0.6 && !joined.some((k) => x * k > hw - s && x * k < hw * 3 + 1 && Math.abs(z) < hd + s)) leafy(lot, r, x, y, z, h * (0.9 + r() * 0.2), s, 1500);
  for (let x = -hw + 0.5; x < hw - 0.3; x += 0.95) if (Math.abs(x - dx) > 1.6) leafy(lot, r, x, y, hd + 0.75, 0.62 + r() * 0.25, 0.55, 260, false);
  for (let i = 0; i < 64; i++) { const t = (i / 64) * 6.283 + r() * 0.06; const d = 44 + r() * 26; const [x, z] = [Math.cos(t) * d, Math.sin(t) * d]; if (z > front - 1 && z < front + 11) continue; leafy(lot, r, x, y - 0.3, z, 8 + r() * 5, 4 + r() * 2, 420); }
  const [dr0, dr1] = [Math.min(drive * (hw + 0.6), drive * (hw + 3.6)), Math.max(drive * (hw + 0.6), drive * (hw + 3.6))];
  turf(lot, r, [-side, side, back, front - 0.03], y - 0.01, (px, pz) => (Math.abs(px) < hw + 0.15 && Math.abs(pz) < hd + 0.15) || (Math.abs(px - dx) < 1 && pz > doorZ && pz < doorZ + 1.65) || (Math.abs(px - dx) < 0.63 && pz > doorZ) || (joined.length < 2 && px > dr0 - 0.03 && px < dr1 + 0.03 && pz > -hd * 0.2 - 0.03) || joined.some((k) => px * k > hw && Math.abs(pz) < hd + 0.15));
  const garden = new THREE.Group();
  garden.position.set(cx, 0, cz);
  garden.rotation.y = a;
  lot.into(garden, (k) => !['grass', 'road', 'stone', 'blades'].includes(k));
  group.add(garden);
  group.traverse((o) => { o.updateMatrix(); });

  const yard = door ? {
    door, contains(x, z) { const [p, q] = toLocal(x, z); return p > (joined.includes(-1) ? -hw : 0.35 - side) && p < (joined.includes(1) ? hw : side - 0.35) && q > back + 0.35 && q < front + 1.3; },
    /** A few steps in front of the door, facing the house. */
    stand: (() => { const d = Math.min(5.5, front - doorZ - 0.4); return { x: door.x + door.nx * d, z: door.z + door.nz * d, feet: 0, yaw: Math.atan2(door.nx, door.nz), pitch: 0.08, outside: true }; })(),
  } : null;
  return { group, panes, yard, top, ground };
}
