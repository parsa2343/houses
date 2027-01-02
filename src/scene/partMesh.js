/** Turns furniture parts (see furniture/parts.js) into merged geometry at exact real-world size. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { leafMesh } from '../furniture/leaf.js';
import { loftPoint } from '../furniture/parts.js';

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

function boxGeometry([w, h, d], r = 0.003, puff = 0, bulge = 0) {
  const R = clamp(r, 0, Math.min(w, h, d) / 2 - 1e-4);
  if (R < 0.0008) return new THREE.BoxGeometry(w, h, d);
  const k = R > 0.02 ? 4 : R > 0.008 ? 3 : 1;
  const mid = puff || bulge ? 8 : 1;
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
        if (bulge) {
          // Each face is fullest in the middle and drawn in towards its seams
          const f = o.map((x, i) => 1 - Math.min(1, Math.abs(x) / H[i]) ** 2.4);
          const full = [f[1] * f[2], f[0] * f[2], f[0] * f[1]];
          const give = bulge * Math.min(0.045, Math.min(...H) * 0.3);
          for (let i = 0; i < 3; i++) o[i] -= Math.sign(o[i]) * give * (1 - Math.sqrt(full[i])) * (Math.abs(o[i]) / H[i]) ** 2;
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

/** A skin stretched over rounded-rectangle sections: curved arms, shaped backs, tapered and splayed legs. */
function loftGeometry({ axis = 'y', secs, end = 0, smooth = true }) {
  const lerp = (u) => {
    const x = clamp(u, 0, 1) * (secs.length - 1);
    const i = Math.min(secs.length - 2, Math.floor(x));
    const f = x - i;
    const at = (k) => secs[clamp(k, 0, secs.length - 1)];
    return secs[i].map((_, c) => {
      const [p0, p1, p2, p3] = [at(i - 1)[c], at(i)[c], at(i + 1)[c], at(i + 2)[c]];
      if (!smooth || c === 0 || secs.length < 3) return p1 + (p2 - p1) * f;
      const v = p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
      return clamp(v, Math.min(p1, p2) - Math.abs(p2 - p1) * 0.15, Math.max(p1, p2) + Math.abs(p2 - p1) * 0.15);
    });
  };
  const len = secs.at(-1)[0] - secs[0][0];
  const e = Math.min(end, len * 0.49, ...[secs[0], secs.at(-1)].map((q) => Math.min(q[3], q[4]) * 0.49));
  // Rings: the rounded start, the body, the rounded finish
  const byT = (t) => { let i = 0; while (i < secs.length - 2 && secs[i + 1][0] < t) i++; return lerp((i + clamp((t - secs[i][0]) / (secs[i + 1][0] - secs[i][0] || 1), 0, 1)) / (secs.length - 1)); };
  const rings = [];
  const t0 = secs[0][0];
  const t1 = secs.at(-1)[0];
  const E = e > 0.0005 ? 5 : 0;
  for (let i = 0; i < E; i++) { const a = (i / E) * Math.PI * 0.5; const q = byT(t0 + e * (1 - Math.cos(a))); q[0] = t0 + e * (1 - Math.cos(a)); q.in = e * (1 - Math.sin(a)); rings.push(q); }
  const body = smooth ? Math.min(64, (secs.length - 1) * 8) : secs.length - 1;
  for (let i = 0; i <= body; i++) { const q = lerp(i / body); if (E && (q[0] < t0 + e || q[0] > t1 - e)) continue; q.in = 0; rings.push(q); }
  for (let i = E - 1; i >= 0; i--) { const a = (i / E) * Math.PI * 0.5; const q = byT(t1 - e * (1 - Math.cos(a))); q[0] = t1 - e * (1 - Math.cos(a)); q.in = e * (1 - Math.sin(a)); rings.push(q); }
  const K = 5; // steps round each corner
  const S = 4; // and along each side
  const ring = ([t, a, b, w0, h0, r0], inset = 0) => {
    const w = Math.max(1e-4, w0 - inset * 2);
    const h = Math.max(1e-4, h0 - inset * 2);
    const r = clamp(r0 - inset * 0.4, Math.min(w, h) * 0.02, Math.min(w, h) / 2);
    const out = [];
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy], c) => {
      for (let i = 0; i <= K; i++) {
        const g = (c + i / K) * Math.PI * 0.5;
        out.push([a + sx * (w / 2 - r) + Math.cos(g) * r, b + sy * (h / 2 - r) + Math.sin(g) * r]);
      }
      const [x0, y0] = out.at(-1);
      const n = [[-1, 1], [-1, -1], [1, -1], [1, 1]][c];
      const g = (c + 1) * Math.PI * 0.5;
      const to = [a + n[0] * (w / 2 - r) + Math.cos(g) * r, b + n[1] * (h / 2 - r) + Math.sin(g) * r];
      for (let i = 1; i < S; i++) out.push([x0 + ((to[0] - x0) * i) / S, y0 + ((to[1] - y0) * i) / S]);
    });
    return out.map(([x, y]) => loftPoint(axis, t, x, y));
  };
  const loops = rings.map((q) => ring(q, q.in));
  const n = loops[0].length;
  const pos = loops.flat(2);
  const idx = [];
  for (let r = 0; r < loops.length - 1; r++) for (let i = 0; i < n; i++) {
    const [a, b] = [r * n + i, r * n + ((i + 1) % n)];
    idx.push(a, b, b + n, a, b + n, a + n);
  }
  for (const [r, up] of [[0, false], [loops.length - 1, true]]) {
    const c = pos.length / 3;
    pos.push(...loops[r].reduce((s, q) => s.map((v, i) => v + q[i] / n), [0, 0, 0]));
    for (let i = 0; i < n; i++) { const [a, b] = [r * n + i, r * n + ((i + 1) % n)]; idx.push(...(up ? [c, a, b] : [c, b, a])); }
  }
  if (axis !== 'z') for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; // x and y run left-handed
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = g.toNonIndexed();
  smoothCreases(g, 0.6);
  g.computeBoundingBox();
  const s = g.boundingBox.getSize(new THREE.Vector3());
  return metricUV(g, [s.x, s.y, s.z].indexOf(Math.max(s.x, s.y, s.z)));
}

