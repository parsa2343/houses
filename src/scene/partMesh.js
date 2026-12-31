/** Turns furniture parts (see furniture/parts.js) into merged geometry at exact real-world size. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Box-projected UVs in metres, u along each face's longer side so wood grain runs lengthwise. */
export function metricUV(geo, longAxis) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const c = [p.getX(i), p.getY(i), p.getZ(i)];
    const a = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const k = geo.userData.faceAxis ? geo.userData.faceAxis[i] : a.indexOf(Math.max(...a));
    let [u, v] = [0, 1, 2].filter((x) => x !== k);
    if (v === longAxis) [u, v] = [v, u];
    uv[i * 2] = c[u];
    uv[i * 2 + 1] = c[v];
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/** Averages normals across coincident vertices, so separately built faces shade as one surface. */
function weldNormals(geo) {
  geo.computeVertexNormals();
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const map = new Map();
  const keys = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    keys.push(k);
    const e = map.get(k) || [0, 0, 0];
    e[0] += n.getX(i); e[1] += n.getY(i); e[2] += n.getZ(i);
    map.set(k, e);
  }
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = map.get(keys[i]);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(i, x / l, y / l, z / l);
  }
}

function boxGeometry([w, h, d], r = 0.003, puff = 0) {
  const R = clamp(r, 0, Math.min(w, h, d) / 2 - 1e-4);
  if (R < 0.0008) return new THREE.BoxGeometry(w, h, d);
  const k = R > 0.02 ? 4 : R > 0.008 ? 3 : 1;
  const mid = puff ? 8 : 1;
  // Grid lines: k steps through each rounded edge, `mid` across the flat
  const ticks = (s) => {
    const half = s / 2;
    const out = [];
    for (let i = 0; i <= k; i++) out.push(-half + R * (1 - Math.cos((i / k) * Math.PI * 0.5)) * 1 );
    for (let i = 1; i < mid; i++) out.push(-half + R + ((s - 2 * R) * i) / mid);
    return [...out, ...out.slice(0, k + 1).reverse().map((v) => -v)];
  };
  const T = [ticks(w), ticks(h), ticks(d)];
  const H = [w / 2, h / 2, d / 2];
  const pos = [];
  const idx = [];
  const axis = [];
  const dome = puff * Math.min(h * 0.5, 0.09);
  for (let a = 0; a < 3; a++) {
    const [b, c] = [(a + 1) % 3, (a + 2) % 3];
    for (const s of [-1, 1]) {
      const base = pos.length / 3;
      for (const v of T[c]) for (const u of T[b]) {
        const q = [0, 0, 0];
        q[a] = s * H[a]; q[b] = u; q[c] = v;
        const inner = q.map((x, i) => clamp(x, -(H[i] - R), H[i] - R));
        const e = q.map((x, i) => x - inner[i]);
        const l = Math.hypot(...e) || 1;
        const o = inner.map((x, i) => x + (e[i] / l) * R);
        if (puff) {
          // Dome the top (its peak stays at h/2) and pinch the front edge slightly like a sewn cushion
          const fx = 1 - (o[0] / H[0]) ** 2;
          const fz = 1 - (o[2] / H[2]) ** 2;
          const lift = Math.sqrt(Math.max(0, fx * fz));
          const top = (o[1] + H[1]) / h;
          o[1] -= top * dome * (1 - lift);
        }
        pos.push(...o);
        axis.push(a);
      }
      const nb = T[b].length;
      const nc = T[c].length;
      for (let j = 0; j < nc - 1; j++) for (let i = 0; i < nb - 1; i++) {
        const p0 = base + j * nb + i;
        const quad = s > 0 ? [p0, p0 + 1, p0 + nb + 1, p0, p0 + nb + 1, p0 + nb] : [p0, p0 + nb + 1, p0 + 1, p0, p0 + nb, p0 + nb + 1];
        idx.push(...quad);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  weldNormals(g);
  g.userData.faceAxis = axis;
  return g;
}

function latheGeometry(pts, sz = 1, segs = 40, smooth = false) {
  let prof = pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.00005), y));
  if (smooth && prof.length > 3) prof = new THREE.SplineCurve(prof).getPoints(Math.min(48, prof.length * 5)).map((v) => new THREE.Vector2(Math.max(v.x, 0.00005), v.y));
  const g = new THREE.LatheGeometry(prof, segs);
  // UV in metres: around, then along the profile
  const uv = g.attributes.uv;
  const maxR = Math.max(...prof.map((q) => q.x));
  let len = 0;
  for (let i = 1; i < prof.length; i++) len += prof[i].distanceTo(prof[i - 1]);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * len, uv.getX(i) * Math.PI * 2 * maxR);
  if (sz !== 1) { g.scale(1, 1, sz); g.computeVertexNormals(); }
  return g;
}

