/**
 * True reflections in flat, glossy things: floors, counters, screens, appliances, mirrors, and window panes in the
 * evening. The home is drawn again from behind the most telling of them, and every surface that lies in such a plane
 * (lightShader.js) reads its reflection from that picture, softer the rougher it is. Others use the room's photograph.
 */
import * as THREE from 'three';
import { SHEETS, light } from './lightShader.js';

const known = new WeakMap();
const [v, a, b, c] = Array.from({ length: 4 }, () => new THREE.Vector3());

/** The larger flat faces of a shape: [{ n, at, area }], in its own coordinates. */
export function flatFaces(geometry) {
  if (known.has(geometry)) return known.get(geometry);
  const out = new Map();
  const p = geometry.attributes.position;
  const ix = geometry.index;
  const count = (ix ? ix.count : p.count) / 3;
  if (count <= 30000) for (let i = 0; i < count; i++) {
    const [i0, i1, i2] = [0, 1, 2].map((k) => (ix ? ix.getX(i * 3 + k) : i * 3 + k));
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); c.fromBufferAttribute(p, i2);
    const n = b.clone().sub(a).cross(v.copy(c).sub(a));
    const area = n.length() / 2;
    if (area < 1e-5) continue;
    n.divideScalar(area * 2);
    const key = `${Math.round(n.x * 40)},${Math.round(n.y * 40)},${Math.round(n.z * 40)},${Math.round(n.dot(a) * 250)}`;
    const q = out.get(key) || { n, at: new THREE.Vector3(), area: 0 };
    q.at.addScaledVector(a.add(b).add(c).divideScalar(3), area);
    q.area += area;
    out.set(key, q);
  }
  const list = [...out.values()].filter((q) => q.area > 0.05).map((q) => ({ n: q.n, at: q.at.divideScalar(q.area), area: q.area })).sort((q, r) => r.area - q.area).slice(0, 8);
  known.set(geometry, list);
  return list;
}

/**
 * The planes worth drawing for an eye at `eye`, best first: [{ n, at, key, score }]. `things`: [{ mesh, shine, near }],
 * near being 1 in the room you are in and less elsewhere. Things in one plane count together. `kept` holds the keys
 * in use, which give way only to something clearly better, so reflections do not jump.
 */
export function choosePlanes(things, eye, cone, most, kept = new Set()) {
  const found = new Map();
  const ball = new THREE.Sphere();
  for (const { mesh, shine, near } of things) for (const f of flatFaces(mesh.geometry)) {
    const n = f.n.clone().transformDirection(mesh.matrixWorld);
    const at = f.at.clone().applyMatrix4(mesh.matrixWorld);
    const to = eye.clone().sub(at);
    const off = to.dot(n);
    if (off < 0.03) continue;
    ball.set(at, Math.sqrt(f.area) * 0.75);
    if (cone && !cone.intersectsSphere(ball)) continue;
    const d2 = to.lengthSq();
    const score = shine * near * Math.min(1.5, (f.area * off) / Math.sqrt(d2) / (d2 + 0.2));
    const key = `${Math.round(n.x * 50)},${Math.round(n.y * 50)},${Math.round(n.z * 50)},${Math.round(n.dot(at) * 100)}`;
    const q = found.get(key);
    if (q) { q.score += score; if (score > q.top) { q.top = score; q.at = at; } } else found.set(key, { n, at, key, score, top: score });
  }
  const worth = (q) => q.score * (kept.has(q.key) ? 1.4 : 1);
  return [...found.values()].filter((q) => worth(q) > 0.012).sort((p, q) => worth(q) - worth(p)).slice(0, most);
}

const HALF = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

export class Reflections {
  constructor(renderer) { this.renderer = renderer; this.targets = []; this.kept = new Set(); }

  /** Draws the planes with `pass(eye)`; `size` is the picture's size in pixels. Call done() after the picture itself. */
  draw(planes, camera, size, pass) {
    this.done();
    this.kept = new Set(planes.map((p) => p.key));
    planes.forEach((p, i) => {
      const k = p.sharp ? 0.8 : 0.5;
      const [w, h] = [Math.max(2, Math.floor(size.x * k)), Math.max(2, Math.floor(size.y * k))];
      const t = (this.targets[i] ??= new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
      if (t.width !== w || t.height !== h) t.setSize(w, h);
      const eye = this.behind(p, camera);
      light[`sheetTurn${i}`].value.copy(HALF).multiply(eye.projectionMatrix.clone().copy(eye.userData.plain)).multiply(eye.matrixWorldInverse);
      this.renderer.setRenderTarget(t);
      pass(eye);
      this.renderer.setRenderTarget(null);
    });
    // Only now, so that no picture is read while it is being drawn
    planes.forEach((p, i) => { light[`sheet${i}`].value = this.targets[i].texture; light.sheetPlane.value[i].set(p.n.x, p.n.y, p.n.z, p.n.dot(p.at)); });
    light.sheetCount.value = planes.length;
  }

  /** A camera behind the plane, that sees nothing of what lies between it and the plane. */
  behind({ n, at }, camera) {
    const e = (this.eye ??= new THREE.PerspectiveCamera());
    const flip = (d) => d.addScaledVector(n, -2 * d.dot(n));
    const from = camera.getWorldPosition(new THREE.Vector3());
    e.position.copy(at).add(flip(from.sub(at)));
    e.up.copy(flip(new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)));
    e.lookAt(e.position.clone().add(flip(camera.getWorldDirection(new THREE.Vector3()))));
    e.near = camera.near; e.far = camera.far;
    e.projectionMatrix.copy(camera.projectionMatrix);
    e.updateMatrixWorld();
    e.userData.plain = camera.projectionMatrix.clone();
    const cut = new THREE.Plane().setFromNormalAndCoplanarPoint(n, at.clone().addScaledVector(n, 0.005)).applyMatrix4(e.matrixWorldInverse);
    const m = e.projectionMatrix.elements;
    const q = new THREE.Vector4(cut.normal.x, cut.normal.y, cut.normal.z, cut.constant);
    const s = new THREE.Vector4((Math.sign(q.x) + m[8]) / m[0], (Math.sign(q.y) + m[9]) / m[5], -1, (1 + m[10]) / m[14]);
    q.multiplyScalar(2 / q.dot(s));
    m[2] = q.x; m[6] = q.y; m[10] = q.z + 1; m[14] = q.w;
    e.projectionMatrixInverse.copy(e.projectionMatrix).invert();
    return e;
  }

  done() {
    light.sheetCount.value = 0;
    for (let i = 0; i < SHEETS; i++) light[`sheet${i}`].value = light.noSheet;
  }
}
