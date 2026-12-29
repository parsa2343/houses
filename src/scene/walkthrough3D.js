/**
 * 3D Walkthrough & Dollhouse Orbit Viewer (Three.js).
 * - First-Person Walkthrough: Pointer Lock mouse look, WASD movement, Shift sprint,
 *   wall & closed-door collision sliding, and pressing E to open/close doors.
 * - Orbit / Dollhouse Mode: OrbitControls inspecting the full 3D model from above.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildHouse3D } from './houseBuilder.js';

export class Walkthrough3D {
  constructor(container, store, callbacks = {}) {
    this.container = container;
    this.store = store;
    this.onPointerLockChange = callbacks.onPointerLockChange || (() => {});
    this.onDoorPrompt = callbacks.onDoorPrompt || (() => {});

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdce8f2);
    this.scene.fog = new THREE.Fog(0xdce8f2, 28, 95);

    this.camera = new THREE.PerspectiveCamera(68, 1, 0.06, 160);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.container.appendChild(this.renderer.domElement);

    // Orbit controls for Dollhouse / Inspect mode
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.04;
    this.orbit.enabled = false;

    // First-person state
    this.isLocked = false;
    this.yaw = 0;
    this.pitch = 0;
    this.eyeHeight = 1.65;
    this.playerRadius = 0.28;
    this.keys = new Set();
    this.joystickInput = { x: 0, y: 0 }; // x: right [-1..1], y: forward [-1..1]
    this.velocity = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 2.8;
    this.focusedDoor = null;

    // Mobile touch-look & tap-to-interact state
    this.lookTouchId = null;
    this.lookTouchLast = { x: 0, y: 0 };
    this.lookTouchStart = { x: 0, y: 0, time: 0 };
    this.lookTouchMoved = 0;

    // House assembly references
    this.houseRoot = null;
    this.ceilingGroup = null;
    this.colliders = [];
    this.doorControllers = [];
    this.interiorLights = [];
    this.bounds = { cx: 0, cz: 0, maxWallH: 2.8 };

    this.clock = new THREE.Clock();
    this.running = false;
    this.audioCtx = null;

    this.setupEnvironment();
    this.bindEvents();
    this.resize();
  }

  setupEnvironment() {
    // Daylight hemisphere + sun directional light
    const hemi = new THREE.HemisphereLight(0xf5f9ff, 0x8d867a, 0.9);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff6e5, 1.55);
    sun.position.set(16, 26, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    const d = 22;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun);

    // Subtle exterior ground plane so windows look out onto an architectural site
    const groundGeo = new THREE.PlaneGeometry(180, 180);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xcbd1c4,
      roughness: 0.96,
      metalness: 0,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.13;
    ground.receiveShadow = true;
    ground.name = 'ExteriorGround';
    this.scene.add(ground);
  }

  bindEvents() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.renderer.domElement;
      this.onPointerLockChange(this.isLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.isLocked || this.store.state.mode !== '3d') return;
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
        this.interactFocusedDoor();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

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
    if (this.doorControllers.length === 0) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

    const tapRay = new THREE.Raycaster();
    tapRay.far = 3.8;
    tapRay.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const meshes = this.doorControllers.flatMap((d) => d.interactMeshes);
    const hits = tapRay.intersectObjects(meshes, false);

    if (hits.length > 0) {
      const doorId = hits[0].object.userData.doorId;
      const door = this.doorControllers.find((d) => d.id === doorId);
      if (door) {
        this.toggleDoor(door);
        return;
      }
    }

    // Fallback: if user tapped anywhere while facing a nearby door prompt
    if (this.focusedDoor) {
      this.toggleDoor(this.focusedDoor);
    }
  }

  bindOrbitSelection() {
    const dom = this.renderer.domElement;
    let downPt = null;

    dom.addEventListener('pointerdown', (e) => {
      if (this.store.state.mode !== '3d' || this.store.state.cameraMode3D !== 'orbit') return;
      downPt = { x: e.clientX, y: e.clientY, time: performance.now(), id: e.pointerId };
    });

    dom.addEventListener('pointerup', (e) => {
      if (!downPt || e.pointerId !== downPt.id) return;
      const dist = Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y);
      const elapsed = performance.now() - downPt.time;
      downPt = null;
      if (this.store.state.mode !== '3d' || this.store.state.cameraMode3D !== 'orbit') return;
      if (dist < 10 && elapsed < 380) {
        this.handleOrbitTap(e.clientX, e.clientY);
      }
    });
  }

  handleOrbitTap(clientX, clientY) {
    if (!this.houseRoot) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = ray.intersectObjects(this.houseRoot.children, true);

    let foundEntity = null;
    for (const hit of hits) {
      let cur = hit.object;
      while (cur && cur !== this.houseRoot) {
        if (cur.userData && cur.userData.entity) {
          foundEntity = cur.userData.entity;
          break;
        }
        cur = cur.parent;
      }
      if (foundEntity) break;
    }

    this.store.state.selected = foundEntity ? { ...foundEntity } : null;
    this.updateSelectionHighlight();
    this.store.emit('selection');
  }

  updateSelectionHighlight() {
    if (this.selectionHelper) {
      this.scene.remove(this.selectionHelper);
      this.selectionHelper.geometry.dispose();
      this.selectionHelper.material.dispose();
      this.selectionHelper = null;
    }

    const sel = this.store.state.selected;
    if (!sel || !this.houseRoot || this.store.state.cameraMode3D !== 'orbit') return;

    const box = new THREE.Box3();
    let found = false;
    this.houseRoot.traverse((obj) => {
      if (obj.userData && obj.userData.entity) {
        if (obj.userData.entity.type === sel.type && obj.userData.entity.id === sel.id) {
          box.expandByObject(obj);
          found = true;
        }
      }
    });

    if (found && !box.isEmpty()) {
      box.expandByScalar(0.03);
      this.selectionHelper = new THREE.Box3Helper(box, new THREE.Color(0xc85a32));
      this.scene.add(this.selectionHelper);
    }
  }

  resize() {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Widen vertical FOV on portrait screens so horizontal view feels natural (~55 deg) instead of zoomed-in
    if (aspect < 0.85) {
      const targetHFovRad = THREE.MathUtils.degToRad(58);
      const vFovRad = 2 * Math.atan(Math.tan(targetHFovRad / 2) / Math.max(0.42, aspect));
      this.camera.fov = Math.min(92, Math.max(68, THREE.MathUtils.radToDeg(vFovRad)));
    } else {
      this.camera.fov = 68;
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  rebuildHouse({ preserveOrbit = false } = {}) {
    if (!this._orbitSelectionBound) {
      this._orbitSelectionBound = true;
      this.bindOrbitSelection();
    }

    // Clean up previous house
    if (this.houseRoot) {
      this.scene.remove(this.houseRoot);
      this.houseRoot.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }
    for (const light of this.interiorLights) {
      this.scene.remove(light);
    }
    this.interiorLights = [];

    if (this.exteriorBackdrop) {
      this.scene.remove(this.exteriorBackdrop);
      this.exteriorBackdrop.geometry.dispose();
      this.exteriorBackdrop.material.dispose();
      this.exteriorBackdrop = null;
    }

    const built = buildHouse3D(this.store.state);
    this.houseRoot = built.root;
    this.ceilingGroup = built.ceilingGroup;
    this.colliders = built.colliders;
    this.doorControllers = built.doorControllers;
    this.bounds = built.bounds;
    this.scene.add(this.houseRoot);

    const rp = this.store.state.roomPhotos;
    // Tune interior lighting color temperature & brightness from uploaded room photos
    let lightColor = 0xfff4e0;
    let lightIntensity = 0.78;
    if (rp && rp.enabled) {
      const warmth = rp.lightWarmth ?? 0.05;
      const r = warmth >= 0 ? 1.0 : Math.max(0.84, 1.0 + warmth * 0.8);
      const g = 0.96 - Math.abs(warmth) * 0.1;
      const b = warmth >= 0 ? Math.max(0.76, 0.96 - warmth * 0.85) : 1.0;
      lightColor = new THREE.Color(r, g, b);
      lightIntensity = 0.75 * (rp.lightBrightness ?? 1.05);
      this.renderer.toneMappingExposure = Math.max(0.88, Math.min(1.28, 0.96 * (rp.lightBrightness ?? 1.05)));
    } else {
      this.renderer.toneMappingExposure = 1.06;
    }

    // Add gentle interior fill lights so rooms stay legible even with ceiling on
    const { cx, cz, minX, maxX, minZ, maxZ, maxWallH } = this.bounds;
    const spanX = Math.max(2, maxX - minX);
    const spanZ = Math.max(2, maxZ - minZ);
    const lightPositions = [
      [cx, maxWallH - 0.3, cz],
      [cx - spanX * 0.28, maxWallH - 0.3, cz - spanZ * 0.25],
      [cx + spanX * 0.28, maxWallH - 0.3, cz + spanZ * 0.25],
    ];
    for (const [lx, ly, lz] of lightPositions) {
      const pt = new THREE.PointLight(lightColor, lightIntensity, 15, 1.45);
      pt.position.set(lx, ly, lz);
      this.scene.add(pt);
      this.interiorLights.push(pt);
    }

    // Optional real exterior window view panorama surrounding the house
    if (rp && rp.exteriorViewUrl) {
      const tex = new THREE.TextureLoader().load(rp.exteriorViewUrl);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.repeat.set(3, 1);
      const radius = Math.max(26, Math.hypot(spanX, spanZ) * 2.2);
      const cylGeo = new THREE.CylinderGeometry(radius, radius, 26, 48, 1, true);
      const cylMat = new THREE.MeshBasicMaterial({
        map: tex,
        side: THREE.BackSide,
        fog: false,
      });
      this.exteriorBackdrop = new THREE.Mesh(cylGeo, cylMat);
      this.exteriorBackdrop.name = 'ExteriorWindowView';
      this.exteriorBackdrop.position.set(cx, 7.5, cz);
      this.scene.add(this.exteriorBackdrop);
    }

    if (preserveOrbit && this.store.state.cameraMode3D === 'orbit') {
      if (this.ceilingGroup) this.ceilingGroup.visible = false;
      this.updateSelectionHighlight();
    } else {
      this.applyCameraMode(this.store.state.cameraMode3D, true);
    }
  }

  applyCameraMode(mode, resetPosition = false) {
    if (mode === 'orbit') {
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
      this.orbit.enabled = true;
      // Hide ceiling in Dollhouse Orbit mode so user can see inside
      if (this.ceilingGroup) this.ceilingGroup.visible = false;
      const { cx, cz, minX, maxX, minZ, maxZ } = this.bounds;
      const radius = Math.max(6, Math.hypot(maxX - minX, maxZ - minZ) * 0.85);
      this.orbit.target.set(cx, 0.8, cz);
      this.camera.position.set(cx + radius * 0.65, radius * 0.78, cz + radius * 0.65);
      this.orbit.update();
      this.onDoorPrompt(null);
      this.updateSelectionHighlight();
    } else {
      this.orbit.enabled = false;
      if (this.ceilingGroup) {
        this.ceilingGroup.visible = this.store.state.settings.showCeiling;
      }
      this.updateSelectionHighlight();
      if (resetPosition) {
        this.resetToSpawn();
      }
    }
  }

  resetToSpawn() {
    const { spawn } = this.store.state;
    this.camera.position.set(spawn.x, this.eyeHeight, spawn.y);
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
    this.keys.clear();
    this.joystickInput.x = 0;
    this.joystickInput.y = 0;
    this.lookTouchId = null;
    this.exitPointerLock();
  }

  loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this.loop());

    const dt = Math.min(this.clock.getDelta(), 0.05);

    // Animate single, double, and sliding closet doors smoothly
    for (const door of this.doorControllers) {
      const diff = door.targetOpen - door.currentOpen;
      if (Math.abs(diff) > 0.002) {
        door.currentOpen += diff * Math.min(1, dt * 8.5);
        door.applyProgress(door.currentOpen);
      }
    }

    if (this.store.state.cameraMode3D === 'orbit') {
      this.orbit.update();
    } else {
      this.updateFirstPerson(dt);
      this.updateDoorRaycast();
    }

    this.renderer.render(this.scene, this.camera);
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

    if (mag > 0.02) {
      // Preserve analog magnitude <= 1 for joystick, clamp > 1 for diagonal keyboard
      const scale = mag > 1 ? 1 / mag : 1;
      forward *= scale;
      right *= scale;

      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);

      // Forward is (-sinY, -cosY), Right is (cosY, -sinY)
      const moveX = (-sinY * forward + cosY * right) * speed * dt;
      const moveZ = (-cosY * forward - sinY * right) * speed * dt;

      let nextX = this.camera.position.x + moveX;
      let nextZ = this.camera.position.z + moveZ;

      // Resolve collisions against solid walls + closed doors
      const resolved = this.resolveCollisions(nextX, nextZ);
      this.camera.position.x = resolved.x;
      this.camera.position.z = resolved.z;
    }

    this.camera.position.y = this.eyeHeight;
  }

  resolveCollisions(px, pz) {
    let x = px;
    let z = pz;
    const r = this.playerRadius;

    // Combine static wall colliders + currently closed doors
    const activeColliders = [...this.colliders];
    for (const door of this.doorControllers) {
      // Allow walking through once door is at least ~55% open
      if (door.currentOpen < 0.55) {
        activeColliders.push(door.collider);
      }
    }

    // 2 iterations for clean corner sliding
    for (let iter = 0; iter < 2; iter++) {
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

        if (dist < minDist) {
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

  updateDoorRaycast() {
    if (this.doorControllers.length === 0) {
      if (this.focusedDoor) {
        this.focusedDoor = null;
        this.onDoorPrompt(null);
      }
      return;
    }

    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    const meshes = this.doorControllers.flatMap((d) => d.interactMeshes);
    const hits = this.raycaster.intersectObjects(meshes, false);

    let target = null;
    if (hits.length > 0 && hits[0].distance <= 2.7) {
      const doorId = hits[0].object.userData.doorId;
      target = this.doorControllers.find((d) => d.id === doorId) || null;
    } else {
      // Fallback: if standing very close and generally facing a door
      const camDir = new THREE.Vector3();
      this.camera.getWorldDirection(camDir);
      let bestDist = 2.0;
      for (const d of this.doorControllers) {
        const toDoor = d.worldCenter.clone().sub(this.camera.position);
        const dist = toDoor.length();
        if (dist < bestDist && toDoor.normalize().dot(camDir) > 0.78) {
          bestDist = dist;
          target = d;
        }
      }
    }

    if (target !== this.focusedDoor) {
      this.focusedDoor = target;
      this.onDoorPrompt(target ? { isOpen: target.isOpen } : null);
    }
  }

  toggleDoor(door) {
    if (!door) return;
    door.isOpen = !door.isOpen;
    door.targetOpen = door.isOpen ? 1 : 0;
    if (door === this.focusedDoor) {
      this.onDoorPrompt({ isOpen: door.isOpen });
    }
    this.playDoorSound(door.isOpen);
  }

  interactFocusedDoor() {
    if (!this.focusedDoor) return;
    this.toggleDoor(this.focusedDoor);
  }

  playDoorSound(opening) {
    try {
      if (!this.audioCtx) {
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      const ctx = this.audioCtx;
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

  getExportableScene() {
    return this.houseRoot;
  }
}

function isTypingTarget(el) {
  return (
    el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.isContentEditable)
  );
}
