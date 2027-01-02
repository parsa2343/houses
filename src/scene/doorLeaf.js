/**
 * The leaf of a door, modelled from its design: real recesses, panes, louvres and boards on both faces.
 * A face is drawn in shares of the leaf, seen from the front, from its top left corner:
 *  panels [[left, top, right, bottom, kind, { grid: [columns, rows], arch }]]
 *         kind: shaker (flat, sunk), raised (moulded), planks (sunk, upright boards), glass, frost, mirror, louver
 *  lines  [[x0, y0, x1, y1]]  fine grooves
 *  boards [[x0, y0, x1, y1, width in cm, thickness in cm]]  boards laid on the face
 */
import * as THREE from 'three';
import { slotMaterial } from './materials.js';

const SHEETS = new Set(['glass', 'frost', 'mirror']);
/** How each kind steps down from the face: [inwards, deeper] in metres. */
const STEPS = {
  shaker: [[0, 0], [0.0015, 0.009], [0.014, 0.009]],
  raised: [[0, 0], [0.004, 0.003], [0.013, 0.0085], [0.02, 0.0085], [0.05, 0.002]],
  planks: [[0, 0], [0.005, 0.003], [0.013, 0.008]],
  mirror: [[0, 0], [0.003, 0.004]], // the last ring is the panel's own face
};

/** Collects triangles by material. */
class Solid {
  constructor() { this.sets = {}; this.shade = [1, 1]; }
  /** What is drawn in `make` is darker by this much, at its first and its second edge: creases see less of the room. */
  darker(a, b, make) { this.shade = [a, b]; make(); this.shade = [1, 1]; }
  tri(k, a, b, c, n, along, tone = [0, 0, 0]) {
    const s = (this.sets[k] ??= { p: [], n: [], uv: [], c: [] });
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const x = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...x);
    if (l < 1e-10) return;
    const face = n.shade ? n.face : n;
    const back = x[0] * face[0] + x[1] * face[1] + x[2] * face[2] < 0;
    const list = back ? [a, c, b] : [a, b, c];
    for (const i of back ? [0, 2, 1] : [0, 1, 2]) { const t = this.shade[tone[i]]; s.c.push(t, t, t); }
    const own = n.shade ? n.shade : x.map((v) => (v / l) * (list[1] === b ? 1 : -1));
    for (const q of list) {
      s.p.push(...q);
      s.n.push(...own);
      const [g, o] = along ? [q[0] * along[0] + q[1] * along[1], q[1] * along[0] - q[0] * along[1]] : [q[1], q[0] + q[2]];
      s.uv.push(g, o);
    }
  }
  quad(k, a, b, c, d, n, along) { this.tri(k, a, b, c, n, along, [0, 0, 1]); this.tri(k, a, c, d, n, along, [0, 1, 1]); }
  /** A board between two points of the face, from height z0 to z1 on side s. */
  board(k, x0, y0, x1, y1, w, z0, z1, s, ends = 0) {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [dx, dy] = [(x1 - x0) / l, (y1 - y0) / l];
    const [ex, ey, px, py] = [dx * ends, dy * ends, (-dy * w) / 2, (dx * w) / 2];
    const c = [[x0 - ex - px, y0 - ey - py], [x1 + ex - px, y1 + ey - py], [x1 + ex + px, y1 + ey + py], [x0 - ex + px, y0 - ey + py]];
    const at = (i, z) => [c[i % 4][0], c[i % 4][1], z * s];
    this.quad(k, at(0, z1), at(1, z1), at(2, z1), at(3, z1), [0, 0, s], [dx, dy]);
    const out = [[dy, -dx, 0], [dx, dy, 0], [-dy, dx, 0], [-dx, -dy, 0]];
    this.darker(0.55, 0.85, () => { for (let i = 0; i < 4; i++) this.quad(k, at(i, z0), at(i + 1, z0), at(i + 1, z1), at(i, z1), out[i], [dx, dy]); });
    // The shade it lays on the face round it
    const wide = Math.min(0.012, (z1 - z0) * 0.9);
    const edge = (i) => { const q = at(i, z0 + 0.0014); const t = (i % 4) * 1; const [sx, sy] = [t === 0 || t === 3 ? -1 : 1, t < 2 ? -1 : 1]; return [q[0] + (dx * sx + (-dy) * sy) * wide, q[1] + (dy * sx + dx * sy) * wide, q[2]]; };
    if (ends !== null) this.darker(0.62, 1, () => { for (let i = 0; i < 4; i++) this.quad(k, at(i, z0 + 0.0014), at(i + 1, z0 + 0.0014), edge(i + 1), edge(i), [0, 0, s], [1, 0]); });
  }
  /** A fine groove: two strips that catch the light as the sides of a notch would. */
  groove(k, x0, y0, x1, y1, z, s, w = 0.0045) {
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const [px, py] = [(-(y1 - y0) / l) * w / 2, ((x1 - x0) / l) * w / 2];
    for (const e of [1, -1]) this.darker(0.42, 0.9, () => {
      const n = [-px * e, -py * e, 0].map((v) => (v / (w / 2)) * 0.86);
      const Z = (z + 0.0006) * s;
      this.quad(k, [x0, y0, Z], [x1, y1, Z], [x1 + px * e, y1 + py * e, Z], [x0 + px * e, y0 + py * e, Z], { face: [0, 0, s], shade: [n[0], n[1], s * 0.5] }, [x1 - x0, y1 - y0].map((v) => v / l));
    });
  }
}