/** A stuffed cushion: fat in the middle, thin at the seam, with corners that stay out while the sides draw in. */
function pillowGeometry(d, pinch = 0.5) {
  const thin = d.indexOf(Math.min(...d));
  const [ua, va] = [0, 1, 2].filter((i) => i !== thin);
  const N = 22;
  const pos = [];
  const idx = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const u = Math.sin(((i / N) * 2 - 1) * Math.PI * 0.5);
      const v = Math.sin(((j / N) * 2 - 1) * Math.PI * 0.5);
      const draw = 0.09 * pinch;
      const q = [0, 0, 0];
      q[ua] = (u * (1 - draw * (1 - v ** 4)) * d[ua]) / 2;
      q[va] = (v * (1 - draw * (1 - u ** 4)) * d[va]) / 2;
      const fat = ((1 - Math.abs(u) ** 2.6) * (1 - Math.abs(v) ** 2.6)) ** 0.55;
      q[thin] = (side * d[thin] * (0.03 + 0.97 * fat)) / 2;
      pos.push(...q);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = base + j * (N + 1) + i;
      const quad = [a, a + 1, a + N + 2, a, a + N + 2, a + N + 1];
      idx.push(...((side > 0) === (thin !== 1) ? quad : quad.reverse()));
    }
  }
  const M = (N + 1) ** 2;
  const rim = [];
  for (let i = 0; i < N; i++) rim.push([i, i + 1], [N * (N + 1) + i + 1, N * (N + 1) + i], [(i + 1) * (N + 1), i * (N + 1)], [i * (N + 1) + N, (i + 1) * (N + 1) + N]);
  for (const [a, b] of rim) { const quad = [a, a + M, b + M, a, b + M, b]; idx.push(...(thin !== 1 ? quad : quad.reverse())); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  weldNormals(g);
  g.userData.faceAxis = new Array(pos.length / 3).fill(thin);
  return metricUV(g, d.indexOf(Math.max(...d)));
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

/** Leaves carry coordinates into the leaf picture instead of metres. */
function leafGeometry(p) {
  const { pos, uv, idx } = leafMesh(p);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return plain(g);
}

export function partGeometry(p) {
  if (p.s === 'leaf') return leafGeometry(p);
  let g;
  if (p.s === 'box') g = metricUV(boxGeometry(p.d, p.r, p.puff, p.bulge), p.d.indexOf(Math.max(...p.d)));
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
  else if (p.s === 'loft') g = loftGeometry(p);
  else if (p.s === 'pillow') g = pillowGeometry(p.d, p.pinch);
  else if (p.s === 'tub') g = tubGeometry(p);
  else if (p.s === 'sheet') { g = new THREE.PlaneGeometry(p.d[0], p.d[1]); const { uv } = g.attributes; for (let i = 0; i < 4; i++) uv.setX(i, uv.getX(i) + p.n * 2); } // a sheet of flames; its number rides along in u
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
  let n = 0;
  for (const p of parts) {
    const g = partGeometry(p);
    if (!g) continue;
    n++;
    if (p.s !== 'leaf' && p.s !== 'sheet') {
      // Every part is cut from its own piece of wood or cloth, so no two show the same grain
      const { uv } = g.attributes;
      const [u, v] = [(n * 0.7548) % 1, (n * 0.5698) % 1].map((k) => k * 4);
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) + u, uv.getY(i) + v);
    }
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