function cylGeometry([w, h, d], taper = 1, r = 0.002) {
  const top = w / 2 / Math.max(1, taper);
  const bot = top * taper;
  const e = Math.min(r, h * 0.49, Math.min(top, bot) * 0.98);
  const segs = w > 0.4 ? 64 : w > 0.08 ? 32 : 14;
  const k = e > 0.006 ? 5 : 1;
  const pts = [[0, -h / 2]];
  for (let i = 0; i <= k; i++) { const a = (i / k) * Math.PI * 0.5; pts.push([bot - e + Math.sin(a) * e, -h / 2 + e - Math.cos(a) * e]); }
  for (let i = 0; i <= k; i++) { const a = (i / k) * Math.PI * 0.5; pts.push([top - e + Math.cos(a) * e, h / 2 - e + Math.sin(a) * e]); }
  pts.push([0, h / 2]);
  const g = latheGeometry(pts, d / w, segs);
  // Flat caps read better with planar UVs
  const { position: p, normal: n, uv } = g.attributes;
  for (let i = 0; i < p.count; i++) if (Math.abs(n.getY(i)) > 0.8) uv.setXY(i, p.getX(i), p.getZ(i));
  return g;
}

function tubeGeometry(p) {
  const pts = p.pts.map((v) => new THREE.Vector3(...v)).filter((v, i, a) => i === 0 || v.distanceTo(a[i - 1]) > 1e-5);
  if (pts.length < 2) return null;
  const geos = [];
  const seg = p.rad > 0.02 ? 16 : p.rad > 0.007 ? 12 : 7;
  const rod = (a, b) => {
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(p.rad, p.rad, len, seg, 1);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * len, uv.getX(i) * Math.PI * 2 * p.rad);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    geos.push(g);
  };
  const joint = (v) => geos.push(new THREE.SphereGeometry(p.rad, seg, Math.max(6, seg / 2)).translate(v.x, v.y, v.z));
  if (p.straight || pts.length === 2) {
    const loop = p.closed ? [...pts, pts[0]] : pts;
    for (let i = 1; i < loop.length; i++) rod(loop[i - 1], loop[i]);
    if (pts.length > 2) pts.slice(p.closed ? 0 : 1, p.closed ? undefined : -1).forEach(joint);
  } else {
    const curve = new THREE.CatmullRomCurve3(pts, Boolean(p.closed), 'centripetal');
    const len = curve.getLength();
    const g = new THREE.TubeGeometry(curve, Math.min(80, pts.length * 9), p.rad, seg, Boolean(p.closed));
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * Math.PI * 2 * p.rad);
    geos.push(g);
    if (!p.closed) { joint(pts[0]); joint(pts[pts.length - 1]); }
  }
  return geos.length === 1 ? geos[0] : mergeGeometries(geos.map(plain));
}

function extGeometry(p) {
  const v = p.pts.map(([x, y]) => new THREE.Vector2(x, y));
  const shape = new THREE.Shape();
  if (p.smooth) { shape.moveTo(v[0].x, v[0].y); shape.splineThru([...v.slice(1), v[0]]); } else shape.setFromPoints(v);
  if (p.hole) shape.holes.push(new THREE.Path().setFromPoints(p.hole.map(([x, y]) => new THREE.Vector2(x, y))));
  const r = Math.min(p.r ?? 0.002, p.t * 0.49);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, p.t - r * 2), bevelEnabled: r > 0.0004, bevelSize: r, bevelOffset: -r, bevelThickness: r, bevelSegments: r > 0.01 ? 4 : 1, curveSegments: 10,
  });
  g.translate(0, 0, -(p.t - r * 2) / 2);
  if (p.plane === 'xz') g.rotateX(Math.PI / 2); // (x, y) -> (x, z), thickness on y
  else if (p.plane === 'zy') g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  if (p.plane === 'zy') flip(g);
  if (r > 0.01) smoothCreases(g, 0.65);
  g.computeBoundingBox();
  const s = g.boundingBox.getSize(new THREE.Vector3());
  return metricUV(g, [s.x, s.y, s.z].indexOf(Math.max(s.x, s.y, s.z)));
}

function flip(g) {
  const { position: p, normal: n } = g.attributes;
  for (let i = 0; i < p.count; i += 3) {
    for (const at of [p, n]) {
      const a = [at.getX(i), at.getY(i), at.getZ(i)];
      at.setXYZ(i, at.getX(i + 1), at.getY(i + 1), at.getZ(i + 1));
      at.setXYZ(i + 1, ...a);
    }
  }
  g.computeVertexNormals();
}

