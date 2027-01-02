/**
 * 3D view of the home (Three.js).
 * - Design: orbit around one room or the whole home. Walls between you and the room are cut away, and
 *   furniture is selected, dragged, snapped to walls and measured in place.
 * - Walk: first-person with collisions and doors that open.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { installLightShader, light, lightSet, MAX_PANES, stashLight, wearLight } from './lightShader.js';
import { RayTracer, tracerSet } from './rayTracer.js';
import { paintSky } from './shaderPaint.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { windowGlass, buildHouse3D, roomMeta } from './houseBuilder.js';
import { buildFurniture, placeFurniture, furnitureColliders } from './furnitureBuilder.js';
import { repaintSurfaces, setLampLevel, slotMaterial } from './materials.js';
import { chosenRoom, isIndoors, pointInPolygon, roomAt, roomNames, sidesOf } from '../geometry/rooms.js';
import { clearances, corners, findConflicts, isFlat, snapItem } from '../geometry/fit.js';
import { WARMTH, isFire, isLamp, isLit, lampColor, warmthOf } from '../furniture/warmth.js';
import { loadLight, saveLight } from '../platform.js';
import { ToiletVisit } from './fixtures.js';
import { fmt, fmtDims } from '../utils/units.js';
import { pointOnWall } from '../geometry/faces.js';
import { fireTime } from './fire.js';
import { buildOutside, hasOutside, isApartment, outsideEvening } from './outside.js';
import { Reflections, choosePlanes } from './reflections.js';
import { hangViews } from './viewPictures.js';
import { stairsOf } from '../geometry/storeys.js';
import { endsOf, heightAt, isStairs, openingOf, tucked, beneath, SLAB } from '../furniture/stairs.js';
import { quality } from '../utils/quality.js';

const STUB = 0.1;
const BLACK = new THREE.Color(0, 0, 0);
const discGeometry = new THREE.CylinderGeometry(0.17, 0.15, 0.055, 40);
/** Small round lights set into the ceiling of a room, in even rows. */
function spotsIn({ room, x, z }, attic, open) {
  const { minX, maxX, minY, maxY } = room.bounds;
  const [nx, nz] = [maxX - minX, maxY - minY].map((v) => Math.max(1, Math.min(6, Math.round(v / 1.5))));
  const list = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const [px, pz] = [minX + ((i + 0.5) * (maxX - minX)) / nx, minY + ((j + 0.5) * (maxY - minY)) / nz];
    if (pointInPolygon(px, pz, room.poly) && !open(px, pz, 0.08) && !(attic && attic.at(px, pz) < attic.H - 0.02)) list.push(new THREE.CylinderGeometry(0.052, 0.052, 0.012, 24).translate(px - x, 0.026, pz - z));
  }
  return list.length ? mergeGeometries(list) : discGeometry.clone();
}
/** The place nearest to (x, z) where a room has a ceiling, clear of its walls; null when it has none. */
function ceilingNear(r, x, z, open) {
  const { minX, maxX, minY, maxY } = r.bounds;
  let best = null;
  for (let px = minX + 0.3; px <= maxX - 0.3 + 1e-6; px += 0.1) for (let pz = minY + 0.3; pz <= maxY - 0.3 + 1e-6; pz += 0.1) {
    const d = Math.hypot(px - x, pz - z);
    if ((best && d >= best.d) || open(px, pz, 0.28) || ![[0.28, 0], [-0.28, 0], [0, 0.28], [0, -0.28]].every(([a, b]) => pointInPolygon(px + a, pz + b, r.poly))) continue;
    best = { x: px, z: pz, d };
  }
  return best;
}
const SVG = 'http://www.w3.org/2000/svg';

/** Where a piece belongs: standing on the floor, on top of something, on a wall or from the ceiling. */
export const mountOf = (item) => (item.model === 'tv' ? (item.options?.mount === 'wall' ? 'wall' : 'small') : ['wall', 'small', 'ceiling'].includes(item.category) ? item.category : 'floor');

/**
 * What the viewer keeps for each storey. All storeys stay built and lit; the code below works on one at a time
 * (`within`), each in its own frame with its floor at height 0. Another storey is drawn by moving the camera.
 */
const PER_STOREY = {
  houseRoot: null, ceilingGroup: null, wells: null, attic: null, stairsDown: () => [], hasAbove: false, wallColliders: () => [], doorControllers: () => [],
  bounds: () => ({ cx: 0, cz: 0, minX: -4, maxX: 4, minZ: -4, maxZ: 4, maxWallH: 2.8 }), rooms: () => [], lightFor: null, cutPieces: () => [],
  furnitureGroup: null, furnitureObjects: () => new Map(), // id -> { obj, key }
  furnitureColliderList: () => [], openings: () => [], innerWindows: () => [], solidWalls: true, fixtures: () => [], discs: null,
  lightsReady: false, roomsStale: false, hiderOff: true, askedFor: null, bakedFor: undefined, shots: () => new Map(), lit: 0,
};
const newStorey = (id) => ({ ...Object.fromEntries(Object.entries(PER_STOREY).map(([k, v]) => [k, typeof v === 'function' ? v() : v])), id, index: 0, y: 0, key: '', goods: '', light: lightSet(), tracer: tracerSet() });
const brief = (k, v) => (typeof v === 'string' && v.length > 200 ? v.length : v);

export class Walkthrough3D {
  constructor(container, store, callbacks = {}) {
    this.container = container;
    this.store = this.real = store;
    this.S = this.active = newStorey('home'); // the storey worked on, and the one in view
    this.storeys = [this.S];
    this.sight = []; // storeys seen through a stairwell: [{ s, room }]
    this.onLoad = callbacks.onLoad || (() => {}); // (words, share 0..1), or null when all is in place
    this.onPointerLockChange = callbacks.onPointerLockChange || (() => {});
    this.onDoorPrompt = callbacks.onDoorPrompt || (() => {});
    this.onRooms = callbacks.onRooms || (() => {});
    this.onFrame = callbacks.onFrame || (() => {}); // the first picture is on screen
    this.onOutside = callbacks.onOutside || (() => {});
    this.onLevel = callbacks.onLevel || (() => {});
    this.onAnchor = callbacks.onAnchor || (() => {});
    this.onModelError = callbacks.onModelError || (() => {});

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 400);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // redrawn only when something that casts one changes
    // Neutral keeps material colours true to the picked swatch
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-label', '3D view of the room');
    this.overlay = document.createElementNS(SVG, 'svg');
    this.overlay.setAttribute('class', 'dims-overlay');
    this.container.appendChild(this.overlay);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.1;
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.03;
    this.orbit.minDistance = 1;
    this.orbit.maxDistance = 60;
    this.orbit.enabled = false;
    this.orbit.addEventListener('change', () => this.invalidate());
    this.orbit.addEventListener('start', () => { this.held = true; });
    this.orbit.addEventListener('end', () => { this.held = false; });

    // First-person state
    this.isLocked = false;
    this.yaw = 0;
    this.pitch = 0;
    this.eyeHeight = 1.65;
    this.feet = 0; // height you stand at, above the floor of this storey
    this.lift = 0; // the same, eased for the camera
    this.playerRadius = 0.24;
    this.keys = new Set();
    this.joystickInput = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 2.8;
    this.focused = null; // what the crosshair is on: { kind: 'door' | 'lamp' | 'toilet', id, door }
    this.fixtures = []; // lamps and toilets, with the space they fill
    this.visit = null;
    this.lookTouchId = null;
    this.lookTouchLast = { x: 0, y: 0 };
    this.lookTouchStart = { x: 0, y: 0, time: 0 };
    this.lookTouchMoved = 0;

    this.lights = [];
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.outside = null; // { group, yard, top, ground }
    this.showOutside = false; // seen from the outside in the 3D view
    this.openDoors = new Map(); // door id -> open, kept while storeys change
    this.wallMode = 'auto'; // 'auto' | 'low' | 'full'
    this.showDims = true;

    this.clock = new THREE.Clock();
    this.running = false;
    this.dirty = true;
    this.settled = false;
    this.held = false;
    this.lastMove = 0;
    this.pace = this.freshPace();
    this.seen = new THREE.Matrix4();
    this.audioCtx = null;