/** The outline of a panel drawn in by `inset`: four corners, the top one an arc of 12 pieces where it is arched. */
function outline([x0, y0, x1, y1], rise, inset) {
  const [a, b, c, d] = [x0 + inset, y0 + inset, x1 - inset, y1 - inset];
  const pts = [[a, b], [c, b]];
  const n = rise ? 12 : 1;
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([c + (a - c) * t, d - (rise ? rise * (1 - 4 * t * (1 - t)) : 0)]); }
  return pts;
}

/** Meshes of one leaf, standing on y = 0 round x = 0. `flip` mirrors it for a door hung on the other side. */
export function makeLeaf(design, w, h, thick, { flip = false } = {}) {
  const S = new Solid();
  const half = thick / 2;
  const f = design.face || {};
  const X = (v) => (flip ? 0.5 - v : v - 0.5) * w;
  const Y = (v) => (1 - v) * h;
  const panels = (f.panels || []).map(([l, t, r, b, kind, o = {}]) => {
    const [p, q] = [X(l), X(r)].sort((a, c) => a - c);
    return { at: [p, Y(b), q, Y(t)], kind, rise: o.arch ? o.arch * (q - p) : 0, grid: o.grid };
  }).filter(({ at }) => at[2] - at[0] > 0.02 && at[3] - at[1] > 0.02);
  const through = (k) => k === 'glass' || k === 'frost' || k === 'louver';
  for (const s of [1, -1]) {
    // The face with its openings
    const shape = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]].map(([x, y]) => new THREE.Vector2(x, y));
    const holes = panels.map((p) => outline(p.at, p.rise, 0).map(([x, y]) => new THREE.Vector2(x, y)).reverse());
    const all = [shape, ...holes].flat();
    for (const t of THREE.ShapeUtils.triangulateShape(shape, holes)) S.tri('body', ...t.map((i) => [all[i].x, all[i].y, s * half]), [0, 0, s]);
    for (const p of panels) {
      const steps = through(p.kind) ? [[0, 0], [0.006, 0.004], [0.01, half]] : STEPS[p.kind] || STEPS.shaker;
      const rings = steps.map(([i, d]) => outline(p.at, p.rise, i).map(([x, y]) => [x, y, s * (half - d)]));
      const [cx, cy] = [(p.at[0] + p.at[2]) / 2, (p.at[1] + p.at[3]) / 2];
      for (let r = 1; r < rings.length; r++) for (let i = 0; i < rings[r].length; i++) {
        const j = (i + 1) % rings[r].length;
        const [a, b, c, d] = [rings[r - 1][i], rings[r - 1][j], rings[r][j], rings[r][i]];
        const out = steps[r][1] < steps[r - 1][1] ? -1 : 1; // rising again towards the middle of a raised panel
        S.darker(steps[r - 1][1] < steps[r][1] ? 0.86 : 0.7, steps[r - 1][1] < steps[r][1] ? 0.6 : 1, () => S.quad('body', a, b, c, d, [(cx - (a[0] + b[0]) / 2) * out, (cy - (a[1] + b[1]) / 2) * out, s * 0.2], Math.abs(a[0] - b[0]) < 1e-4 ? null : [1, 0]));
      }
      if (through(p.kind)) continue;
      const cap = rings.at(-1);
      const k = p.kind === 'mirror' ? 'mirror' : 'body';
      for (let i = 1; i + 1 < cap.length; i++) S.tri(k, cap[0], cap[i], cap[i + 1], [0, 0, s]);
      if (p.kind === 'planks') {
        const [a, b] = [p.at[0] + 0.013, p.at[2] - 0.013];
        const n = Math.max(2, Math.round((b - a) / 0.085));
        for (let i = 1; i < n; i++) { const t = i / n; const x = a + (b - a) * t; S.groove('body', x, p.at[1] + 0.014, x, p.at[3] - 0.014 - p.rise * (1 - 4 * t * (1 - t)), half - 0.008, s); }
      }
    }
    for (const [x0, y0, x1, y1] of f.lines || []) S.groove('body', X(x0), Y(y0), X(x1), Y(y1), half, s);
    for (const [x0, y0, x1, y1, cm = 10, deep = 1.6] of f.boards || []) S.board('body', X(x0), Y(y0), X(x1), Y(y1), cm / 100, half - 0.001, half + deep / 100, s);
  }
  for (const [x0, y0, x1, y1, n] of [[-w / 2, 0, -w / 2, h, [-1, 0, 0]], [w / 2, 0, w / 2, h, [1, 0, 0]], [-w / 2, 0, w / 2, 0, [0, -1, 0]], [-w / 2, h, w / 2, h, [0, 1, 0]]]) S.quad('body', [x0, y0, half], [x1, y1, half], [x1, y1, -half], [x0, y0, -half], n);
  for (const p of panels.filter((q) => through(q.kind))) {
    const [x0, y0, x1, y1] = p.at;
    if (p.kind === 'louver') {
      const n = Math.max(3, Math.round((y1 - y0) / 0.045));
      for (let i = 0; i < n; i++) {
        const y = y0 + ((y1 - y0) * (i + 0.5)) / n;
        const [a, b, t] = [half * 0.95, 0.027, 0.0035];
        // A slat that leans: low at the front, high at the back
        const c = [[-a, y + b - t], [a, y - b - t], [a, y - b + t], [-a, y + b + t]];
        for (let e = 0; e < 4; e++) { const [p0, p1] = [c[e], c[(e + 1) % 4]]; S.quad('body', [x0, p0[1], p0[0]], [x1, p0[1], p0[0]], [x1, p1[1], p1[0]], [x0, p1[1], p1[0]], [0, (p0[1] + p1[1]) / 2 - y, (p0[0] + p1[0]) / 2], [1, 0]); }
      }
      continue;
    }
    S.quad(p.kind, [x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [0, 0, 1]);
    const [cols, rows] = p.grid || [1, 1];
    const bar = Math.min(0.022, ((x1 - x0) / cols) * 0.16);
    for (const s of [1, -1]) {
      for (let i = 1; i < cols; i++) { const x = x0 + ((x1 - x0) * i) / cols; S.board('body', x, y0, x, y1, bar, 0, half * 0.72, s, null); }
      for (let i = 1; i < rows; i++) { const y = y0 + ((y1 - y0) * i) / rows; S.board('body', x0, y, x1, y, bar, 0, half * 0.7, s, null); }
    }
  }
  return Object.entries(S.sets).map(([k, { p, n, uv, c }]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (k === 'body') g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    const m = new THREE.Mesh(g, k === 'body' ? shaded({ kind: design.kind || 'painted', color: design.color || '#efebe3' }) : slotMaterial({ kind: k, color: k === 'frost' ? '#eef2f2' : k === 'mirror' ? '#dfe5e6' : '#dce9ec' }));
    m.name = k === 'body' ? 'DoorLeaf' : SHEETS.has(k) && k !== 'mirror' ? 'WindowGlass' : 'DoorMirror';
    m.castShadow = k === 'body' || k === 'mirror';
    m.receiveShadow = true;
    return m;
  });
}

