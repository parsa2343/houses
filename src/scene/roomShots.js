/** Plain pictures of rooms from given places, drawn apart from the view: for comparing a home with photos of it. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildHouse3D } from './houseBuilder.js';
import { light } from './lightShader.js';

const WIDE = 720;

/**
 * state: one storey in view with its settings and the other storeys, as the app keeps it. cameras: [{ x, y, toX, toY,
 * eye, wide, aspect }] in metres and degrees. Returns a canvas for each.
 */
let last = Promise.resolve();
export const shootRooms = (state, cameras) => { const turn = last.then(() => shoot(state, cameras)); last = turn.catch(() => {}); return turn; }; // one drawing at a time

async function shoot(state, cameras) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe9f2');
  const pm = new THREE.PMREMGenerator(renderer);
  const room = pm.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = room.texture;
  scene.environmentIntensity = 0.75;
  const sun = new THREE.DirectionalLight(0xffffff, 0.45);
  sun.position.set(0.4, 1, 0.7);
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xffffff, 0.95));
  let waiting = state.furniture.filter((f) => f.glb).length;
  let loaded = () => {};
  const files = new Promise((r) => { loaded = r; setTimeout(r, 8000); });
  const built = buildHouse3D(state, { onReady: () => { if (--waiting <= 0) loaded(); } });
  if (waiting > 0) await files;
  for (const g of [built.wells.above, built.wells.below]) { g.visible = true; for (const c of g.children) c.visible = true; }
  scene.add(built.root);
  const camera = new THREE.PerspectiveCamera(60, 1.5, 0.05, 80);
  const out = [];
  // The view's own light belongs to another picture, so it is put aside while these are drawn
  const plain = ['roomMix', 'flatOn', 'beamOn', 'sunGate'];
  for (const c of cameras) {
    const aspect = Math.max(0.5, Math.min(2.2, c.aspect || 1.5));
    renderer.setSize(WIDE, Math.round(WIDE / aspect), false);
    camera.aspect = aspect;
    camera.fov = (2 * Math.atan(Math.tan((c.wide * Math.PI) / 360) / aspect) * 180) / Math.PI;
    const roof = built.attic ? built.attic.at(c.x, c.y) - 0.1 : Infinity;
    camera.position.set(c.x, Math.min(c.eye, roof), c.y);
    camera.lookAt(c.toX, camera.position.y, c.toY);
    camera.updateProjectionMatrix();
    const was = plain.map((k) => light[k].value);
    const shot = light.shotAt.value.w;
    for (const k of plain) light[k].value = 0;
    light.shotAt.value.w = 0;
    renderer.render(scene, camera);
    plain.forEach((k, i) => { light[k].value = was[i]; });
    light.shotAt.value.w = shot;
    const copy = document.createElement('canvas');
    copy.width = renderer.domElement.width;
    copy.height = renderer.domElement.height;
    copy.getContext('2d').drawImage(renderer.domElement, 0, 0);
    out.push(copy);
    await new Promise((r) => setTimeout(r, 0)); // the page stays usable
  }
  built.root.traverse((o) => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); });
  room.dispose();
  pm.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
