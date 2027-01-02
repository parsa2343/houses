/**
 * Builds furniture meshes at exact width x depth x height.
 *  - catalogue models and custom part models through partMesh.js
 *  - imported .glb/.gltf files, measured from the file and scaled to the size on record
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildPartGeometry } from './partMesh.js';
import { slotMaterial } from './materials.js';
import { itemParts, itemSlots } from '../furniture/catalog.js';
import { pictureOf } from '../furniture/pictures.js';
import { isLamp, warmthOf } from '../furniture/warmth.js';
import { getAsset } from '../state/assets.js';
import { corners, isFlat } from '../geometry/fit.js';

let loader = null;
function gltf() {
  if (!loader) {
    const draco = new DRACOLoader().setDecoderPath(new URL('./draco/', document.baseURI).href).setDecoderConfig({ type: 'js' });
    loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

const glbCache = new Map(); // asset id -> Promise<{scene, size, box}>
export function loadGlb(id) {
  if (!glbCache.has(id)) {
    const p = (async () => {
      const url = getAsset(id);
      if (!url) throw new Error('The 3D file is missing from this project.');
      const bin = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
      const { scene } = await gltf().parseAsync(bin.buffer, '');
      scene.updateMatrixWorld(true);
      scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.sharedGeo = true; } });
      const box = new THREE.Box3().setFromObject(scene, true);
      return { scene, box, size: box.getSize(new THREE.Vector3()) };
    })();
    p.catch(() => glbCache.delete(id));
    glbCache.set(id, p);
  }
  return glbCache.get(id);
}

/**
 * Real-world size of a model file. glTF is defined in metres, but many files are authored in
 * centimetres, millimetres or inches; pick the unit that gives a furniture-sized object.
 */
export function guessModelScale(size) {
  const max = Math.max(size.x, size.y, size.z);
  if (max >= 0.08 && max <= 6) return { factor: 1, unit: 'metres' };
  for (const [factor, unit] of [[0.01, 'centimetres'], [0.0254, 'inches'], [0.001, 'millimetres']]) {
    if (max * factor >= 0.2 && max * factor <= 5) return { factor, unit };
  }
  return { factor: 1.2 / (max || 1), unit: 'unknown units' };
}

const geoCache = new Map();
function geometryFor(item) {
  const key = item.spec
    ? `spec|${item.specId || item.id}|${item.width}|${item.depth}|${item.height}`
    : `${item.model}|${item.width}|${item.depth}|${item.height}|${JSON.stringify({ ...item.options, on: undefined, warmth: undefined })}`;
  if (!geoCache.has(key)) {
    if (geoCache.size > 160) geoCache.delete(geoCache.keys().next().value);
    geoCache.set(key, buildPartGeometry(itemParts(item), item).slots);
  }
  return geoCache.get(key);
}

/** Stretch 0..1 UVs over a flat panel so a picture fills its frame once. */
function fitUV(g, weave) {
  const out = g.clone();
  if (weave) out.setAttribute('uv1', out.attributes.uv.clone()); // the weave keeps its own scale
  out.computeBoundingBox();
  const { min, max } = out.boundingBox;
  const p = out.attributes.position;
  const uv = out.attributes.uv;
  // Lying flat (a rug), the picture's bottom edge is the front
  const flat = max.y - min.y < Math.min(max.x - min.x, max.z - min.z);
  const to = out.attributes.uv1 || uv;
  for (let i = 0; i < p.count; i++) to.setXY(i, (p.getX(i) - min.x) / (max.x - min.x), flat ? (max.z - p.getZ(i)) / (max.z - min.z) : (p.getY(i) - min.y) / (max.y - min.y));
  return out;
}

export function buildFurniture(item, onReady) {
  const root = new THREE.Group();
  root.name = item.name || item.model;
  if (item.glb) {
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(item.width, item.height, item.depth), new THREE.MeshStandardMaterial({ color: 0x9a948a, transparent: true, opacity: 0.3 }));
    ghost.position.y = item.height / 2;
    root.add(ghost);
    loadGlb(item.glb).then(({ scene, box, size }) => {
      root.remove(ghost);
      const holder = new THREE.Group();
      const inner = scene.clone(true);
      const c = box.getCenter(new THREE.Vector3());
      const wrap = new THREE.Group();
      wrap.position.set(-c.x, -box.min.y, -c.z);
      wrap.add(inner);
      holder.add(wrap);
      holder.scale.set(item.width / (size.x || 1), item.height / (size.y || 1), item.depth / (size.z || 1));
      root.add(holder);
      onReady?.();
    }).catch((e) => { console.warn('3D file could not be shown:', e.message); onReady?.(e); });
    return root;
  }
  const slots = itemSlots(item);
  for (const [slot, geo] of geometryFor(item)) {
    const s = { ...(slots[slot] || { kind: 'painted', color: '#b8b0a4' }) };
    if (s.kind === 'light' && isLamp(item)) { s.warmth = warmthOf(item); s.on = item.options?.on; }
    if (item.options?.on === false && ['fire', 'ember', 'lining'].includes(s.kind)) { // the fire is out
      if (s.kind === 'fire') continue;
      Object.assign(s, s.kind === 'ember' ? { kind: 'bark', color: '#2b2725' } : { kind: 'stone' });
    }
    if (s.picture && !item.slots?.[slot]) s.image = pictureOf(s.picture); // a colour of your own replaces the picture
    const mat = slotMaterial(item.textureUrl && slot === Object.keys(slots)[0] ? { ...s, image: item.textureUrl } : s);
    const mesh = new THREE.Mesh(mat.userData.fitUV ? fitUV(geo, mat.userData.weave) : geo, mat);
    mesh.name = slot;
    mesh.userData.sharedGeo = true;
    mesh.castShadow = !['glass', 'fire', 'ember'].includes(s.kind) && !(item.category === 'rug') && s.kind !== 'light';
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  return root;
}

export function placeFurniture(obj, item) {
  obj.position.set(item.x, item.elevation || 0, item.y);
  obj.rotation.y = -(item.rotation || 0);
}

export function buildFurnitureGroup(list = [], onReady) {
  const group = new THREE.Group();
  group.name = 'Furniture';
  const colliders = [];
  for (const item of list) {
    const obj = buildFurniture(item, onReady);
    obj.userData.entity = { type: 'furniture', id: item.id };
    placeFurniture(obj, item);
    group.add(obj);
    colliders.push(...furnitureColliders(item));
  }
  return { group, colliders };
}

/** Rugs and anything hung above head height do not stop you walking. */
export function furnitureColliders(item) {
  if (isFlat(item) || (item.elevation || 0) > 1.4 || item.category === 'ceiling' || item.model === 'stairs') return []; // stairs are climbed, see walkthrough3D
  const c = corners(item);
  return c.map((a, i) => { const b = c[(i + 1) % 4]; return { x1: a.x, z1: a.y, x2: b.x, z2: b.y, halfThick: 0.03 }; });
}