/** Smooth shading between faces that meet at a shallow angle (flat triangles in, soft edges out). */
function smoothCreases(g, minDot) {
  const p = g.attributes.position;
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const map = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`;
  const src = Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(n, i));
  for (let i = 0; i < p.count; i++) { const k = key(i); (map.get(k) || map.set(k, []).get(k)).push(i); }
  for (let i = 0; i < p.count; i++) {
    const o = new THREE.Vector3();
    for (const j of map.get(key(i))) if (src[j].dot(src[i]) > minDot) o.add(src[j]);
    o.normalize();
    n.setXYZ(i, o.x, o.y, o.z);
  }
}

function tubGeometry(p) {
  const H = p.h;
  const rings = [[1, 0], [0.8, 0], [0.86, 0.12], [0.95, 0.55], [1, 0.94], [1, 0.985], [0.985, 1], [0.955, 1], [0.94, 0.985], [0.89, 0.6], [0.8, 0.22], [0.66, 0.14], [0.02, 0.135]].slice(1);
  const n = p.outer.length;
  const pos = [];
  const idx = [];
  for (const [k, y] of rings) for (const [x, z] of p.outer) pos.push(x * k, y * H, z * k);
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i;
    const b = r * n + ((i + 1) % n);
    idx.push(a, a + n, b, b, a + n, b + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return metricUV(g, 0);
}

const plain = (g) => {
  const o = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv']) out.setAttribute(k, o.attributes[k]);
  return out;
};

export function partGeometry(p) {
  let g;
  if (p.s === 'box') g = metricUV(boxGeometry(p.d, p.r, p.puff), p.d.indexOf(Math.max(...p.d)));
  else if (p.s === 'cyl') g = cylGeometry(p.d, p.taper, p.r);
  else if (p.s === 'sph') {
    const [w, h, d] = p.d;
    const s = Math.max(w, d) > 0.2 ? 40 : Math.max(w, d) > 0.09 ? 16 : 8;
    g = new THREE.SphereGeometry(0.5, s, Math.max(5, s / 2), 0, Math.PI * 2, 0, p.half ? Math.PI / 2 : Math.PI);
    if (p.half) g.translate(0, -0.25, 0).scale(1, 2, 1);
    g.scale(w, h, d);
  } else if (p.s === 'tor') {
    const [w, t, d] = [p.d[0], p.d[1], p.d[2] ?? p.d[0]];
    g = new THREE.TorusGeometry(Math.max(1e-3, (w - t) / 2), t / 2, 12, 48).rotateX(Math.PI / 2);
    if (d !== w) g.scale(1, 1, d / w);
  } else if (p.s === 'tube') g = tubeGeometry(p);
  else if (p.s === 'ext') g = extGeometry(p);
  else if (p.s === 'lathe') g = latheGeometry(p.pts, p.sz, 40, p.smooth !== false && p.pts.length > 4);
  else if (p.s === 'tub') g = tubGeometry(p);
  if (!g) return null;
  const m = new THREE.Matrix4();
  if (p.rot) m.makeRotationFromEuler(new THREE.Euler(...p.rot.map((v) => (v * Math.PI) / 180)));
  if (p.p) m.setPosition(...p.p);
  g.applyMatrix4(m);
  return plain(g);
}

/**
 * Merges parts by material slot and fits the result to exactly width x height x depth, standing on
 * y = 0 and centred on the footprint. Parts flagged `over` (a tap above a counter) sit outside the
 * nominal size, as they do on a spec sheet.
 * @returns {{slots: Map<string, THREE.BufferGeometry>, correction: number[]}}
 */
export function buildPartGeometry(parts, { width, depth, height }) {
  const bySlot = new Map();
  const bounds = new THREE.Box3();
  for (const p of parts) {
    const g = partGeometry(p);
    if (!g) continue;
    if (!p.over) { g.computeBoundingBox(); bounds.union(g.boundingBox); }
    if (!bySlot.has(p.m)) bySlot.set(p.m, []);
    bySlot.get(p.m).push(g);
  }
  if (bounds.min.y > 0.03) bounds.min.y = 0; // a floating vanity still measures from the floor
  const s = bounds.getSize(new THREE.Vector3());
  const c = bounds.getCenter(new THREE.Vector3());
  const k = [width / (s.x || 1), height / (s.y || 1), depth / (s.z || 1)];
  const fit = new THREE.Matrix4().makeScale(...k).multiply(new THREE.Matrix4().makeTranslation(-c.x, -bounds.min.y, -c.z));
  const slots = new Map();
  for (const [slot, list] of bySlot) {
    const g = list.length > 1 ? mergeGeometries(list) : list[0];
    g.applyMatrix4(fit);
    slots.set(slot, g);
  }
  return { slots, correction: k };
}
