/** Library thumbnails: every catalogue piece rendered from its real model, one at a time when idle. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildFurniture } from '../scene/furnitureBuilder.js';

const W = 260;
const H = 200;
let kit = null;
const cache = new Map();
const queue = [];
let busy = false;

function setup() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(2, 4, 3);
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xd8d4cc, 0.6));
  return { renderer, scene, camera: new THREE.PerspectiveCamera(24, W / H, 0.01, 60) };
}

/** A picture of one piece; `dir` is where the camera looks from (+x right, +y up, +z front). */
export function renderPiece(item, { width = W, height = H, dir: from = null, type = 'image/webp', obj: given = null } = {}) {
  kit ??= setup();
  const { renderer, scene, camera } = kit;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  const obj = given || buildFurniture(item);
  scene.add(obj);
  const flat = item.height < 0.05 && item.depth > 0.3;
  const dir = new THREE.Vector3(...(from || [0.62, flat ? 1.6 : 0.5, 1])).normalize();
  const target = new THREE.Vector3(0, item.height / 2, 0);
  // Fit the box corners tightly
  let d = 0.2;
  for (; d < 40; d *= 1.06) {
    camera.position.copy(target).addScaledVector(dir, d);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let ok = true;
    for (const x of [-0.5, 0.5]) for (const y of [0, 1]) for (const z of [-0.5, 0.5]) {
      const v = new THREE.Vector3(x * item.width, y * item.height, z * item.depth).project(camera);
      if (Math.abs(v.x) > 0.93 || Math.abs(v.y) > 0.9 || v.z > 1) ok = false;
    }
    if (ok) break;
  }
  renderer.render(scene, camera);
  scene.remove(obj);
  return renderer.domElement.toDataURL(type, 0.86);
}

function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const run = () => {
    const { key, item, img } = queue.shift();
    try {
      if (!cache.has(key)) cache.set(key, renderPiece(item));
      img.src = cache.get(key);
    } catch (e) { console.warn('Thumbnail failed', key, e); }
    busy = false;
    pump();
  };
  if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 250 }); else setTimeout(run, 16);
}

const seen = new IntersectionObserver((list) => {
  for (const e of list) if (e.isIntersecting) { seen.unobserve(e.target); queue.push(e.target.job); pump(); }
}, { rootMargin: '150px' });

export function thumb(key, item, alt) {
  const img = document.createElement('img');
  img.alt = alt;
  img.width = W / 2;
  img.height = H / 2;
  img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  if (cache.has(key)) img.src = cache.get(key);
  else { img.job = { key, item, img }; seen.observe(img); }
  return img;
}