/** What the hand takes hold of, on both faces, at x; `dir` points from the edge to the middle of the leaf. */
export function makeHandle(design, x, dir, thick, height) {
  const mat = slotMaterial({ kind: 'metal', color: design.handleColor || '#4a4640' });
  const out = [];
  const add = (geo, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = true; out.push(m); return m; };
  const round = (r, l) => { const g = new THREE.CylinderGeometry(r, r, l, 18); g.rotateX(Math.PI / 2); return g; };
  const kind = design.handle || 'lever';
  const h = Math.min(1.02, height * 0.5);
  for (const s of kind === 'none' ? [] : [1, -1]) {
    const z = s * (thick / 2);
    if (kind === 'pull' || kind === 'long') {
      const l = kind === 'long' ? Math.min(1.2, height * 0.6) : 0.26;
      const c = kind === 'long' ? height * 0.5 : h;
      add(new THREE.BoxGeometry(0.018, l, 0.018), x, c, z + s * 0.045);
      for (const e of [-1, 1]) add(round(0.008, 0.045), x, c + e * (l / 2 - 0.03), z + s * 0.022);
    } else if (kind === 'flush') add(new THREE.BoxGeometry(0.022, 0.16, 0.012), x, h, z + s * 0.004);
    else {
      add(round(0.027, 0.012), x, h, z + s * 0.006);
      add(round(0.01, 0.045), x, h, z + s * 0.03);
      if (kind === 'knob') { const k = add(new THREE.SphereGeometry(0.028, 20, 14), x, h, z + s * 0.055); k.scale.z = 0.75; } else add(new THREE.BoxGeometry(0.125, 0.02, 0.014), x + dir * 0.05, h, z + s * 0.05);
      if (design.lock) add(round(0.027, 0.02), x, h + 0.14, z + s * 0.01);
    }
  }
  return out;
}

const shades = new Map();
/** The finish of a leaf, with the shade in its creases. */
function shaded(slot) {
  const base = slotMaterial(slot);
  if (!shades.has(base)) { const m = base.clone(); m.vertexColors = true; shades.set(base, m); }
  return shades.get(base);
}

/** One closed leaf with its handle, for a picture of the door. */
export function doorPicture(design) {
  const g = new THREE.Group();
  const pair = ['closet', 'bifold', 'double'].includes(design.style);
  const [w, h] = [design.width || 0.76, design.height || 2.03];
  for (const k of pair ? [-1, 1] : [0]) {
    const leaf = new THREE.Group();
    leaf.position.x = (k * w) / 4;
    leaf.add(...makeLeaf(design, pair ? w / 2 - 0.004 : w, h, 0.04, { flip: k > 0 }), ...makeHandle(design, pair ? -k * (w / 4 - 0.05) : w / 2 - 0.065, k > 0 ? 1 : -1, 0.04, h));
    g.add(leaf);
  }
  return g;
}