    installLightShader();
    this.setupEnvironment();
    this.setupPost();
    this.tracer = new RayTracer(this.renderer);
    this.hider = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 24 }));
    Object.assign(this.hider, { visible: false, frustumCulled: false, renderOrder: -10 });
    this.scene.add(this.hider);
    this.dot = new THREE.WebGLRenderTarget(1, 1);
    this.blind = new THREE.PerspectiveCamera(1, 1, 0.001, 0.002);
    this.bindEvents();
    this.resize();
  }

  get fine() { return quality.fine; }

  // ------------------------------------------------------------------ storeys

  /** Makes a storey the one the code works on: its shapes, its light, its part of the plan. */
  enter(s) {
    if (s !== this.S) {
      stashLight(this.S.light);
      this.tracer.stash(this.S.tracer);
      this.S = s;
      wearLight(s.light);
      this.tracer.wear(s.tracer);
    }
    this.store = s === this.active ? this.real : this.planOf(s);
  }

  planOf(s) {
    const levels = this.real.floors();
    // A storey on its way out has no place in the plan any more
    const { walls = [], doors = [], windows = [], furniture = [], roomMeta = [], spawn = null } = levels[s.index] || {};
    return Object.create(this.real, { state: { writable: true, value: { ...this.real.state, levels, level: s.index, walls, doors, windows, furniture, roomMeta, spawn, focusRoom: null, selected: null } } });
  }

  within(s, fn) {
    const was = this.S;
    if (s === was) return fn();
    this.enter(s);
    try { return fn(); } finally { this.enter(was); }
  }

  each(fn) { for (const s of this.storeys) this.within(s, fn); }

  /** Puts another storey in view. Everything of it stands ready, so nothing is built or lit here. */
  show(s) {
    this.active = s;
    this.enter(s);
    this.here = undefined;
    this.aimSun();
    this.updateVisibility();
    if (this.walkMode) this.updateCutaway(true);
    this.applyDaylight(false);
  }

  get walkMode() { return this.real.state.cameraMode3D === 'walk'; }

  /** Leaves only one storey standing for the next picture. */
  stage(s) {
    const walk = this.walkMode;
    for (const q of this.storeys) if (q.houseRoot) q.houseRoot.visible = q === s;
    if (s.wells) {
      const seen = walk && this.sight.length > 0;
      s.wells.above.visible = walk && s === this.active;
      s.wells.below.visible = s === this.active && s.wellBelow !== false;
      for (const k of ['above', 'below']) for (const g of s.wells[k].children) if (g.name === 'Stub') g.visible = !seen;
    }
    if (this.outside) {
      this.outside.group.position.y = -s.y;
      this.outside.group.visible = s === this.active && (this.showOutside || (walk && this.looksOut && s.index >= this.outside.ground));
      this.outside.panes.forEach((g, i) => { if (g) g.visible = i !== s.index; });
    }
  }

  /** How sharp moving frames can be. Best quality never gives up sharpness. */
  freshPace() { return { factor: 1, n: 0, sum: 0, before: 0, noGain: 0, on: !quality.best, last: 0, sheets: this.fine ? 3 : 1 }; }

  /** Applies a change between Auto and Best without a reload. Light already traced stays up while finer light is made. */
  requality(wasFine) {
    this.pace = this.freshPace();
    this.sizeShadow();
    if (wasFine !== this.fine) {
      repaintSurfaces();
      this.around.renderTarget.dispose();
      this.around = this.aroundCamera();
      this.composer?.dispose();
      this.composer = this.ao = null;
      this.setupPost();
      this.each(() => { this.relight(); this.S.lit++; });
    }
    this.each(() => { this.roomsStale = true; });
    this.resize();
    this.applyDaylight();
    this.changed();
  }

  aroundCamera() { return new THREE.CubeCamera(0.05, 60, new THREE.WebGLCubeRenderTarget(this.fine ? 256 : 128, { type: THREE.HalfFloatType })); }

  sizeShadow() {
    const s = this.sun.shadow;
    s.map?.dispose();
    s.map = null;
    const size = Math.min(quality.best ? 4096 : 2048, this.renderer.capabilities.maxTextureSize);
    s.mapSize.set(size, size);
  }

  invalidate() { this.dirty = true; }

  /** Something that casts a shadow moved, appeared or changed shape. */
  changed() { this.renderer.shadowMap.needsUpdate = true; this.dirty = true; }

  /** The layout or a finish changed, so the light has to be traced again. */
  relight() { if (this.tracer) { this.tracer.stale = true; this.tracer.job = null; } if (this.tracing === this.S) this.tracing = null; this.roomsStale = true; this.hiderOff = true; }

  /** Only the measurements changed; the 3D picture stays as it is. */
  refreshOverlay() { this.overlayDirty = true; }

  get focus() { return this.rooms.find((r) => r.id === this.store.state.focusRoom) || null; }

  setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.studio = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.studio;
    this.around = this.aroundCamera();
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xcfc4b4, 0.5);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    this.sun.castShadow = true;
    this.sizeShadow();
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 5;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(120, 48), new THREE.MeshBasicMaterial({ color: 0xf8faf9 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.02;
    this.scene.add(this.ground);
    this.applyDaylight();
  }

  applyDaylight(relight = true) {
    if (this.sunDir) this.each(() => this.placeShafts());
    const evening = this.store.state.settings.evening;
    const walk = this.store.state.cameraMode3D === 'walk';
    // A new time of day makes the baked light wrong; a moved chair only makes it slightly old
    if (relight) this.each(() => { const key = `${Boolean(evening)}|${this.sunShare()}`; if (this.bakedFor !== key) { this.bakedFor = key; this.lightsReady = this.relamp(); } });
    this.each(() => { light.roomMix.value = walk && this.lightsReady ? 1 : 0; });
    const baked = walk && this.lightsReady;
    const rp = this.store.state.roomPhotos;
    const bright = rp?.enabled ? Math.max(0.8, Math.min(1.25, rp.lightBrightness ?? 1)) : 1;
    const bg = evening ? 0x59616c : 0xf8faf9;
    const open = walk || this.showOutside;
    outsideEvening(evening);
    this.exterior?.userData.evening(Boolean(evening));
    const veiled = walk && !this.looksOut; // only soft light in the windows
    this.scene.background = veiled ? this.haze(Boolean(evening)) : (open && this.sunDir && this.sky(Boolean(evening))) || new THREE.Color(bg);
    windowGlass.opacity = walk ? 0.05 : evening ? 0.12 : 0.35;
    this.ground.material.color.set(bg);
    this.ground.visible = !veiled && !(open && this.skyTex);
    this.reflectRoom(baked && this.shotOf(this.S, this.here), baked ? 0.3 : evening ? 0.12 : walk ? 0.36 : 0.42);
    // Indoors the light comes off the floor as much as from above, which keeps the ceiling bright
    this.hemi.color.set(walk && !evening ? 0xf1f5fb : 0xffffff);
    this.hemi.groundColor.set(walk && !evening ? 0xe9dccb : 0xcfc4b4);
    this.hemi.intensity = evening ? 0.18 : walk ? 0.85 : 0.75;
    this.sun.intensity = evening ? 0.12 : walk ? 5.5 * Math.max(0.25, this.sunShare()) : 2.3;
    this.sun.color.set(evening ? 0x8fa6d8 : walk ? 0xffe3bd : 0xfff1dc);
    // Eyes adapt: behind walls of glass a room is no longer drawn as bright as one with a few windows
    const floor = this.rooms.reduce((n, q) => n + (q.area || q.width * q.depth || 0), 0) || 1;
    const glass = this.openings.reduce((n, w) => n + (w.door ? 0 : w.area), 0) / floor;
    this.renderer.toneMappingExposure = bright * (walk && !evening ? 1 / (1 + 1.9 * Math.min(0.5, Math.max(0, glass - 0.14))) : 1);
    setLampLevel(evening);
    for (const l of this.lights) { this.scene.remove(l); if (l.target) this.scene.remove(l.target); }
    this.lights = [];
    const add = (x, y, z, power, color, dist) => {
      const l = new THREE.PointLight(color, power, dist, 1.8);
      l.position.set(x, y, z);
      l.userData.power = power;
      this.scene.add(l);
      this.lights.push(l);
    };
    // The baked light holds the lamps already; without it (or in the cutaway view) they shine as they are
const near = (l) => Math.hypot(l.x - this.camera.position.x, l.z - this.camera.position.z);
    const all = baked ? [] : this.lamps();
    const lit = all.filter((l) => l.on ?? evening).sort((a, b) => (walk ? near(a) - near(b) : 0)).slice(0, 7);
    for (const l of lit) add(l.x, l.y, l.z, l.power * 0.75, new THREE.Color(...l.color), 9);
    // None or seven, on every storey: each other count would rebuild every material, which takes seconds. Both are made ready in warm()
    while (lit.length && this.lights.length < 7) add(0, -50, 0, 0, 0x000000, 1);
    this.invalidate();
  }

  /** Sun direction: high for the cutaway view; walking, low and in through as much window as possible. */
  placeSun() {
    {
      // One sun for all storeys
      const all = [];
      this.each(() => { const { spawn } = this.store.state; const home = roomAt(this.rooms, spawn.x, spawn.y)?.id; for (const w of this.openings) all.push([w, w.room === home ? 2 : 1]); });
      let best = { score: -1, a: 0.9 };
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        let score = 0;
        for (const [w, weight] of all) {
          if (w.door) continue; // the sun does not move when a door opens
          const d = Math.cos(a) * w.nx + Math.sin(a) * w.ny;
          // Slanting light draws longer patches than light straight through the glass
          if (d > 0.2) score += w.area * Math.min(d, 0.85) * weight;
        }
        if (score > best.score) best = { score, a };
      }
      this.walkSun = new THREE.Vector3(Math.cos(best.a), Math.tan(0.56), Math.sin(best.a)).normalize();
    }
    this.aimSun();
    this.each(() => this.placeShafts());
  }

  aimSun() {
    if (!this.walkSun) return;
    const { minX, maxX, minZ, maxZ } = this.span || this.bounds;
    const [cx, cz] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
    const n = this.storeys.length;
    const walk = this.walkMode;
    const r = Math.hypot(maxX - minX, maxZ - minZ) / 2 + 1 + (this.outside && (walk || this.showOutside) ? 5 : 0) + (walk ? (n - 1) * 1.5 : 0);
    const dir = new THREE.Vector3(0.75 * r, r * 1.9 + 4, 0.95 * r);
    if (walk) dir.copy(this.walkSun).multiplyScalar(r * 1.9);
    // Aimed at the middle of the house, whichever storey you are on, so shadows stay as they are
    const y = walk && n > 1 ? (this.storeys[0].y + this.storeys[n - 1].y) / 2 - this.active.y : 0;
    this.sun.position.set(cx + dir.x, y + dir.y, cz + dir.z);
    this.sun.target.position.set(cx, y, cz);
    this.sun.updateMatrixWorld();
    this.sun.target.updateMatrixWorld();
    Object.assign(this.sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: r * 4 + 14 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sunDir = dir.normalize();
    this.changed();
  }

  /** Hands each sunlit pane to the materials, which draw the shafts of light it throws. */
  placeShafts() {
    const { settings, cameraMode3D } = this.store.state;
    const d = this.sunDir.clone().negate();
    let n = 0;
    let all = true;
    if (cameraMode3D === 'walk' && !settings.evening && this.sunShare() > 0.3) for (const w of this.openings) {
      const into = -(d.x * w.nx + d.z * w.ny);
      const r = this.rooms.find((q) => q.id === w.room);
      if (into <= 0.02 || !r) continue;
      if (n + 1 > MAX_PANES) { all = false; continue; }
      light.paneAt.value[n].set(w.x, w.y, w.z, w.w / 2 - 0.05);
      light.paneDir.value[n].set(-w.ny, w.nx, w.h / 2 - 0.05, 1 / into);
      light.paneIn.value[n].set(-w.nx, -w.ny, w.w > 0.9 ? 0.0175 : 0, 0);
      light.paneRoom.value[n].set(r.bounds.minX, r.bounds.minY, r.bounds.maxX, r.bounds.maxY);
      n++;
    }
    light.paneCount.value = n;
    light.beamOn.value = n ? 1 : 0;
    // With the ceiling on and full-height walls, the panes are the sun's only way in
    light.sunGate.value = cameraMode3D === 'walk' && !settings.evening && all && settings.showCeiling && this.solidWalls && !this.innerWindows.length ? 1 : 0;
    light.beamDir.value.copy(d);
  }

  /** Everything that gives light, as the tracer wants it. */
  lightsFrom(here, evening = this.store.state.settings.evening) {
    return {
      windows: this.openings.filter((w) => !w.door).sort((a, b) => Math.hypot(a.x - here.x, a.z - here.z) - Math.hypot(b.x - here.x, b.z - here.z)),
      lamps: [], // each is a layer of its own
      sky: evening ? new THREE.Color(1.25, 0.95, 1.0) : new THREE.Color(12.6, 13.2, 14),
      sun: evening ? new THREE.Color(0, 0, 0) : new THREE.Color(0xffe3bd).multiplyScalar(5.5 * this.sunShare()),
      sunDir: this.walkSun,
      bounce: evening ? new THREE.Color(0.12, 0.09, 0.07) : new THREE.Color(0.8, 0.76, 0.7),
    };
  }

  /** Shows the whole home at full height for a moment, whatever the view has cut away. */
  collect() {
    const was = [];
    const put = (o, visible) => { was.push([o, o.visible, o.scale.y, o.position.y]); o.visible = visible; };
    put(this.houseRoot, true);
    for (const { obj, cut } of this.cutPieces) {
      put(obj, true);
      if (!cut.opening) { obj.scale.y = 1; obj.position.y = (cut.y1 + cut.y2) / 2; }
    }
    for (const { obj } of this.furnitureObjects.values()) put(obj, true);
    for (const f of this.houseRoot.getObjectByName('Floor').children) put(f, true);
    if (this.ceilingGroup) put(this.ceilingGroup, true);
    if (this.wells) for (const g of [this.wells.above, this.wells.below]) { put(g, true); for (const c of g.children) put(c, true); }
    const ok = this.tracer.build(this.houseRoot, this.rooms);
    for (const [o, v, k, y] of was.reverse()) { o.visible = v; o.scale.y = k; o.position.y = y; }
    this.houseRoot.updateMatrixWorld(true);
    return ok;
  }

  /** Storeys in the order their light is wanted: the one in view first. */
  get order() { return [this.active, ...this.storeys.filter((s) => s !== this.active)]; }

  /** Tells the page how far everything is, a few times a second. */
  reportLight(now) {
    const t = this.tracer;
    const busy = t.usable && this.storeys.some((s) => s.roomsStale && s.rooms.length);
    if (busy ? now - (this.told || 0) < 250 : !this.told) return;
    this.told = busy ? now : 0;
    if (!busy) { this.onLoad(null); return; }
    const parts = this.storeys.filter((s) => s.rooms.length).map((s) => this.within(s, () => {
      const list = this.lightLayers();
      const now_ = list.filter((l) => l.now);
      if (t.stale || !t.trace || !t.probes) return { a: [0, now_.length * 3], b: [0, 1] };
      return { a: t.share(now_), b: t.share(list) };
    }));
    const sum = (k) => { const [d, n] = parts.reduce(([x, y], p) => [x + p[k][0], y + p[k][1]], [0, 0]); return n ? d / n : 1; };
    const first = sum('a');
    if (first < 0.999) this.onLoad(this.storeys.length > 1 ? 'Lighting every room on every floor' : 'Lighting every room', first);
    else this.onLoad('Preparing the other lamps and the evening', sum('b'));
  }

  /** One small piece of the work on the light of all storeys. */
  traceStep(now, moving = false) {
    const t = this.tracer;
    if (!t.usable || this.baking || !this.storeys.some((s) => s.roomsStale)) return;
    if (!moving && now - this.lastMove < (this.walkMode ? 200 : 600)) return;
    if (moving && !this.tracing && (!t.trace || this.storeys.some((s) => s.houseRoot && this.within(s, () => t.stale)))) return; // gathering shapes would be felt in the step
    if (!t.trace) { t.setup(); return; }
    if (this.tracing) {
      const s = this.tracing;
      this.within(s, () => {
        if (!t.job) { this.tracing = null; return; }
        let size = t.slice(now);
        if (!size) return;
        if (moving) size = Math.ceil(size * 0.4);
        const done = t.advance(size);
        t.sent(now, size);
        if (!done) return;
        const { job, layout } = t;
        this.baking = true;
        this.tracing = null;
        t.read().then((raw) => {
          this.baking = false;
          this.within(s, () => {
            const layer = t.finish(job, raw);
            if (!layer) return;
            if (layer.clean) t.freeze(layer).then((data) => saveLight(layout, data)).catch(() => {});
            if (this.recipe().some(([name]) => name === layer.name)) this.relamp(true);
          });
        }, () => { this.baking = false; s.roomsStale = false; });
      });
      if (t.slow && !this.coarse) { this.coarse = true; this.tracing = null; this.each(() => this.relight()); }
      return;
    }
    const todo = this.order.filter((s) => s.roomsStale && s.houseRoot);
    for (const s of todo) if (!s.rooms.length) s.roomsStale = false;
    // Shapes first, one storey a frame, then light stored on this device
    for (const s of todo) {
      const busy = s.roomsStale && this.within(s, () => {
        if (t.stale) {
          t.stale = false;
          const ok = this.collect();
          if (ok) { t.keep = this.storeys.length + 4; t.open(this.rooms, this.bounds.maxWallH); this.relamp(true); } else this.roomsStale = false;
          this.hiderOff = !ok;
          return true;
        }
        const { layout } = t;
        if (this.askedFor === layout) return false;
        this.askedFor = layout;
        this.baking = true;
        loadLight(layout).then((saved) => {
          this.baking = false;
          this.within(s, () => {
            if (t.stale || t.layout !== layout || !saved?.length) return;
            for (const l of saved) t.thaw(l);
            this.relamp(true);
          });
        }, () => { this.baking = false; });
        return true;
      });
      if (busy) return;
    }
    if (!t.ready) return;
    // What is lit now, on every storey, before what could be switched on
    for (const only of [true, false]) for (const s of todo) {
      const got = this.within(s, () => {
        const next = t.next(this.lightLayers().filter((l) => !only || l.now));
        if (next) t.start(next);
        return next;
      });
      if (got) { this.tracing = s; return; }
    }
    for (const s of todo) { s.roomsStale = false; this.within(s, () => t.rest()); }
  }


  /** Everything that can give light, traced apart: what is lit now first, so it is ready soonest. */
  lightLayers() {
    const evening = Boolean(this.store.state.settings.evening);
    const from = { x: this.bounds.cx, z: this.bounds.cz };
    const none = { windows: [], lamps: [], sky: BLACK, sun: BLACK, sunDir: this.walkSun, bounce: BLACK };
    const base = (e) => ({ now: e === evening, name: this.skyName(e), lights: this.lightsFrom(from, e) });
    const lamps = this.lamps().map((l) => ({ name: l.name, lamp: true, now: l.on ?? evening, lights: { ...none, lamps: [{ ...l, color: [1, 1, 1] }] } }));
    return [base(evening), ...lamps.filter((l) => l.now), base(!evening), ...lamps.filter((l) => !l.now)];
  }

  skyName(evening) { return evening ? 'evening' : `day ${this.sunShare()} ${this.walkSun.toArray().map((v) => v.toFixed(3))}`; }

  /** How much of the sun comes through the clouds the pictures of the view show. */
  sunShare() { return { overcast: 0, cloudy: 0.55 }[this.real.state.settings.scenery?.sky] ?? 1; }

  /** Which layers make up the light right now, each with its tint. */
  recipe() {
    const evening = Boolean(this.store.state.settings.evening);
    return [[this.skyName(evening), [1, 1, 1]], ...this.lamps().filter((l) => l.on ?? evening).map((l) => [l.name, l.color])];
  }

  /**
   * Adds up the light for the lamps and time of day as they are; nothing is traced for that.
   * False when some of it was not traced yet, and then the light in place stays.
   */
  relamp(draw = false) {
    const t = this.tracer;
    this.roomsStale = true; // looks for layers still to trace, and stops at once if there are none
    if (!t?.shape || t.stale || !t.mix(this.recipe())) return false;
    this.lightsReady = true;
    this.S.lit++; // reflections are taken anew
    if (draw) this.relit = true; // the light changed, not the view, so tracing goes on without a pause
    return true;
  }

  /** Every room has a ceiling light. It comes on by itself in the evening only where there is no lamp. */
  ceilingLights() {
    const lit = new Set(this.store.state.furniture.filter((f) => isLamp(f) && !isFire(f)).map((f) => roomAt(this.rooms, f.x, f.y)?.id));
    const hung = this.store.state.furniture.filter((f) => f.model === 'pendant' || (f.lamp && f.category === 'ceiling'));
    const open = this.openCeiling();
    return this.rooms.map((r) => {
      let { x } = r.center;
      let z = r.center.y;
      if (this.attic && this.attic.at(x, z) < this.attic.H - 0.02) { const p = this.attic.P(this.attic.alongX ? x : z, this.attic.middle); if (pointInPolygon(p.x, p.y, r.poly)) [x, z] = [p.x, p.y]; } // off the slope
      // Beside a pendant that hangs in the middle, not through it
      if (hung.some((f) => Math.hypot(f.x - x, f.y - z) < 0.6)) x = [x + 0.9, x - 0.9].find((q) => pointInPolygon(q, z, r.poly)) ?? x;
      let y = this.bounds.maxWallH - 0.03;
      let wall = null;
      // Above a flight of stairs there is no ceiling: to the nearest place that has one, else on a wall
      if (open(x, z, 0.2)) {
        const at = ceilingNear(r, x, z, open);
        if (at) ({ x, z } = at); else { wall = this.wallLight(r); if (!wall) return null; ({ x, y, z } = wall); }
      } else if (this.attic) y = Math.min(y, this.attic.at(x, z) - 0.03);
      return { room: r, x, y, z, wall, on: roomMeta(this.store.state, r)?.light ?? (lit.has(r.id) && !this.store.state.settings.recessed ? false : undefined) };
    }).filter(Boolean);
  }

  /** (x, z, margin) -> whether the ceiling is open there, for stairs to the storey above. */
  openCeiling() {
    const holes = this.hasAbove ? stairsOf(this.store.state).map((s) => openingOf(s).map((e) => e.a)) : [];
    return (x, z, margin = 0) => holes.some((h) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].some(([a, b]) => pointInPolygon(x + a * margin, z + b * margin, h)));
  }

  /** A place for a light on the walls of a stairwell: on a clear stretch, well above the steps. */
  wallLight(r) {
    const { walls, doors, windows } = this.store.state;
    let best = null;
    for (const e of r.edges) {
      const w = walls.find((q) => q.id === e.wallId);
      const l = Math.abs(e.u1 - e.u0);
      if (!w || l < 0.5) continue;
      for (const t of [0, -0.25, 0.25]) {
        const [cx, cz] = [e.mx - e.ny * l * t, e.my + e.nx * l * t];
        const { u } = pointOnWall(w, cx, cz);
        const long = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        if ([...doors, ...windows].some((d) => d.wallId === w.id && Math.abs(d.t * long - u) < d.width / 2 + 0.25)) continue;
        const inset = (w.thickness || 0.12) / 2 + 0.028;
        const [x, z] = [cx - e.nx * inset, cz - e.ny * inset];
        const y = Math.min(this.bounds.maxWallH, w.height || 9) - 0.4;
        if (!pointInPolygon(x - e.nx * 0.1, z - e.ny * 0.1, r.poly)) continue;
        const step = Math.max(0, ...stairsOf(this.store.state).map((s) => heightAt(s, x - e.nx * 0.2, z - e.ny * 0.2) ?? 0));
        const score = Math.min(1.6, y - step) + Math.min(l, 2) * 0.2 - Math.abs(t) * 0.1;
        if (y - step > 0.4 && (!best || score > best.score)) best = { x, y, z, nx: e.nx, nz: e.ny, score };
      }
    }
    return best;
  }

  ceilingLit(room) { return this.ceilingLights().find((l) => l.room.id === room.id)?.on ?? Boolean(this.store.state.settings.evening); }

  placeCeilingLights() {
    if (!this.ceilingGroup) return [];
    for (const m of this.discs || []) m.parent?.remove(m);
    const lights = this.ceilingLights();
    const spots = this.store.state.settings.recessed;
    const open = this.openCeiling();
    this.discs = lights.map((l) => {
      const m = new THREE.Mesh(spots && !l.wall ? spotsIn(l, this.attic, open) : discGeometry, slotMaterial({ kind: 'light', color: '#fff6e8', warmth: WARMTH.usual, on: l.on }));
      m.position.set(l.x, l.y, l.z);
      if (l.wall) m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(l.wall.nx, 0, l.wall.nz));
      m.name = 'CeilingLight';
      m.userData.sharedGeo = !(spots && !l.wall);
      this.ceilingGroup.add(m);
      return m;
    });
    return lights;
  }

  /** Every lamp and ceiling light; `on` is undefined where it follows the time of day. */
  lamps() {
    const lamps = this.store.state.furniture.filter(isLamp);
    const out = lamps.map((f) => {
      if (f.lamp) {
        const [a, b, c] = f.lamp.at;
        const [cos, sin] = [Math.cos(f.rotation || 0), Math.sin(f.rotation || 0)];
        return { x: f.x + a * f.width * cos - c * f.depth * sin, z: f.y + a * f.width * sin + c * f.depth * cos, y: (f.elevation || 0) + b * f.height, power: f.lamp.power, color: lampColor(warmthOf(f)), on: f.options?.on };
      }
      if (isFire(f)) { // in front of its glass
        const [u, v] = f.model === 'fireplace' ? [0, f.depth / 2 + 0.06] : [f.width * 0.11 + 0.05, f.depth * 0.11 + 0.05];
        const [cos, sin] = [Math.cos(f.rotation || 0), Math.sin(f.rotation || 0)];
        return { x: f.x + u * cos - v * sin, z: f.y + u * sin + v * cos, y: (f.elevation || 0) + 0.55, power: 4, color: lampColor(warmthOf(f)), on: f.options?.on ?? true };
      }
      const arc = f.model === 'arc-lamp' || f.options?.style === 'arc';
      const dx = arc ? f.width / 2 - 0.16 : 0;
      return {
        x: f.x + Math.cos(f.rotation || 0) * dx, z: f.y + Math.sin(f.rotation || 0) * dx,
        y: arc ? f.height * 0.68 : (f.elevation || 0) + f.height * (f.model === 'pendant' ? 0.12 : f.model === 'table-lamp' ? 0.75 : 0.86),
        power: f.model === 'table-lamp' ? 5 : 9,
        color: lampColor(warmthOf(f)),
        on: f.options?.on,
      };
    });
    for (const l of this.ceilingLights()) out.push({ on: l.on, x: l.x - (l.wall?.nx || 0) * 0.13, y: l.wall ? l.y : l.y - 0.13, z: l.z - (l.wall?.nz || 0) * 0.13, power: Math.min(9, 3 + l.room.area * 0.4), color: lampColor(WARMTH.usual) });
    for (const l of out) l.name = `lamp ${[l.x, l.y, l.z, l.power].map((v) => v.toFixed(3))}`;
    return out.slice(0, 24);
  }

  shotOf(s, room) { return s.shots.get(room) || null; }

  /** Puts a room's photograph in the reflections, or a plain studio where there is none yet. */
  reflectRoom(q, plain) {
    this.scene.environment = q ? q.shot.texture : this.studio;
    this.scene.environmentIntensity = q ? 1 : plain;
    light.shotAt.value.set(...(q ? q.at : [0, 0, 0]), q ? 1 : 0);
    if (q) { light.shotLow.value.set(...q.low); light.shotHigh.value.set(...q.high); }
  }

  /** Photographs rooms one at a time, so that mirrors and glossy surfaces reflect them. False when none is left to do. */
  reflect() {
    if (!this.walkMode) return false;
    for (const s of this.order) {
      if (!s.lightsReady) continue;
      const old = (r) => s.shots.get(r.id)?.lit !== s.lit;
      const room = (s === this.active && s.rooms.find((r) => r.id === this.here && old(r))) || s.rooms.find(old);
      if (!room) continue;
      this.within(s, () => this.photograph(room));
      return true;
    }
    return false;
  }

  /** How finely rooms are photographed for the reflections. */
  shotSize() {
    const rooms = this.storeys.reduce((n, q) => n + q.rooms.length, 0);
    return !this.fine ? 128 : rooms <= (quality.best ? 8 : 4) ? 512 : rooms <= 20 ? 256 : 128;
  }

  photograph(room) {
    const { S: s, scene } = this;
    const size = this.shotSize();
    if (this.around.renderTarget.width !== size) { this.around.renderTarget.dispose(); this.around = new THREE.CubeCamera(0.05, 60, new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType })); }
    const [mix, beams, env, power] = [light.roomMix.value, light.beamOn.value, scene.environment, scene.environmentIntensity];
    const hid = [...this.furnitureObjects.values()].filter(({ obj }) => !obj.visible);
    for (const { obj } of hid) obj.visible = true;
    this.stage(s);
    for (const g of [s.wells.above, s.wells.below]) { g.visible = true; for (const c of g.children) c.visible = true; }
    if (this.outside) this.outside.group.visible = this.looksOut && s.index >= this.outside.ground;
    const lined = light.shotAt.value.w;
    light.shotAt.value.w = 0;
    scene.environment = this.studio;
    scene.environmentIntensity = 0.3;
    light.beamOn.value = 0;
    light.roomMix.value = 1;
    this.around.position.set(room.center.x, 1.5, room.center.y);
    this.around.update(this.renderer, scene);
    this.pmrem ??= new THREE.PMREMGenerator(this.renderer); // kept, as making one builds its shaders anew
    const shot = this.pmrem.fromCubemap(this.around.renderTarget.texture);
    s.shots.get(room.id)?.shot.dispose();
    const { minX, maxX, minY, maxY } = room.bounds;
    s.shots.set(room.id, { shot, lit: s.lit, at: [room.center.x, 1.5, room.center.y], low: [minX, 0, minY], high: [maxX, this.bounds.maxWallH, maxY] });
    light.shotAt.value.w = lined;
    for (const { obj } of hid) obj.visible = false;
    [light.roomMix.value, light.beamOn.value, scene.environment, scene.environmentIntensity] = [mix, beams, env, power];
    this.stage(this.active);
    if (s === this.active && room.id === this.here) { this.relit = true; }
  }

  /** Whether windows show what is outside. */
  get looksOut() { return this.real.state.settings.outlook !== false; }

  /** What windows show otherwise: plain soft daylight, or the dark of the evening. */
  haze(evening) {
    this.hazes ??= {};
    return this.hazes[evening] ??= (() => {
      const c = document.createElement('canvas');
      c.width = 4; c.height = 256;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, 256);
      for (const [t, v] of evening ? [[0, '#1a2233'], [0.5, '#2b3447'], [0.56, '#232a38'], [1, '#14181f']] : [[0, '#eaf2f8'], [0.45, '#fbfcfb'], [0.56, '#f4f4ef'], [1, '#dcdeda']]) g.addColorStop(t, v);
      x.fillStyle = g; x.fillRect(0, 0, 4, 256);
      const t = new THREE.CanvasTexture(c);
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
  }

  /** Whether a fire in sight is due its next picture. Fires move while all else stands still. */
  fireDue(now) {
    const gap = now - (this.fireLook || now);
    this.fireLook = now;
    if (gap > 0 && gap < 300) this.beat = (this.beat || 16) + (gap - (this.beat || 16)) * 0.08;
    // While the light is still being worked out the card has better things to do
    const wait = this.lightsReady ? Math.max(42, Math.min(220, (this.beat || 16) * 2.6)) : 260;
    if (now - (this.fireAt || 0) < wait || this.calm.matches || document.hidden) return false;
    const seen = this.store.state.furniture.some((f) => {
      if (!isFire(f) || f.options?.on === false || !this.furnitureObjects.get(f.id)?.obj.visible) return false;
      const at = new THREE.Vector3(f.x, (f.elevation || 0) + 0.5, f.y);
      if (at.distanceTo(this.camera.position) > (this.walkMode ? 8 : 16)) return false;
      const p = at.project(this.camera);
      return p.z < 1 && Math.abs(p.x) < 1.25 && Math.abs(p.y) < 1.4;
    });
    if (seen) this.fireAt = now;
    return seen;
  }

  /** The painted sky, made once per sun direction and time of day. */
  sky(evening) {
    const grey = { overcast: 1, cloudy: 0.6 }[this.real.state.settings.scenery?.sky] || 0;
    const key = `${grey}|${this.fine}|${quality.best}|${evening}|${this.sunDir.toArray().map((v) => v.toFixed(2))}`;
    if (this.skyKey !== key) {
      const canvas = paintSky(evening ? this.sunDir.clone().setY(0.03) : this.sunDir, evening, Math.min(quality.best && this.fine ? 6144 : this.fine ? 4096 : 2048, this.renderer.capabilities.maxTextureSize), grey);
      this.skyTex?.dispose();
      this.skyTex = canvas && new THREE.CanvasTexture(canvas);
      if (this.skyTex) { this.skyTex.mapping = THREE.EquirectangularReflectionMapping; this.skyTex.colorSpace = THREE.SRGBColorSpace; }
      this.skyKey = key;
    }
    return this.skyTex;
  }

  /** Rooms that can be seen from one: those an open way leads to. Null when that cannot be told. */
  roomsFrom(here) {
    if (!here || !this.solidWalls) return null;
    const seen = new Set([here.id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const { sides: [a, b], open } of [...this.doorControllers.map((d) => ({ sides: d.sides, open: d.targetOpen > 0 || d.currentOpen > 0.002 })), ...this.innerWindows]) {
        if (open && a && b && seen.has(a) !== seen.has(b)) { seen.add(a); seen.add(b); grew = true; }
      }
    }
    return seen;
  }

  /** Walking: leaves out the furniture of rooms no open door leads to, and the storeys no stairs in sight lead to. */
  cullRooms() {
    this.sight = [];
    if (!this.walkMode) return;
    // Stairs run through more than one room
    const roomsOf = (f) => [f, ...(isStairs(f) ? Object.values(endsOf(f)) : [])].map((p) => roomAt(this.rooms, p.x, p.y)).filter(Boolean);
    const only = (seen) => { for (const [id, { obj }] of this.furnitureObjects) { const f = this.store.getFurniture(id); const on = seen && f ? roomsOf(f) : []; obj.visible = !on.length || on.some((r) => seen.has(r.id)); } };
    const here = roomAt(this.rooms, this.camera.position.x, this.camera.position.z);
    const seen = this.roomsFrom(here);
    only(seen);
    const { index } = this.active;
    const reach = (list, k, here_, there) => {
      const s = this.storeys[index + k];
      for (const q of s?.houseRoot ? list : []) {
        const p = endsOf(q)[here_];
        const on = [q, p].map((o) => roomAt(this.rooms, o.x, o.y)).filter(Boolean);
        if (seen && on.length && !on.some((r) => seen.has(r.id))) continue;
        const { x, y } = endsOf(q)[there];
        this.within(s, () => { const r = roomAt(this.rooms, x, y); only(this.roomsFrom(r)); this.sight.push({ s, room: r?.id }); });
        break;
      }
    };
    if (this.hasAbove) reach(stairsOf(this.store.state), 1, 'bottom', 'top');
    reach(this.stairsDown, -1, 'top', 'bottom');
    this.invalidate();
  }

  setupPost() {
    // Contact shadows ground the furniture; phones skip them to stay smooth
    if (!this.fine) return;
    const size = new THREE.Vector2(2, 2);
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: window.devicePixelRatio >= 2 ? 2 : 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new GTAOPass(this.scene, this.camera, size.x, size.y);
    this.ao.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 16 });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 1.5, radius: 9, radiusExponent: 1.3, rings: 3, samples: 24 });
    this.ao.blendIntensity = 0.8;
    this.composer.addPass(this.ao);
    this.composer.addPass(new OutputPass());
  }

  bindEvents() {
    new ResizeObserver(() => this.resize()).observe(this.container);
    this.bindDesignPointer();

    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.renderer.domElement;
      this.onPointerLockChange(this.isLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.isLocked || this.store.state.mode !== '3d') return;
      // Browsers now and then report one wild jump of a locked mouse, which would fling the view round
      const far = Math.hypot(e.movementX, e.movementY);
      if (far > 180 && far > (this.mouseWas || 0) * 6) { this.mouseWas = far; return; }
      this.mouseWas = far;
      const sens = 0.0021;
      this.yaw -= e.movementX * sens;
      this.pitch -= e.movementY * sens;
      const limit = Math.PI * 0.46;
      this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
    });

    window.addEventListener('keydown', (e) => {
      if (this.store.state.mode !== '3d') return;
      if (isTypingTarget(e.target)) return;
      this.keys.add(e.code);

      if (e.code === 'KeyE' && this.store.state.cameraMode3D === 'walk') {
        this.interact();
      }
    });

    // The mouse is held by the view while walking, so any click acts on what the crosshair is on
    document.addEventListener('mousedown', (e) => { if (this.isLocked && e.button === 0) this.interact(); });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // A key let go while another window is in front is never reported
    window.addEventListener('blur', () => this.keys.clear());

    // Mobile touch-look (swipe) and tap-to-interact on the 3D canvas
    const dom = this.renderer.domElement;
    dom.addEventListener(
      'touchstart',
      (e) => {
        if (this.store.state.mode !== '3d' || this.store.state.cameraMode3D !== 'walk') return;
        if (this.lookTouchId !== null) return;
        const touch = e.changedTouches[0];
        if (!touch) return;
        this.lookTouchId = touch.identifier;
        this.lookTouchLast = { x: touch.clientX, y: touch.clientY };
        this.lookTouchStart = { x: touch.clientX, y: touch.clientY, time: performance.now() };
        this.lookTouchMoved = 0;
        e.preventDefault();
      },
      { passive: false }
    );

    dom.addEventListener(
      'touchmove',
      (e) => {
        if (this.lookTouchId === null) return;
        if (this.store.state.mode !== '3d' || this.store.state.cameraMode3D !== 'walk') return;
        for (const touch of e.changedTouches) {
          if (touch.identifier !== this.lookTouchId) continue;
          const dx = touch.clientX - this.lookTouchLast.x;
          const dy = touch.clientY - this.lookTouchLast.y;
          this.lookTouchLast = { x: touch.clientX, y: touch.clientY };
          this.lookTouchMoved += Math.hypot(dx, dy);

          const sens = 0.0048;
          this.yaw -= dx * sens;
          this.pitch -= dy * sens;
          const limit = Math.PI * 0.46;
          this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
          e.preventDefault();
          break;
        }
      },
      { passive: false }
    );

    const endLookTouch = (e) => {
      if (this.lookTouchId === null) return;
      for (const touch of e.changedTouches) {
        if (touch.identifier !== this.lookTouchId) continue;
        const elapsed = performance.now() - this.lookTouchStart.time;
        const moved = this.lookTouchMoved;
        this.lookTouchId = null;

        // Short tap without dragging -> interact with tapped door (or focused door)
        if (e.type === 'touchend' && elapsed < 320 && moved < 14) {
          this.handleTapInteract(touch.clientX, touch.clientY);
        }
        break;
      }
    };

    dom.addEventListener('touchend', endLookTouch, { passive: true });
    dom.addEventListener('touchcancel', endLookTouch, { passive: true });
  }

  setJoystickInput(x, y) {
    this.joystickInput.x = x;
    this.joystickInput.y = y;
  }

  handleTapInteract(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    // Straight at something, or else whatever the prompt is offering
    this.use(this.aimedAt(ndcX, ndcY, 3.8) || this.focused);
  }


  // ------------------------------------------------------------------ design mode: pick, drag, measure

  ray(e, far = Infinity) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    ray.far = far;
    return ray;
  }

  pick(e) {
    if (!this.houseRoot) return null;
    const visible = (o) => { for (let c = o; c; c = c.parent) if (!c.visible) return false; return true; };
    for (const hit of this.ray(e).intersectObject(this.houseRoot, true)) {
      if (!visible(hit.object)) continue;
      for (let c = hit.object; c && c !== this.houseRoot; c = c.parent) if (c.userData.entity) return { entity: c.userData.entity, point: hit.point, object: c };
    }
    return null;
  }

  bindDesignPointer() {
    const dom = this.renderer.domElement;
    let down = null;
    const active = () => this.store.state.mode === '3d' && this.store.state.cameraMode3D === 'orbit' && !this.showOutside;

    // Capture phase, so a drag that starts on furniture never reaches the orbit controls
    this.container.addEventListener('pointerdown', (e) => {
      if (!active() || e.target !== dom || e.button !== 0) return;
      if (down) { down = null; this.drag = null; this.orbit.enabled = true; return; }
      const hit = this.pick(e);
      down = { x: e.clientX, y: e.clientY, id: e.pointerId, t: performance.now(), hit, moved: false };
      // On touch, a first tap selects; only an already selected piece drags, so swiping still orbits
      const f = hit?.entity.type === 'furniture' && this.store.getFurniture(hit.entity.id);
      const sel = this.store.state.selected;
      if (f && (e.pointerType !== 'touch' || (sel?.type === 'furniture' && sel.id === f.id))) {
        this.orbit.enabled = false;
        const mount = mountOf(f);
        this.drag = {
          item: f, mount, started: false, dx: f.x - hit.point.x, dz: f.y - hit.point.z, dy: (f.elevation || 0) - hit.point.y,
          plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -hit.point.y),
        };
        dom.setPointerCapture(e.pointerId);
      }
    }, true);

    dom.addEventListener('dblclick', (e) => { const hit = active() && this.pick(e); if (hit?.entity.type === 'door' && this.canSwing(hit.entity.id)) { this.swingDoor(hit.entity.id); this.store.emit('selection'); } });
    dom.addEventListener('pointermove', (e) => {
      if (!active()) return;
      if (!down) {
        if (e.pointerType === 'mouse' && e.buttons === 0) {
          const h = this.pick(e);
          dom.style.cursor = h?.entity.type === 'furniture' ? 'grab' : '';
        }
        return;
      }
      if (e.pointerId !== down.id) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) down.moved = true;
      if (this.drag && down.moved) {
        if (!this.drag.started) {
          this.drag.started = true;
          this.store.pushHistory();
          this.select({ type: 'furniture', id: this.drag.item.id });
          dom.style.cursor = 'grabbing';
        }
        this.dragTo(e);
      }
    });

    const up = (e) => {
      if (!down || e.pointerId !== down.id) return;
      const d = down;
      down = null;
      const dragged = this.drag?.started;
      this.drag = null;
      dom.style.cursor = '';
      if (active()) this.orbit.enabled = true;
      if (dragged) { this.refreshColliders(); this.applyDaylight(); this.store.emit('geometry'); return; }
      if (e.type === 'pointerup' && active() && !d.moved && performance.now() - d.t < 500) {
        const tag = this.tagAt(e);
        this.select(tag ? { type: 'floor', id: tag } : d.hit ? this.faceOf(d.hit) : null);
      }
    };
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);
    dom.addEventListener('dblclick', (e) => {
      const h = active() && this.pick(e);
      const room = h && roomAt(this.rooms, h.point.x, h.point.z);
      if (room) this.setFocusRoom(this.focus?.id === room.id ? null : room.id);
    });
  }

  /** The room whose name, as drawn over the view, is under the pointer. */
  tagAt(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    if (this.store.state.selected?.type && this.store.state.selected.type !== 'floor') return null; // no names are shown then
    return (this.roomTags || []).filter((t) => Math.abs(t.x - x) < t.w && y > t.y - 16 && y < t.y + 34).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]?.id || null;
  }

  /** What was clicked; for a wall, also which side of it and where. */
  faceOf({ entity, point }) {
    const w = entity.type === 'wall' && this.store.getWall(entity.id);
    return w ? { ...entity, ...pointOnWall(w, point.x, point.z) } : { ...entity };
  }

  select(entity) {
    this.store.state.selected = entity;
    this.refreshOverlay();
    this.store.emit('selection');
  }

  /** A piece on its way in from the library follows the pointer, as if it had been picked up here. */
  dragIn(item, place) {
    const mount = mountOf(item);
    const y = mount === 'ceiling' ? item.elevation + item.height * 0.2 : 0;
    this.drag = { item, mount, place, started: true, dx: 0, dz: 0, dy: mount === 'wall' ? -item.height / 2 : 0, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -y) };
  }

  endDragIn() {
    this.drag = null;
    this.refreshColliders();
    this.applyDaylight();
    this.store.emit('geometry');
  }

  dragTo(e) {
    const { item, mount, plane, dx, dz, dy } = this.drag;
    const ray = this.ray(e);
    const { state } = this.store;
    if (mount === 'wall') {
      const hit = ray.intersectObjects(this.cutPieces.filter((p) => p.obj.isMesh && p.obj.name === 'Wall' && p.height > 1).map((p) => p.obj), false)[0];
      if (!hit) return;
      Object.assign(item, this.againstWall(item, hit.point.x, hit.point.z, hit.object.userData.cut.wallId));
      const maxH = this.bounds.maxWallH - item.height;
      item.elevation = Math.max(0, Math.min(Math.max(0, maxH), Math.round((hit.point.y + dy) * 100) / 100));
    } else {
      let p = ray.ray.intersectPlane(plane, new THREE.Vector3());
      if (mount === 'small') {
        const others = [...this.furnitureObjects].filter(([id, f]) => id !== item.id && f.obj.visible).map(([, f]) => f.obj);
        const hit = ray.intersectObjects([...others, ...this.houseRoot.getObjectByName('Floor').children], true).find((h) => h.face && h.face.normal.y > 0.8);
        if (!hit) return;
        p = hit.point;
        item.elevation = this.surfaceBelow(item, p.x, p.z);
        item.x = p.x; item.y = p.z;
      } else {
        if (!p || Math.hypot(p.x - this.bounds.cx, p.z - this.bounds.cz) > 40) return;
        const pos = { ...item, x: p.x + dx, y: p.z + dz };
        // Straight from the library, a sofa or cabinet turns its back to the wall it is held near
        if (this.drag.place === 'wall' && mount === 'floor' && !e.altKey) {
          const a = this.againstWall(item, p.x, p.z);
          if (a.rotation !== undefined) {
            item.rotation = a.rotation;
            if (Math.hypot(a.x - p.x, a.y - p.z) < 0.45) Object.assign(pos, a);
          }
        }
        const s = e.altKey || isFlat(item) || mount === 'ceiling' ? pos : snapItem(pos, state);
        item.x = Math.round(s.x * 1000) / 1000;
        item.y = Math.round(s.y * 1000) / 1000;
      }
    }
    const f = this.furnitureObjects.get(item.id);
    if (f) { placeFurniture(f.obj, item); f.obj.visible = true; }
    this.changed();
    this.store.emit('move');
  }

  /** Direction from a piece to the pointer, as the rotation in degrees that would face it there. */
  angleAt(e, item) {
    const p = this.ray(e).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(item.elevation || 0)), new THREE.Vector3());
    return p ? THREE.MathUtils.radToDeg(Math.atan2(-(p.x - item.x), p.z - item.y)) : null;
  }

  /** Shows a piece where the store now has it, without the rebuild that follows when the change is done. */
  showItem(item) {
    const f = this.furnitureObjects.get(item.id);
    if (f) placeFurniture(f.obj, item);
    this.changed();
  }

  /** Top of whatever stands under a point (0 for the floor). */
  surfaceBelow(item, x, z) {
    let top = 0;
    for (const o of this.store.state.furniture) {
      if (o.id === item.id || isFlat(o) || ['wall', 'ceiling', 'small'].includes(mountOf(o)) || o.height > 1.3) continue;
      if (pointInPolygon(x, z, corners(o))) top = Math.max(top, (o.elevation || 0) + o.height);
    }
    return top;
  }

  /** Position and rotation that hang an item on a wall face, facing the room under (x, z). */
  againstWall(item, x, z, wallId) {
    let best = null;
    for (const r of this.focus ? [this.focus] : this.rooms) for (const s of r.edges) {
      if (wallId && s.wallId !== wallId) continue;
      const w = this.store.getWall(s.wallId);
      if (!w) continue;
      const half = (w.thickness || 0.18) / 2;
      const off = (x - s.mx) * s.nx + (z - s.my) * s.ny;
      const along = (x - s.mx) * -s.ny + (z - s.my) * s.nx;
      const d = Math.abs(off + half) + Math.max(0, Math.abs(along) - (s.u1 - s.u0) / 2) * 3;
      if (!best || d < best.d) best = { d, s, half, along };
    }
    if (!best) return {};
    const { s, half } = best;
    const lim = Math.max(0, (s.u1 - s.u0) / 2 - item.width / 2 - 0.05);
    const a = Math.max(-lim, Math.min(lim, best.along));
    const o = half + item.depth / 2 + 0.001;
    return { x: s.mx - s.ny * a - s.nx * o, y: s.my + s.nx * a - s.ny * o, rotation: Math.atan2(s.nx, -s.ny) };
  }

  // ------------------------------------------------------------------ building

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    // On a phone, a panel opening shortens the view: keep the room the size it was instead of shrinking it with the view
    const was = this.viewH;
    this.viewH = h;
    if (was && was !== h && w < 900 && this.store.state.mode === '3d' && this.store.state.cameraMode3D === 'orbit' && w === this.viewW) {
      const k = Math.max(0.5, Math.min(2, h / was));
      const { orbit } = this;
      const scale = (pos, target) => { const v = pos.clone().sub(target); v.setLength(Math.max(orbit.minDistance, Math.min(orbit.maxDistance, v.length() * k))); return target.clone().add(v); };
      this.camera.position.copy(scale(this.camera.position, orbit.target));
      if (this.fly) { this.fly.p1 = scale(this.fly.p1, this.fly.t1); this.fly.p0 = this.camera.position.clone(); this.fly.t0 = orbit.target.clone(); }
    }
    this.viewW = w;
    this.camera.aspect = w / h;
    this.setFov();
    this.renderer.setPixelRatio(this.ratio(this.settled));
    this.renderer.setSize(w, h);
    if (this.composer) {
      const q = this.ratio(true);
      this.composer.setPixelRatio(q);
      this.composer.setSize(w, h);
      // Contact shadows are soft, so they need no more than one sample per CSS pixel
      this.ao.setSize(Math.round(w * Math.min(q, 1)), Math.round(h * Math.min(q, 1)));
    }
    this.overlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.invalidate();
  }

  /** Screen density. Walking keeps one density whether you move or stand, so nothing goes soft on the way. */
  ratio(still) {
    const full = quality.density;
    if (quality.best) return full;
    if (this.store.state.cameraMode3D === 'walk') return Math.max(Math.min(1, full), full * this.pace.factor);
    return still ? (this.pace.factor > 0.6 ? full : Math.min(full, 1.25)) : Math.min(full, 1.5) * this.pace.factor;
  }

  setFov() {
    const a = this.camera.aspect;
    if (this.store.state.cameraMode3D !== 'walk') this.camera.fov = 36;
    else if (a < 0.85) this.camera.fov = Math.min(92, Math.max(68, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(58) / 2) / Math.max(0.42, a)))));
    else this.camera.fov = 66;
    this.camera.updateProjectionMatrix();
  }

  /** What a storey is built from: when this is the same, it stands as it is. */
  keysOf(floors) {
    const { units, evening, pixelsPerMeter, outside, outlook, look, saved, kind, floor, views, shots, cover, scenery, from, ownDoors, ...set } = this.real.state.settings;
    if (hasOutside(this.real.state)) set.front = look?.doorColor || 'plain'; // the front door is part of the storey
    const { thumbs, ...photos } = this.real.state.roomPhotos;
    const steps = (l) => stairsOf(l).map((f) => [f.x, f.y, f.width, f.depth, f.height, f.rotation, f.options, f.slots]);
    return floors.map((l, i) => JSON.stringify([steps(floors[i - 1]), floors[i + 1] ? steps(l) : 0, l.walls, l.doors, l.windows, l.roomMeta.map(({ name, light: on, ...m }) => m), set, photos]));
  }

  /** Brings all storeys in line with the plan. Only what changed is built; the others and their light stay. */
  rebuildHouse({ preserveOrbit = false } = {}) {
    const { state } = this.real;
    const floors = this.real.floors();
    const keys = this.keysOf(floors);
    const [was, first] = [this.active, !this.active.houseRoot];
    const before = this.storeys;
    this.storeys = floors.map((l, i) => Object.assign(before.find((s) => s.id === l.id) || newStorey(l.id), { index: i }));
    // Each floor lies as high above the one below as the stairs between them say
    this.storeys.forEach((s, i) => { const low = floors[i - 1]; s.y = i ? this.storeys[i - 1].y + (stairsOf(low)[0]?.height || Math.max(2, ...low.walls.map((w) => w.height || 0)) + SLAB) : 0; });
    this.active = this.storeys[floors.length > 1 || state.levels.length ? state.level : 0];
    this.enter(this.active);
    for (const s of before) if (!this.storeys.includes(s)) this.dropStorey(s);
    const built = this.storeys.filter((s, i) => s.key !== keys[i]);
    for (const s of built) this.within(s, () => { s.key = keys[s.index]; this.buildShell(); });
    for (const s of this.storeys) this.within(s, () => {
      const goods = JSON.stringify([this.store.state.furniture, this.store.state.roomMeta], brief);
      if (s.goods !== goods || built.includes(s)) { s.goods = goods; this.syncFurniture(); }
      if (built.includes(s)) this.measureOpenings();
    });
    if (state.focusRoom && !this.focus) {
      // Wall edits change room ids; stay with the room that now covers the old centre
      const at = String(state.focusRoom).split('@')[1]?.split(',').map(Number);
      state.focusRoom = (at && roomAt(this.rooms, at[0], at[1])?.id) || null;
    }
    const spans = this.storeys.map((s) => s.bounds);
    this.span = { minX: Math.min(...spans.map((b) => b.minX)), maxX: Math.max(...spans.map((b) => b.maxX)), minZ: Math.min(...spans.map((b) => b.minZ)), maxZ: Math.max(...spans.map((b) => b.maxZ)) };

    const garden = hasOutside(state);
    const gardenKey = garden ? JSON.stringify([floors.map((l) => [l.walls, l.doors, l.windows, l.name, stairsOf(l).map((q) => [q.x, q.y, q.width, q.depth, q.rotation, q.options])]), state.settings.outside, state.settings.look, state.settings.attic, state.settings.raise, state.settings.kind, state.settings.floor, state.settings.scenery]) : '';
    const replant = gardenKey !== this.gardenKey;
    if (built.length || replant) this.placeSun();
    if (replant) {
      this.gardenKey = gardenKey;
      if (this.outside) { this.scene.remove(this.outside.group); this.outside.group.traverse((o) => o.geometry?.dispose()); this.outside = null; }
      if (garden) { this.outside = buildOutside({ ...state, levels: floors }, this.walkSun, this.storeys.map((s) => s.y)); this.scene.add(this.outside.group); }
      if (!garden && this.showOutside) { this.showOutside = false; this.onOutside(false); }
      this.each(() => { this.measureOpenings(); this.placeShafts(); });
      this.aimSun();
    }
    if (built.length) this.stood = null;
    this.hangView();
    if (built.length || replant || first) this.warm();

    const moved = this.active !== was;
    this.here = undefined;
    this.onRooms(this.rooms);
    if (moved && !built.length && preserveOrbit) {
      this.show(this.active);
      if (this.walkMode && !this.walking) this.applyCameraMode('walk', true);
      else if (this.walkMode && this.stepped !== this.active) { this.stood = null; this.applyCameraMode('walk', true); } else if (!this.walkMode) this.frame('corner');
      this.stepped = null;
      return;
    }
    if (this.stepped === this.active && !built.length && !replant) { this.stepped = null; this.updateVisibility(); return; } // you walked here, and it stood ready
    this.stepped = null;
    this.applyDaylight();
    if (this.walkMode) this.each(() => this.updateCutaway(true));
    if (preserveOrbit && !moved && !this.walkMode) { this.updateVisibility(); this.updateCutaway(true); } else if (preserveOrbit && !moved && this.walking) { this.updateVisibility(); this.stayInside(); } else this.applyCameraMode(state.cameraMode3D, true, false);
    this.changed();
  }

  dropStorey(s) {
    if (this.tracing === s) this.tracing = null;
    this.within(s, () => this.tracer.drop());
    if (s.houseRoot) this.scene.remove(s.houseRoot);
    s.houseRoot?.traverse((o) => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); });
    for (const { shot } of s.shots.values()) shot.dispose();
    s.light.solid?.dispose();
  }

  /** Hands every finish to the graphics card ahead of time, so nothing stalls when a room first comes into view. */
  async warm() {
    const turn = this.warming = (this.warming || 0) + 1;
    this.sent ??= new WeakSet();
    const list = new Set();
    this.scene.traverse((o) => { for (const m of [o.material].flat()) if (m) for (const k of ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'aoMap', 'emissiveMap', 'alphaMap', 'metalnessMap']) { const t = m[k]; if (t?.image && t.version > 0 && !t.isRenderTargetTexture && !this.sent.has(t)) list.add(t); } });
    let [n, at] = [0, performance.now()];
    for (const t of list) {
      if (turn !== this.warming) return;
      this.sent.add(t);
      this.renderer.initTexture(t);
      n++;
      if (performance.now() - at > 9) { this.onLoad('Loading surfaces', n / (list.size + 1)); await new Promise((r) => requestAnimationFrame(r)); at = performance.now(); }
    }
    if (turn !== this.warming) return;
    // A material is built anew for another number of lamps, another size of reflection and for drawing into a mirror.
    // All of these are made ready now, so neither a new storey nor its finished light or reflections stall a step
    // What is in view comes first, then one after the other, so the picture never waits for what is not needed yet.
    const { scene, camera, renderer } = this;
    this.compiling = performance.now() + 30000; // never waited for longer than this
    const size = this.shotSize();
    if (this.blank?.size !== size) {
      this.blank?.shot.dispose();
      const cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
      this.pmrem ??= new THREE.PMREMGenerator(renderer);
      this.blank = { size, shot: this.pmrem.fromCubemap(cube.texture) };
      cube.dispose();
    }
    const ready = (lit, look, target) => {
      const env = scene.environment;
      const lamps = lit && !this.lights.length ? Array.from({ length: 7 }, () => new THREE.PointLight(0x000000, 0, 1, 1.8)) : [];
      for (const l of lamps) scene.add(l);
      for (const l of this.lights) l.visible = lit;
      scene.environment = look;
      renderer.setRenderTarget(target);
      const done = renderer.compileAsync(scene, camera).catch(() => {});
      renderer.setRenderTarget(null);
      scene.environment = env;
      for (const l of this.lights) l.visible = true;
      for (const l of lamps) scene.remove(l);
      // A finish thrown away meanwhile is never reported ready
      return Promise.race([done, new Promise((r) => setTimeout(r, 6000))]);
    };
    await ready(this.lights.length > 0, scene.environment, null);
    if (turn === this.warming && !this.told) this.onLoad(null);
    const shot = this.blank.shot.texture;
    for (const [lit, look, target] of [[true, this.studio, null], [false, this.studio, null], [false, shot, null], [false, shot, this.dot], [false, this.studio, this.dot], [true, this.studio, this.dot]]) {
      if (turn !== this.warming) return;
      await ready(lit, look, target);
    }
    if (turn === this.warming) { this.compiling = 0; this.changed(); }
  }

  /** Walls, floors, ceilings and doors of the storey worked on. */
  buildShell() {
    if (this.houseRoot) {
      this.scene.remove(this.houseRoot);
      this.houseRoot.traverse((o) => { if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose(); });
    }
    const built = buildHouse3D(this.store.state, { furniture: false });
    this.houseRoot = built.root;
    this.ceilingGroup = built.ceilingGroup;
    this.wells = built.wells;
    this.attic = built.attic;
    const { levels, level } = this.store.state;
    this.stairsDown = stairsOf(levels[level - 1]);
    this.hasAbove = Boolean(levels[level + 1]);
    this.wallColliders = built.colliders;
    this.doorControllers = built.doorControllers;
    for (const d of this.doorControllers) if (this.openDoors.get(d.id) && d.style !== 'passage') { d.isOpen = true; d.targetOpen = d.currentOpen = 1; d.applyProgress(1); }
    this.bounds = built.bounds;
    this.rooms = built.rooms;
    this.lightFor = null;
    this.houseRoot.visible = this.S === this.active;
    this.scene.add(this.houseRoot);
    for (const { shot } of this.shots.values()) shot.dispose();
    this.shots.clear();
    this.cutPieces = [];
    this.houseRoot.traverse((o) => {
      const cut = o.userData.cut;
      if (!cut) return;
      const sides = [];
      for (const r of this.rooms) for (const s of r.edges) if (s.wallId === cut.wallId && cut.u >= s.u0 - 0.02 && cut.u <= s.u1 + 0.02) sides.push({ room: r.id, ...s });
      if (!sides.length) {
        const p = o.getWorldPosition(new THREE.Vector3());
        const r = roomAt(this.rooms, p.x, p.z);
        if (r) sides.push({ room: r.id, inside: true });
      }
      this.cutPieces.push({ obj: o, cut, sides, height: this.bounds.maxWallH + 1 });
    });

    this.furnitureGroup = new THREE.Group();
    this.furnitureGroup.name = 'Furniture';
    this.houseRoot.add(this.furnitureGroup);
    for (const { obj } of this.furnitureObjects.values()) this.furnitureGroup.add(obj);

  }

  /** The garden, while the storey in view opens onto it. */
  get yard() { return (this.looksOut && this.active.index === this.outside?.ground && this.S === this.active && this.outside.yard) || null; }

  /** The height you stand at away from the stairs: 0 indoors and on a balcony, less in the garden of a raised house. Null where nobody can stand. */
  footing(x, z) {
    if (isIndoors(this.rooms, x, z)) return 0;
    for (const d of (this.looksOut && this.outside?.decks[this.S.index]) || []) { const h = d.at(x, z); if (h !== null) return h; }
    return this.yard?.contains(x, z) ? this.yard.height(x, z) : null;
  }

  /** An outer door that has nothing to stand on behind it. */
  leadsNowhere(d) { return d.entrance && !this.yard && !(this.looksOut && this.outside?.decks[this.S.index]?.some((q) => q.id === d.id)); }

  /** Looks at the house from outside: in the 3D view all of it with its roof, walking from the garden. */
  setOutside(on) {
    if (!this.outside) return;
    if (this.store.state.cameraMode3D === 'walk') { if (on && this.yard) { this.standAt(this.yard.stand); this.invalidate(); } return; }
    if (this.showOutside === on) return;
    this.showOutside = on;
    if (on) { this.store.state.focusRoom = null; this.store.state.selected = null; }
    this.aimSun();
    this.updateVisibility();
    this.applyDaylight();
    this.frame('corner');
    this.updateCutaway(true);
    this.refreshOverlay();
    this.onOutside(on);
  }

  /** Where daylight enters, and which rooms can be seen from which. */
  measureOpenings() {
    const { walls, windows } = this.store.state;
    this.openings = [];
    this.innerWindows = [];
    this.solidWalls = walls.every((w) => (w.height || this.bounds.maxWallH) >= this.bounds.maxWallH - 0.05);
    for (const w of windows) {
      const wall = this.store.getWall(w.wallId);
      if (!wall) continue;
      const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) || 1;
      const [ux, uy] = [(wall.x2 - wall.x1) / len, (wall.y2 - wall.y1) / len];
      const at = { x: wall.x1 + ux * len * w.t, z: wall.y1 + uy * len * w.t };
      const [a, b] = sidesOf(this.rooms, at.x, at.z, -uy, ux, (wall.thickness || 0.18) / 2 + 0.2);
      if (a && b) { this.innerWindows.push({ sides: [a.id, b.id], open: true }); continue; }
      if (!a && !b) continue;
      const s = a ? -1 : 1; // the outward normal points away from the room
      const h = w.height || 1.35;
      this.openings.push({ ...at, y: (w.sillHeight ?? 0.9) + h / 2, nx: -uy * s, ny: ux * s, area: w.width * h, w: w.width, h, room: (a || b).id });
    }
    // The front door lets light in while it stands open
    if (this.outside?.yard && this.S.index === this.outside.ground) for (const d of this.doorControllers) {
      if (!d.entrance || !d.targetOpen) continue;
      const { x1, z1, x2, z2 } = d.collider;
      const l = Math.hypot(x2 - x1, z2 - z1) || 1;
      const room = d.sides.find(Boolean);
      const s = d.sides[0] ? -1 : 1;
      this.openings.push({ x: (x1 + x2) / 2, z: (z1 + z2) / 2, y: 1.02, nx: (-(z2 - z1) / l) * s, ny: ((x2 - x1) / l) * s, area: l * 2.04, w: Math.min(l, 0.9), h: 2.04, room, door: true });
    }
  }

  /** Brings furniture meshes in line with the store, rebuilding only pieces whose shape changed. */
  syncFurniture() {
    if (!this.furnitureGroup) return;
    const { S: s } = this;
    const live = new Set();
    const shape = [];
    const lamps = [];
    for (const item of this.store.state.furniture) {
      live.add(item.id);
      const key = JSON.stringify([item.model, item.glb, item.specId, item.width, item.depth, item.height, item.options, item.slots, item.textureUrl?.length]);
      const { on, warmth, ...fixed } = item.options || {};
      shape.push([item.model, item.glb, item.specId, item.width, item.depth, item.height, fixed, item.slots, item.textureUrl?.length, item.x, item.y, item.rotation, item.elevation]);
      if (isLamp(item)) lamps.push([on, warmth]);
      let f = this.furnitureObjects.get(item.id);
      if (!f || f.key !== key) {
        if (f) this.furnitureGroup.remove(f.obj);
        const obj = buildFurniture(item, (err) => { if (err) this.onModelError(item, err); this.within(s, () => this.relight()); this.changed(); });
        obj.userData.entity = { type: 'furniture', id: item.id };
        this.furnitureGroup.add(obj);
        f = { obj, key };
        this.furnitureObjects.set(item.id, f);
      }
      placeFurniture(f.obj, item);
    }
    for (const [id, f] of this.furnitureObjects) if (!live.has(id)) { this.furnitureGroup.remove(f.obj); this.furnitureObjects.delete(id); }
    this.refreshColliders();
    this.fixtures = [];
    for (const f of this.store.state.furniture) {
      const kind = isLamp(f) ? 'lamp' : ['toilet', 'skirted-toilet', 'wall-toilet'].includes(f.model) ? 'toilet' : null;
      const obj = kind && this.furnitureObjects.get(f.id)?.obj;
      if (obj) this.fixtures.push({ kind, id: f.id, x: f.x, z: f.y, box: new THREE.Box3().setFromObject(obj).expandByScalar(0.06) });
    }
    this.placeCeilingLights().forEach((l, i) => {
      this.fixtures.push({ kind: 'lamp', room: l.room, id: `ceiling ${l.room.id}`, x: l.x, z: l.z, box: new THREE.Box3().setFromObject(this.discs[i]).expandByScalar(0.1) });
      lamps.push([l.on, l.x, l.z]);
    });
    // Light is traced again only for what changes it, and a switched lamp leaves the shapes as they are
    const [was, wasLit] = this.lightFor || [];
    this.lightFor = [JSON.stringify(shape), JSON.stringify(lamps)];
    if (was !== this.lightFor[0]) this.relight();
    else if (wasLit !== this.lightFor[1]) { this.relamp(); if (s === this.active) this.applyDaylight(false); }
    if (s === this.active) this.updateVisibility();
    if (was === this.lightFor[0]) this.invalidate(); else this.changed();
  }

  refreshColliders() { this.furnitureColliderList = this.store.state.furniture.flatMap(furnitureColliders); }

  /** The pictures of the view, behind everything. */
  hangView() {
    const { views, evening, kind } = this.real.state.settings;
    const key = JSON.stringify([views || [], kind]);
    if (key === this.viewKey) return false;
    this.viewKey = key;
    if (this.exterior) { this.scene.remove(this.exterior); this.exterior.userData.drop(); }
    this.exterior = hangViews(views, this.renderer, kind === 'apartment' ? 28 : 12, () => { this.each(() => { this.S.lit++; }); this.changed(); }); // reflections show it too
    if (this.exterior) { this.exterior.userData.evening(Boolean(evening)); this.scene.add(this.exterior); }
    return true;
  }

  // ------------------------------------------------------------------ camera, cutaway

  setFocusRoom(id) {
    this.store.state.focusRoom = id;
    if (this.showOutside) { this.showOutside = false; this.aimSun(); this.applyDaylight(); this.onOutside(false); }
    const sel = this.store.state.selected;
    const item = sel?.type === 'furniture' && this.store.getFurniture(sel.id);
    if (!item || (this.focus && !pointInPolygon(item.x, item.y, this.focus.outer))) this.store.state.selected = null;
    this.updateVisibility();
    this.frame();
    this.onRooms(this.rooms);
    this.store.emit('selection');
  }

  updateVisibility() {
    if (!this.houseRoot) return;
    const walk = this.store.state.cameraMode3D === 'walk';
    const room = walk ? null : this.focus;
    for (const m of this.houseRoot.getObjectByName('Floor').children) m.visible = !room || m.userData.roomId === room.id;
    for (const [id, { obj }] of this.furnitureObjects) {
      const f = this.store.getFurniture(id);
      obj.visible = !room || (f && pointInPolygon(f.x, f.y, room.outer));
    }
    const lid = (walk || this.showOutside) && this.real.state.settings.showCeiling;
    for (const s of this.storeys) if (s.ceilingGroup) s.ceilingGroup.visible = lid;
    this.S.wellBelow = !this.showOutside && (walk || !room || this.stairsDown.some((s) => pointInPolygon(s.x, s.y, room.outer)));
    if (this.exterior) this.exterior.visible = walk && this.looksOut;
    this.cullRooms();
    if (walk) for (const { s } of this.sight) this.within(s, () => { for (const m of this.houseRoot.getObjectByName('Floor').children) m.visible = true; });
    this.stage(this.active);
    this.changed();
  }

  /** Lowers walls that stand between the camera and the room. Returns true while still moving. */
  updateCutaway(instant = false) {
    const walk = this.store.state.cameraMode3D === 'walk' || this.showOutside; // nothing is cut away
    const room = walk ? null : this.focus;
    const full = this.bounds.maxWallH + 1;
    const c = this.camera.position;
    let moving = false;
    let altered = false;
    for (const p of this.cutPieces) {
      const was = p.height;
      const mine = room ? p.sides.filter((s) => s.room === room.id) : p.sides;
      const shown = !room || mine.length > 0;
      let target = full;
      if (!walk && this.wallMode === 'low') target = 1.05;
      else if (!walk && this.wallMode === 'auto' && mine.length === 1 && !mine[0].inside) {
        const s = mine[0];
        if ((c.x - s.mx) * s.nx + (c.z - s.my) * s.ny > 0.05) target = STUB;
      }
      if (instant) p.height = target;
      else if (Math.abs(p.height - target) > 0.01) { p.height += (target - p.height) * 0.24; moving = true; } else p.height = target;
      if (p.height !== was) altered = true;
      const { y1, y2, opening } = p.cut;
      if (opening) p.obj.visible = shown && p.height > 2.2;
      else {
        const top = Math.min(y2, p.height);
        p.obj.visible = shown && top - y1 > 0.004;
        const k = Math.max(0.001, (top - y1) / (y2 - y1));
        p.obj.scale.y = k;
        p.obj.position.y = y1 + ((y2 - y1) * k) / 2;
      }
    }
    // Pictures and wall shelves vanish with the wall they hang on
    if (!walk) for (const [id, { obj }] of this.furnitureObjects) {
      const f = this.store.getFurniture(id);
      if (!f || mountOf(f) !== 'wall' || (room && !pointInPolygon(f.x, f.y, room.outer))) continue;
      const facing = (c.x - f.x) * -Math.sin(f.rotation || 0) + (c.z - f.y) * Math.cos(f.rotation || 0) > 0;
      obj.visible = this.wallMode !== 'auto' || facing;
    }
    // Shadows follow once the walls have stopped, not on every step
    if (altered && !moving) this.changed();
    if (moving) this.invalidate();
    return moving;
  }

  /** Frames the focused room or the whole home. view: 'corner' | 'top' */
  frame(view = 'corner', animate = true) {
    const r = this.focus;
    const b = r ? { minX: r.bounds.minX, maxX: r.bounds.maxX, minZ: r.bounds.minY, maxZ: r.bounds.maxY } : this.bounds;
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const roof = this.showOutside ? this.outside.top - this.active.y : 0;
    const target = new THREE.Vector3((b.minX + b.maxX) / 2, view === 'top' ? 0 : roof ? roof * 0.42 : 0.75, (b.minZ + b.maxZ) / 2);
    const v = THREE.MathUtils.degToRad(this.camera.fov / 2);
    let pos;
    if (view === 'top') {
      const dist = Math.max((d / 2 + 0.9) / Math.tan(v), (w / 2 + 0.9) / (Math.tan(v) * this.camera.aspect)) + this.bounds.maxWallH * 0.7;
      pos = target.clone().add(new THREE.Vector3(0, dist, dist * 0.002));
    } else {
      // Step back until every corner of the room fits
      const dir = new THREE.Vector3(0.62, roof ? 0.34 : r ? 0.62 : 0.85, 0.9).normalize();
      if (roof && this.yard) { const { nx, nz } = this.yard.door; const [x, z] = [0.62 * nz + 0.9 * nx, 0.9 * nz - 0.62 * nx]; dir.x = x / 1.14; dir.z = z / 1.14; dir.normalize(); } // from the street
      const cam = this.camera.clone();
      let dist = 3;
      for (; dist < 55; dist *= 1.05) {
        cam.position.copy(target).addScaledVector(dir, dist);
        cam.lookAt(target);
        cam.updateMatrixWorld();
        const fits = [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]].every(([x, z], i) => [0, i === 2 ? 0 : roof || this.bounds.maxWallH].every((y) => { const q = new THREE.Vector3(x, y, z).project(cam); return Math.abs(q.x) < 0.88 && Math.abs(q.y) < 0.84; }));
        if (fits) break;
      }
      if (roof && isApartment(this.real.state)) dist = Math.min(50, dist * 1.5); // some of the building around it
      pos = target.clone().addScaledVector(dir, dist);
    }
    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.fly = { t: 0, p0: this.camera.position.clone(), t0: this.orbit.target.clone(), p1: pos, t1: target };
    else { this.fly = null; this.camera.position.copy(pos); this.orbit.target.copy(target); this.orbit.update(); this.updateCutaway(true); }
    this.invalidate();
  }

  zoomBy(f) {
    const v = this.camera.position.clone().sub(this.orbit.target);
    v.setLength(Math.max(this.orbit.minDistance, Math.min(this.orbit.maxDistance, v.length() / f)));
    this.camera.position.copy(this.orbit.target).add(v);
    this.invalidate();
  }

  applyCameraMode(mode, resetPosition = false, animate = false) {
    // One camera serves both views, so where you stood is kept for when you walk again
    if (this.walking && mode === 'orbit') this.stood = { x: this.camera.position.x, z: this.camera.position.z, feet: this.feet, yaw: this.yaw, pitch: this.pitch, outside: this.outdoors, on: this.active.id };
    if (mode === 'walk' && this.showOutside) { this.showOutside = false; this.onOutside(false); }
    this.pace = this.freshPace();
    this.setFov();
    this.aimSun();
    this.each(() => this.placeShafts());
    this.updateVisibility();
    if (mode === 'orbit') {
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      this.orbit.enabled = true;
      this.walking = false;
      this.frame('corner', animate);
      this.onDoorPrompt(null);
    } else {
      this.orbit.enabled = false;
      this.fly = null;
      this.each(() => this.updateCutaway(true));
      const r = this.focus;
      const { x, y } = this.store.state.spawn;
      const back = (!r && !resetPosition ? (this.walking ? { x: this.camera.position.x, z: this.camera.position.z, feet: this.feet, yaw: this.yaw, pitch: this.pitch, outside: this.outdoors } : this.stood?.on === this.active.id ? this.stood : null) : null);
      if (back) this.standAt(back);
      else if (r && !pointInPolygon(x, y, r.poly)) this.enterRoom(r);
      else this.resetToSpawn();
      if (!(back?.outside && this.outdoors)) this.stayInside();
      this.walking = true;
    }
    this.applyDaylight();
    this.here = undefined;
    this.invalidate();
  }

  standAt({ x, z, feet = 0, yaw, pitch }) {
    this.setFov();
    this.feet = this.lift = feet;
    this.camera.position.set(x, feet + this.eyesAt(x, z), z);
    this.yaw = yaw;
    this.pitch = pitch;
    this.updateFirstPersonCameraRotation();
  }

  /** Eye height above your feet: under a sloped ceiling you stoop. */
  eyesAt(x, z) {
    if (!this.attic || this.outdoors) return this.eyeHeight;
    const low = Math.min(...[[0, 0], [0.16, 0], [-0.16, 0], [0, 0.16], [0, -0.16]].map(([a, b]) => this.attic.at(x + a, z + b)));
    return Math.max(0.7, Math.min(this.eyeHeight, low - Math.min(0, this.feet) - 0.14));
  }

  /** Standing in the garden rather than in a room. */
  get outdoors() { const { x, z } = this.camera.position; return Boolean(this.yard?.contains(x, z)) && !isIndoors(this.rooms, x, z); }

  /** Whatever led here, nobody starts outside, in a wall or in a cupboard: they are moved into the nearest free room. */
  stayInside() {
    if (!this.rooms.length) return;
    const { x, z } = this.camera.position;
    if (this.onStairs(x, z)) return;
    if (this.vel) return; // on your way through a doorway: the walls see to the rest
    const q = this.resolveCollisions(x, z);
    if (this.rooms.some((r) => pointInPolygon(x, z, r.poly)) && Math.hypot(q.x - x, q.z - z) < 0.01) return;
    if (this.rooms.some((r) => pointInPolygon(q.x, q.z, r.poly)) && Math.hypot(q.x - x, q.z - z) < 0.5) {
      const again = this.resolveCollisions(q.x, q.z);
      if (Math.hypot(again.x - q.x, again.z - q.z) < 0.02) { this.standAt({ ...q, yaw: this.yaw, pitch: this.pitch }); return; }
    }
    this.enterRoom(roomAt(this.rooms, x, z) || [...this.rooms].sort((a, b) => b.area - a.area)[0]);
  }

  /** Height of the ground at a point: the floor, or stairs up from here or down to the storey below. Null off the stairs. */
  onStairs(x, z) {
    // Where one flight lies above another, the one nearest to your feet
    let best = null;
    const near = (q) => { if (!best || Math.abs(q.h - this.feet) < Math.abs(best.h - this.feet)) best = q; };
    for (const s of this.stairsDown || []) { const h = heightAt(s, x, z); if (h !== null && !(this.feet > -1.2 && tucked(s, x, z))) near({ h: h - s.height, s, down: true }); }
    for (const s of stairsOf(this.store.state)) { const h = heightAt(s, x, z); if (h !== null && !(this.feet < 0.9 && beneath(s, x, z))) near({ h: this.hasAbove || h < 1 ? h : 99, s }); }
    return best;
  }

  /** Stand near one end of a room, looking down its length. */
  enterRoom(r) {
    this.setFov();
    this.feet = this.lift = 0;
    const blocked = (x, y) => { if (this.onStairs(x, y)) return true; const q = this.resolveCollisions(x, y); return Math.hypot(q.x - x, q.z - y) > 0.01 || !pointInPolygon(x, y, r.poly); };
    const long = r.width >= r.depth;
    let best = { x: r.center.x, y: r.center.y, s: -1 };
    for (let x = r.bounds.minX + 0.35; x < r.bounds.maxX; x += 0.2) for (let y = r.bounds.minY + 0.35; y < r.bounds.maxY; y += 0.2) {
      if (blocked(x, y)) continue;
      const s = Math.hypot(x - r.center.x, y - r.center.y) + (long ? Math.abs(x - r.center.x) : Math.abs(y - r.center.y)) * 0.5;
      if (s > best.s) best = { x, y, s };
    }
    this.camera.position.set(best.x, this.eyesAt(best.x, best.y), best.y);
    this.yaw = Math.atan2(best.x - r.center.x, best.y - r.center.y);
    this.pitch = -0.1;
    this.updateFirstPersonCameraRotation();
  }

  resetToSpawn() {
    const { spawn } = this.store.state;
    this.setFov();
    if (this.rooms.length && !isIndoors(this.rooms, spawn.x, spawn.y)) { this.enterRoom([...this.rooms].sort((a, b) => b.area - a.area)[0]); return; }
    this.feet = this.lift = 0;
    this.camera.position.set(spawn.x, this.eyesAt(spawn.x, spawn.y), spawn.y);
    // 2D angle 0 = +X, Three.js yaw 0 = -Z, so convert cleanly:
    this.yaw = -(spawn.angle || 0) - Math.PI / 2;
    this.pitch = 0;
    this.updateFirstPersonCameraRotation();
  }

  requestPointerLock() {
    if (this.store.state.cameraMode3D !== 'walk') return;
    if (this.renderer.domElement.requestPointerLock) {
      this.renderer.domElement.requestPointerLock();
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.start();
    this.resize();
    this.loop();
  }

  stop() {
    this.running = false;
    if (this.visit) this.endVisit();
    this.keys.clear();
    this.joystickInput.x = 0;
    this.joystickInput.y = 0;
    this.lookTouchId = null;
    this.exitPointerLock();
  }

  loop(at = performance.now()) {
    if (!this.running) return;
    requestAnimationFrame((t) => this.loop(t));
    // By the time of the picture, not of the call, and evened out: a late frame must not make a short step and then a long one
    const gone = Math.min(Math.max(0, (at - (this.ticked || at)) / 1000), 0.05);
    this.ticked = at;
    const dt = this.tick = (this.tick || gone) * 0.6 + gone * 0.4;

    for (const door of this.doorControllers) {
      const diff = door.targetOpen - door.currentOpen;
      if (Math.abs(diff) > 0.002) {
        door.currentOpen += diff * Math.min(1, dt * 8.5);
        door.applyProgress(door.currentOpen);
        this.changed();
        if (Math.abs(door.targetOpen - door.currentOpen) <= 0.002) { door.currentOpen = door.targetOpen; this.cullRooms(); this.stage(this.active); }
      }
    }
    if (this.visit) {
      if (this.store.state.cameraMode3D !== 'walk' || !this.visit.step(dt, this.camera.position)) this.endVisit();
      else this.invalidate();
    }
    if (this.store.state.cameraMode3D === 'orbit') {
      if (this.fly) {
        const f = this.fly;
        f.t = Math.min(1, f.t + dt / 0.6);
        const k = 1 - (1 - f.t) ** 3;
        this.camera.position.lerpVectors(f.p0, f.p1, k);
        this.orbit.target.lerpVectors(f.t0, f.t1, k);
        if (f.t >= 1) this.fly = null;
        this.dirty = true;
      }
      this.orbit.update();
    } else {
      this.updateFirstPerson(dt);
      const here = roomAt(this.rooms, this.camera.position.x, this.camera.position.z)?.id;
      if (here !== this.here) {
        this.here = here;
        this.cullRooms();
        this.stage(this.active);
        const shot = this.lightsReady && this.shotOf(this.active, here);
        if (shot) this.reflectRoom(shot, 1); else if (!this.lightsReady) this.applyDaylight(false);
      }
      this.updateAim();
      this.camera.updateMatrix();
      if (!this.camera.matrix.equals(this.seen)) { this.seen.copy(this.camera.matrix); this.dirty = true; }
    }
    const now = performance.now();
    if (this.dirty) {
      this.measurePace(now);
      this.lastMove = now;
      this.renderNow(false);
      // On the move the picture goes first; the light is worked on where frames leave room for it, and when you stand still
      if (this.walkMode && !this.lightsReady && !(this.vel && this.tick > 0.0125)) this.traceStep(now, true);
    } else {
      this.pace.last = 0;
      if (this.relit && !(this.compiling > now)) { this.relit = false; this.applyDaylight(false); this.dirty = false; this.renderNow(true); return; }
      if (!this.settled && !this.held && !this.drag && now - this.lastMove > 220) this.renderNow(true);
      else if (this.overlayDirty) this.drawOverlay();
      else if (this.settled) { if (this.fireDue(now)) this.renderNow(true); if (!this.baking && !this.tracing && now - this.lastMove > 300 && this.reflect()) return; this.traceStep(now); this.reportLight(now); }
    }
  }

  /** Lowers the density used while moving on machines that cannot keep up. */
  measurePace(now) {
    const p = this.pace;
    const gap = now - p.last;
    const first = !p.last;
    p.last = now;
    if (!p.on || first || gap > 400) return;
    p.sum += gap;
    if (++p.n < 14) return;
    const avg = p.sum / p.n;
    p.n = p.sum = 0;
    if (avg < 26) { p.before = 0; return; }
    // True reflections go first, the least telling ones ahead of the rest
    if (this.walkMode && p.sheets > (this.fine ? 1 : 0)) { p.sheets--; p.before = 0; return; }
    // Twice no faster: the screen itself is capped (battery saver), so sharpness costs nothing
    if (p.before && avg > p.before * 0.93 && ++p.noGain >= 2) { p.factor = 1; p.on = false; return; }
    p.before = avg;
    const least = this.store.state.cameraMode3D === 'walk' && avg < 60 ? 0.8 : 0.65;
    if (p.factor <= least) return;
    p.factor = Math.max(least, p.factor * 0.85);
    if (p.factor === 0.65) p.on = false;
  }

  /** Moving frames are drawn directly; the still picture that follows adds contact shadows at full density. */
  renderNow(still = false) {
    fireTime.value = (performance.now() / 1000) % 3600;
    this.dirty = false;
    this.settled = still;
    if (this.store.state.cameraMode3D === 'orbit') this.updateCutaway();
    const ratio = this.ratio(still);
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    // Traced light holds its own contact shadows, so the picture is the same moving or still
    const traced = this.store.state.cameraMode3D === 'walk' && this.lightsReady;
    if (still && !traced && this.composer && this.pace.factor > 0.6 && !(this.walkMode && this.sight.length)) this.composer.render();
    else {
      // Walking, a depth-only pass first: each pixel is then lit once, however much stands behind it
      if (this.walkMode) this.drawWalk(); else this.renderer.render(this.scene, this.camera);
    }
    this.drawOverlay();
    if (this.onFrame) { this.onFrame(); this.onFrame = null; }
  }

  /** The storey you are on, then those seen through its stairwells, each in its own light. */
  drawWalk() {
    const { renderer, scene, camera, sun } = this;
    if (renderer.shadowMap.needsUpdate) this.castShadows();
    const pass = (s, shell, eye = camera) => {
      this.hider.visible = this.fine && !s.hiderOff && !this.visit && Boolean(shell);
      if (this.hider.visible) this.hider.geometry = shell;
      renderer.render(scene, eye);
      this.hider.visible = false;
    };
    this.drawReflections(pass);
    pass(this.active, this.tracer.shell);
    this.reflections.done(); // they hold for this storey and this eye alone
    if (!this.sight.length) return;
    const { background, environment, environmentIntensity } = scene;
    const matrix = sun.shadow.matrix.clone();
    stashLight(this.active.light);
    renderer.autoClear = false;
    scene.background = null;
    const hung = this.exterior?.visible;
    if (hung) this.exterior.visible = false; // it is behind the storey you stand on already
    for (const { s, room } of this.sight) {
      const dy = s.y - this.active.y;
      wearLight(s.light);
      this.stage(s);
      this.reflectRoom(s.lightsReady && this.shotOf(s, room), s.lightsReady ? 0.3 : environmentIntensity);
      camera.position.y -= dy;
      sun.shadow.matrix.copy(matrix).multiply(new THREE.Matrix4().makeTranslation(0, dy, 0));
      pass(s, s.tracer.shell);
      camera.position.y += dy;
    }
    camera.updateMatrixWorld();
    if (hung) this.exterior.visible = true;
    renderer.autoClear = true;
    sun.shadow.matrix.copy(matrix);
    this.reflectRoom(this.lightsReady && this.shotOf(this.active, this.here), environmentIntensity);
    Object.assign(scene, { background, environment, environmentIntensity });
    wearLight(this.active.light);
    this.stage(this.active);
  }

  /** What is glossy and flat shows what really stands in front of it, as far as this device keeps up. */
  drawReflections(pass) {
    this.reflections ??= new Reflections(this.renderer);
    const most = this.lightsReady ? this.pace.sheets : 0;
    if (!most) { this.reflections.done(); return; }
    const { camera, renderer } = this;
    camera.updateMatrixWorld();
    const cone = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const things = [];
    const home = this.rooms.find((r) => r.id === this.here);
    const near = (x, z) => (!home || pointInPolygon(x, z, home.outer) ? 1 : 0.3);
    for (const { obj } of this.furnitureObjects.values()) if (obj.visible) for (const mesh of obj.children) if (mesh.isMesh && mesh.visible && mesh.material.userData?.shine) things.push({ mesh, shine: mesh.material.userData.shine, near: near(obj.position.x, obj.position.z) });
    const evening = this.store.state.settings.evening;
    for (const mesh of this.panes()) { things.push({ mesh, shine: evening ? 0.3 : 0.03, near: 1 }); }
    const planes = choosePlanes(things, eye, cone, most, this.reflections.kept);
    for (const p of planes) p.sharp = true;
    // The floor runs through every room, so it counts as one
    const floor = this.houseRoot.getObjectByName('Floor').children;
    const shine = Math.max(0, ...floor.map((m) => ((m.userData.roomId === this.here ? 1 : 0.3) * (m.material.userData.shine || 0))));
    if (shine > 0.03 && eye.y > 0.1) {
      if (planes.length === most && planes.at(-1).score < shine * (this.reflections.kept.has('floor') ? 0.7 : 0.5)) planes.pop();
      if (planes.length < most) planes.push({ n: new THREE.Vector3(0, 1, 0), at: new THREE.Vector3(eye.x, 0, eye.z), key: 'floor' });
    }
    this.reflections.draw(planes, camera, renderer.getDrawingBufferSize(new THREE.Vector2()), (from) => pass(this.active, this.tracer.shell, from));
  }

  /** The window panes of the storey you are on. */
  panes() {
    const s = this.active;
    if (s.glassOf !== s.houseRoot) { s.glassOf = s.houseRoot; s.glassList = []; s.houseRoot.traverse((o) => { if (o.isMesh && o.material === windowGlass) s.glassList.push(o); }); }
    return s.glassList;
  }

  /** Draws the shadows of the whole house, in view or not, so they are right whichever room or storey you turn to. */
  castShadows() {
    const { scene, renderer } = this;
    const hid = [];
    const show = (o) => { if (o && !o.visible) { hid.push(o); o.visible = true; } };
    for (const s of this.storeys) {
      if (!s.houseRoot) continue;
      show(s.houseRoot);
      s.houseRoot.position.y = s.y - this.active.y;
      for (const { obj } of s.furnitureObjects.values()) show(obj);
    }
    const { background } = scene;
    scene.background = null;
    renderer.setRenderTarget(this.dot);
    renderer.render(scene, this.blind);
    renderer.setRenderTarget(null);
    scene.background = background;
    for (const o of hid) o.visible = false;
    for (const s of this.storeys) if (s.houseRoot) s.houseRoot.position.y = 0;
  }

  /** A PNG of the current view, without the measurement overlay. */
  snapshot() {
    this.renderNow(true);
    return new Promise((res) => this.renderer.domElement.toBlob(res, 'image/png'));
  }

  // ------------------------------------------------------------------ measurements

  drawOverlay() {
    this.overlayDirty = false;
    const { state } = this.store;
    const svg = this.overlay;
    if (state.cameraMode3D !== 'orbit' || this.showOutside) { svg.replaceChildren(); return; }
    const W = this.container.clientWidth;
    const H = this.container.clientHeight;
    const u = state.settings.units;
    const out = [];
    const px = (x, y, z) => {
      const v = new THREE.Vector3(x, y, z).project(this.camera);
      return v.z > 1 ? null : [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
    };
    const el = (tag, attrs, text) => { const n = document.createElementNS(SVG, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text !== undefined) n.textContent = text; out.push(n); return n; };
    const placed = [];
    const label = (x, y, text, cls) => {
      const big = cls === 'chosen' ? 4 : 0;
      const w = text.length * (big ? 8.4 : 7) + 14 + big * 2;
      // Skip a label that would sit on one already drawn
      if (!big && placed.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 && Math.abs(q.y - y) < 20)) return;
      placed.push({ x, y, w });
      el('rect', { x: x - w / 2, y: y - 10 - big, width: w, height: 20 + big * 2, rx: 5, class: cls });
      el('text', { x, y: y + 4.5, class: cls }, text);
    };
    const dim = (a, b, text, cls) => {
      const p = px(...a);
      const q = px(...b);
      if (!p || !q) return;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 10) return;
      const nx = (-(q[1] - p[1]) / l) * 5;
      const ny = ((q[0] - p[0]) / l) * 5;
      el('path', { d: `M${p}L${q}M${p[0] - nx},${p[1] - ny}L${p[0] + nx},${p[1] + ny}M${q[0] - nx},${q[1] - ny}L${q[0] + nx},${q[1] + ny}`, class: cls });
      label((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, text, cls);
    };

    const sel = state.selected?.type === 'furniture' && this.store.getFurniture(state.selected.id);
    const obj = sel && this.furnitureObjects.get(sel.id)?.obj;
    if (sel && obj?.visible) {
      const c = corners(sel, 0.01);
      const e = sel.elevation || 0;
      const top = e + sel.height;
      const bad = findConflicts(sel, state).length > 0;
      const low = c.map((p) => px(p.x, e + 0.004, p.y));
      const high = c.map((p) => px(p.x, top, p.y));
      if (low.every(Boolean) && high.every(Boolean)) {
        const loop = (r) => `M${r.map((p) => p.join(',')).join('L')}Z`;
        el('path', { d: loop(low), class: bad ? 'ring bad' : 'ring' });
        el('path', { d: loop(high) + low.map((p, i) => `M${p}L${high[i]}`).join(''), class: bad ? 'cage bad' : 'cage' });
        const all = [...low, ...high];
        const out = sel.depth / 2 + 0.32;
        const r = sel.rotation || 0;
        const turn = px(sel.x - Math.sin(r) * out, e + 0.01, sel.y + Math.cos(r) * out);
        const centre = px(sel.x, e + 0.01, sel.y) || [0, 0];
        centre.push(Math.max(...low.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]))));
        this.onAnchor({ centre, x: (Math.min(...all.map((p) => p[0])) + Math.max(...all.map((p) => p[0]))) / 2, y: Math.min(...all.map((p) => p[1])), turn: mountOf(sel) === 'wall' ? null : turn });
      }
      if (this.showDims) {
        const cam = this.camera.position;
        const dist = (p) => Math.hypot(cam.x - p.x, cam.z - p.y);
        const g = corners(sel, 0.09);
        // Measure along the edges that face the camera
        const front = dist(mid(c[2], c[3])) < dist(mid(c[0], c[1])) ? [g[3], g[2]] : [g[0], g[1]];
        const side = dist(mid(c[1], c[2])) < dist(mid(c[0], c[3])) ? [g[1], g[2]] : [g[0], g[3]];
        dim([front[0].x, e, front[0].y], [front[1].x, e, front[1].y], `W ${fmt(sel.width, u)}`, 'size');
        dim([side[0].x, e, side[0].y], [side[1].x, e, side[1].y], `D ${fmt(sel.depth, u)}`, 'size');
        const up = [...c].sort((a, b) => px(a.x, 0, a.y)?.[0] - px(b.x, 0, b.y)?.[0])[0];
        if (sel.height > 0.05) dim([up.x, e, up.y], [up.x, top, up.y], `H ${fmt(sel.height, u)}`, 'size');
        if (!isFlat(sel)) for (const k of clearances(sel, state)) if (k.dist > 0.015) dim([k.x1, 0.02 + e, k.y1], [k.x2, 0.02 + e, k.y2], fmt(k.dist, u), 'gap');
      }
    }

    const room = this.focus;
    if (this.showDims && room && !sel) {
      const b = room.bounds;
      const cam = this.camera.position;
      const z = Math.abs(cam.z - b.maxY) < Math.abs(cam.z - b.minY) ? b.maxY + 0.42 : b.minY - 0.42;
      const x = Math.abs(cam.x - b.maxX) < Math.abs(cam.x - b.minX) ? b.maxX + 0.42 : b.minX - 0.42;
      dim([b.minX, 0, z], [b.maxX, 0, z], fmt(b.maxX - b.minX, u), 'room');
      dim([x, 0, b.minY], [x, 0, b.maxY], fmt(b.maxY - b.minY, u), 'room');
    }
    // The room you chose is outlined and its name stands out, whatever else is shown
    const chosen = !sel && chosenRoom(this.rooms, state);
    const names = roomNames(this.rooms, state);
    if (chosen) {
      const ring = chosen.poly.map((q) => px(q.x, 0.03, q.y));
      if (ring.every(Boolean)) el('path', { d: `M${ring.join('L')}Z`, class: 'ring' });
      const p = px(chosen.center.x, 0.05, chosen.center.y);
      if (p) { label(p[0], p[1], names.get(chosen.id), 'chosen'); el('text', { x: p[0], y: p[1] + 29, class: 'area' }, fmtDims([chosen.width, chosen.depth], u)); }
    }
    this.roomTags = [];
    if (this.showDims && !room && !sel) {
      for (const r of this.rooms) {
        if (r === chosen) continue;
        const p = px(r.center.x, 0.05, r.center.y);
        if (!p || r.area < 1.2) continue;
        label(p[0], p[1], names.get(r.id), 'name');
        this.roomTags.push({ id: r.id, x: p[0], y: p[1], w: names.get(r.id).length * 4.2 + 14 });
        el('text', { x: p[0], y: p[1] + 25, class: 'area' }, fmtDims([r.width, r.depth], u));
      }
    }
    svg.replaceChildren(...out);
  }

  updateFirstPersonCameraRotation() {
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);
  }

  updateFirstPerson(dt) {
    this.updateFirstPersonCameraRotation();

    // Movement vector in XZ plane (keyboard + mobile virtual joystick)
    let forward = this.joystickInput.y;
    let right = this.joystickInput.x;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) right += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) right -= 1;

    const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 5.2 : 3.0;
    const mag = Math.hypot(forward, right);

    // Preserve analog magnitude <= 1 for joystick, clamp > 1 for diagonal keyboard
    const scale = mag > 1 ? 1 / mag : mag > 0.02 ? 1 : 0;
    const [sinY, cosY] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    // Forward is (-sinY, -cosY), right is (cosY, -sinY). You gather speed and come to rest within a step
    const wish = { x: (-sinY * forward + cosY * right) * scale * speed, z: (-cosY * forward - sinY * right) * scale * speed };
    const v = this.vel || { x: 0, z: 0 };
    const ease = 1 - Math.exp(-dt * (scale ? 16 : 22));
    v.x += (wish.x - v.x) * ease;
    v.z += (wish.z - v.z) * ease;
    this.vel = scale || Math.hypot(v.x, v.z) > 0.03 ? v : null;

    if (this.vel) {
      const from = this.camera.position;
      const at = this.step(from, this.walkTo(from, v.x * dt, v.z * dt));
      this.camera.position.x = at.x;
      this.camera.position.z = at.z;
      const on = this.onStairs(at.x, at.z);
      this.feet = on ? on.h : this.footing(at.x, at.z) ?? 0;
      // The storeys change places as your eyes pass the floor between them. Both stand ready, so nothing shows of it
      const going = on && !on.down && this.feet > on.s.height - 1.5 ? 1 : on?.down && this.feet < -1.7 ? -1 : 0;
      const next = going && this.storeys[this.active.index + going];
      if (next?.houseRoot) {
        const dy = next.y - this.active.y;
        this.feet -= dy;
        this.lift -= dy;
        this.camera.position.y -= dy;
        this.stepped = next;
        this.onLevel(going);
        this.show(next);
      }
    }

    const gap = this.feet - this.lift;
    this.lift = Math.abs(gap) < 0.002 ? this.feet : this.lift + gap * Math.min(1, dt * 14);
    const { x, z, y } = this.camera.position;
    const eyes = this.lift + this.eyesAt(x, z);
    this.camera.position.y = this.attic && eyes > y ? y + (eyes - y) * Math.min(1, dt * 12) : eyes;
  }

  /** The full step if there is floor or a stair within reach of a foot, else a slide along one axis, else none. */
  step(from, to) {
    const here = this.onStairs(from.x, from.z);
    const stood = this.footing(from.x, from.z);
    const feet = here ? here.h : stood ?? 0;
    const { yard } = this;
    const free = !yard && !here && stood === null; // no closed room to stay in
    for (const q of [to, { x: to.x, z: from.z }, { x: from.x, z: to.z }]) {
      const on = this.onStairs(q.x, q.z);
      const h = on ? on.h : this.footing(q.x, q.z);
      if (Math.abs((h ?? 0) - feet) > 0.45) continue;
      if (on || free || !this.rooms.length || h !== null) return q;
    }
    return { x: from.x, z: from.z };
  }

  /** Where a step ends among walls and furniture. You slide along them or stop, and are never thrown back. */
  walkTo(from, dx, dz) {
    const q = this.resolveCollisions(from.x + dx, from.z + dz);
    const [mx, mz, want] = [q.x - from.x, q.z - from.z, Math.hypot(dx, dz)];
    const got = Math.hypot(mx, mz);
    if (got < 1e-6) return q;
    const stood = this.resolveCollisions(from.x, from.z);
    const stuck = Math.hypot(stood.x - from.x, stood.z - from.z);
    // Pushed against the way you go, in a corner: stand still instead of shaking
    if (stuck < 0.004 && mx * dx + mz * dz <= 0) return { x: from.x, z: from.z };
    // A door or a chair that came to stand where you are lets you out at walking pace
    const most = Math.max(want * 1.2, stuck > 0.004 ? 0.02 : 0);
    return got > most ? { x: from.x + (mx / got) * most, z: from.z + (mz / got) * most } : q;
  }

  resolveCollisions(px, pz) {
    let x = px;
    let z = pz;
    const r = this.playerRadius;

    // Combine static wall colliders + currently closed doors
    const activeColliders = [...this.wallColliders, ...this.furnitureColliderList];
    for (const door of this.doorControllers) {
      // Allow walking through once door is at least ~55% open
      if (door.currentOpen < 0.55) {
        activeColliders.push(door.collider);
      }
    }

    // Until nothing pushes any more, for clean corner sliding
    let pushed = true;
    for (let iter = 0; iter < 8 && pushed; iter++) {
      pushed = false;
      for (const c of activeColliders) {
        const dx = c.x2 - c.x1;
        const dz = c.z2 - c.z1;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((x - c.x1) * dx + (z - c.z1) * dz) / lenSq));
        const closestX = c.x1 + t * dx;
        const closestZ = c.z1 + t * dz;
        const distX = x - closestX;
        const distZ = z - closestZ;
        const dist = Math.hypot(distX, distZ);
        const minDist = r + c.halfThick;

        if (dist < minDist - 1e-5) {
          pushed = true;
          if (dist > 1e-5) {
            const push = minDist - dist;
            x += (distX / dist) * push;
            z += (distZ / dist) * push;
          } else {
            // Fallback normal push
            const len = Math.sqrt(lenSq);
            x += (-dz / len) * minDist;
            z += (dx / len) * minDist;
          }
        }
      }
    }

    return { x, z };
  }

  /** The door, lamp or toilet a ray through the picture meets first, within reach. */
  aimedAt(x, y, reach) {
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const { ray } = this.raycaster;
    const far = this.raycaster.far;
    this.raycaster.far = reach;
    const door = this.raycaster.intersectObjects(this.doorControllers.flatMap((d) => d.interactMeshes), false)[0];
    this.raycaster.far = far;
    let best = door ? door.distance : Infinity;
    let hit = door ? { kind: 'door', door: this.doorControllers.find((d) => d.id === door.object.userData.doorId) } : null;
    const at = new THREE.Vector3();
    for (const f of this.fixtures) {
      if (!ray.intersectBox(f.box, at)) continue;
      const d = at.distanceTo(ray.origin);
      if (d >= best || d > (f.kind === 'lamp' ? reach + 0.8 : 1.9)) continue;
      // Not through a wall: the same room, or an open door between
      if (roomAt(this.rooms, f.x, f.z)?.id !== roomAt(this.rooms, ray.origin.x, ray.origin.z)?.id) continue;
      best = d;
      hit = { kind: f.kind, id: f.id, room: f.room };
    }
    return hit;
  }

  updateAim() {
    let target = this.aimedAt(0, 0, 2.7);
    if (!target) {
      // Standing very close and generally facing a door
      const camDir = new THREE.Vector3();
      this.camera.getWorldDirection(camDir);
      let bestDist = 2.0;
      for (const d of this.doorControllers) {
        if (d.style === 'passage') continue;
        const toDoor = d.worldCenter.clone().sub(this.camera.position);
        const dist = toDoor.length();
        if (dist < bestDist && toDoor.normalize().dot(camDir) > 0.78) { bestDist = dist; target = { kind: 'door', door: d }; }
      }
    }
    this.focused = target;
    const info = this.promptFor(target);
    const said = info ? `${info.text} ${info.on ?? ''}` : '';
    if (said !== this.said) { this.said = said; this.onDoorPrompt(info); }
  }

  promptFor(t) {
    if (!t || (this.visit && t.kind === 'toilet')) return null;
    if (t.kind === 'toilet') return { text: 'Use toilet' };
    if (t.kind === 'door') return this.leadsNowhere(t.door) ? { text: 'Main entrance, stays closed', fixed: true } : { text: `${t.door.isOpen ? 'Close' : 'Open'} ${t.door.entrance ? 'front door' : 'door'}` };
    if (t.room) return { text: 'Ceiling light', on: this.ceilingLit(t.room) };
    const lamp = this.store.getFurniture(t.id);
    return lamp ? { text: lamp.name, on: Boolean(isLit(lamp, this.store.state.settings.evening)) } : null;
  }

  interact() { this.use(this.focused); }

  use(target) {
    if (!target || this.store.state.cameraMode3D !== 'walk') return;
    if (target.kind === 'door') this.toggleDoor(target.door);
    else if (target.kind === 'lamp') this.toggleLamp(target);
    else this.useToilet(target.id);
  }

  toggleLamp({ id, room }) {
    const { state } = this.store;
    const lamp = room ? null : this.store.getFurniture(id);
    if (!room && !lamp) return;
    let on;
    if (room) {
      on = !this.ceilingLit(room);
      const meta = roomMeta(state, room);
      if (meta) meta.light = on; else state.roomMeta.push({ x: room.center.x, y: room.center.y, light: on });
    } else {
      on = !isLit(lamp, state.settings.evening);
      lamp.options = { ...lamp.options, on };
    }
    this.playClick(on ? 2100 : 1500);
    this.store.emit('geometry');
  }

  useToilet(id) {
    const find = () => this.furnitureObjects.get(id)?.obj;
    if (this.visit || !find()?.getObjectByName('water')) return;
    this.visit = new ToiletVisit(this.scene, id, find, this.camera.position);
    this.visit.audio = this.audio();
  }

  endVisit() { this.visit?.close(); this.visit = null; this.changed(); }

  /** From the panel or a double click: opens or closes one door, or all of them. Returns whether it is open now. */
  swingDoor(id) { const d = this.doorControllers.find((q) => q.id === id); this.toggleDoor(d); return Boolean(d?.isOpen); }
  canSwing(id) { const d = this.doorControllers.find((q) => q.id === id); return Boolean(d) && d.style !== 'passage' && !this.leadsNowhere(d); }

  /** Whether a door leads outside, and whether that is the garden. */
  leadsOut(id) { const d = this.doorControllers.find((q) => q.id === id); return d?.entrance && this.outside && this.looksOut ? (this.S.index === this.outside.ground && !isApartment(this.real.state) ? 'garden' : this.S.index >= this.outside.ground ? 'above' : null) : null; }
  isDoorOpen(id) { return Boolean(this.doorControllers.find((q) => q.id === id)?.isOpen); }
  swingAll(open) { for (const d of this.doorControllers) if (d.isOpen !== open) this.toggleDoor(d); }

  toggleDoor(door) {
    if (!door || door.style === 'passage' || this.leadsNowhere(door)) return;
    door.isOpen = !door.isOpen;
    door.targetOpen = door.isOpen ? 1 : 0;
    this.openDoors.set(door.id, door.isOpen);
    if (door.entrance) { this.measureOpenings(); this.placeShafts(); }
    this.cullRooms();
    this.stage(this.active);
    this.changed();
    this.playDoorSound(door.isOpen);
  }


  audio() {
    try { return (this.audioCtx ??= new (window.AudioContext || window.webkitAudioContext)()); } catch { return null; }
  }

  playClick(pitch) {
    const ctx = this.audio();
    if (!ctx) return;
    const [osc, gain, now] = [ctx.createOscillator(), ctx.createGain(), ctx.currentTime];
    osc.type = 'square';
    osc.frequency.setValueAtTime(pitch, now);
    gain.gain.setValueAtTime(0.03, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.025);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  playDoorSound(opening) {
    try {
      const ctx = this.audio();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const now = ctx.currentTime;
      osc.frequency.setValueAtTime(opening ? 190 : 140, now);
      osc.frequency.exponentialRampToValueAtTime(opening ? 115 : 85, now + 0.12);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } catch {
      // Ignore audio errors if blocked
    }
  }

  getExportableScene() { // the storey in view
    return this.houseRoot;
  }
}

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function isTypingTarget(el) {
  return (
    el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.isContentEditable)
  );
}

// `this.rooms` and the like are those of the storey worked on
for (const k of Object.keys(PER_STOREY)) Object.defineProperty(Walkthrough3D.prototype, k, { get() { return this.S[k]; }, set(v) { this.S[k] = v; } });
