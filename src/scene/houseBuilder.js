/**
 * Procedural 3D House Builder using Three.js.
 * Converts 2D walls, doors, and windows into clean, manifold 3D meshes
 * with true geometric window/door cutouts, glass panes, frames, hinged doors,
 * procedural canvas PBR textures, and 2D collision segments.
 */

import * as THREE from 'three';
import { buildFurnitureGroup } from './furnitureBuilder.js';

const textureCache = new Map();

function getProceduralTexture(kind) {
  if (textureCache.has(kind)) return textureCache.get(kind);

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (kind === 'oak' || kind === 'walnut') {
    const isWalnut = kind === 'walnut';
    ctx.fillStyle = isWalnut ? '#6E4B35' : '#C9A478';
    ctx.fillRect(0, 0, 512, 512);
    const planks = 8;
    const ph = 512 / planks;
    for (let i = 0; i < planks; i++) {
      const y = i * ph;
      const shade = (i % 3 - 1) * 8;
      ctx.fillStyle = isWalnut
        ? `rgb(${108 + shade}, ${74 + shade}, ${52 + shade})`
        : `rgb(${198 + shade}, ${161 + shade}, ${117 + shade})`;
      ctx.fillRect(0, y, 512, ph - 2);
      // Wood grain streaks
      ctx.strokeStyle = isWalnut ? 'rgba(40,22,12,0.12)' : 'rgba(115,82,45,0.12)';
      ctx.lineWidth = 1.5;
      for (let g = 0; g < 6; g++) {
        ctx.beginPath();
        const gy = y + 6 + g * (ph / 7);
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(170, gy + (g % 2 ? 3 : -3), 340, gy + (g % 2 ? -2 : 2), 512, gy);
        ctx.stroke();
      }
      // Plank seam
      ctx.fillStyle = isWalnut ? 'rgba(30,18,10,0.45)' : 'rgba(100,72,40,0.32)';
      ctx.fillRect(0, y + ph - 2, 512, 2);
      // Staggered vertical joint
      const jx = ((i * 193) % 440) + 36;
      ctx.fillRect(jx, y, 2, ph);
    }
  } else if (kind === 'tile') {
    ctx.fillStyle = '#D9D6CE';
    ctx.fillRect(0, 0, 512, 512);
    const step = 128;
    for (let y = 0; y < 512; y += step) {
      for (let x = 0; x < 512; x += step) {
        const v = 232 + ((x / step + y / step) % 2) * 5;
        ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
        ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      }
    }
  } else if (kind === 'concrete') {
    ctx.fillStyle = '#B9B7B1';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const a = 0.015 + Math.random() * 0.025;
      ctx.fillStyle = i % 2 ? `rgba(255,255,255,${a})` : `rgba(40,40,40,${a})`;
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (kind === 'brick') {
    ctx.fillStyle = '#CFC8BC';
    ctx.fillRect(0, 0, 512, 512);
    const bh = 32;
    const bw = 64;
    for (let row = 0; row < 512 / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col <= 512 / bw; col++) {
        const tone = ((row * 7 + col * 13) % 16) - 8;
        ctx.fillStyle = `rgb(${168 + tone}, ${88 + Math.round(tone * 0.5)}, ${66 + Math.round(tone * 0.4)})`;
        ctx.fillRect(col * bw + offset + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
  } else {
    // Smooth architectural matte plaster with ultra-fine organic grain
    ctx.fillStyle = '#F2EFE9';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const a = 0.01 + Math.random() * 0.02;
      ctx.fillStyle = i % 2 ? `rgba(255,255,255,${a})` : `rgba(120,112,100,${a})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(kind, tex);
  return tex;
}

const dataUrlTextureCache = new Map();
const textureLoader = new THREE.TextureLoader();

function getDataUrlTexture(dataUrl, { wrap = true, repeatX = 1, repeatY = 1 } = {}) {
  let base = dataUrlTextureCache.get(dataUrl);
  if (!base) {
    base = textureLoader.load(dataUrl);
    base.colorSpace = THREE.SRGBColorSpace;
    dataUrlTextureCache.set(dataUrl, base);
  }
  const tex = base.clone();
  tex.needsUpdate = true;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  return tex;
}

function createMaterials(settings, roomPhotos) {
  const useRoom = Boolean(roomPhotos && roomPhotos.enabled);

  // Wall material (explicit user wallColor overrides roomPhotos/preset)
  let wallMat;
  if (settings.wallColor) {
    const tex = getProceduralTexture('plaster').clone();
    tex.needsUpdate = true;
    wallMat = new THREE.MeshStandardMaterial({
      map: tex,
      color: new THREE.Color(settings.wallColor),
      roughness: 0.85,
      metalness: 0.0,
    });
  } else if (useRoom && roomPhotos.useTextures && roomPhotos.wallTextureUrl) {
    const tex = getDataUrlTexture(roomPhotos.wallTextureUrl, { wrap: true, repeatX: 1.5, repeatY: 1.5 });
    wallMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0.02 });
  } else if (useRoom && roomPhotos.wallColor) {
    const tex = getProceduralTexture('plaster').clone();
    tex.needsUpdate = true;
    wallMat = new THREE.MeshStandardMaterial({
      map: tex,
      color: new THREE.Color(roomPhotos.wallColor),
      roughness: 0.86,
      metalness: 0.0,
    });
  } else if (settings.wallStyle === 'brick') {
    const tex = getProceduralTexture('brick').clone();
    tex.needsUpdate = true;
    tex.repeat.set(1.2, 1.2);
    wallMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0.02 });
  } else if (settings.wallStyle === 'concrete') {
    const tex = getProceduralTexture('concrete').clone();
    tex.needsUpdate = true;
    wallMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.04 });
  } else if (settings.wallStyle === 'warm-stone') {
    wallMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.82, metalness: 0.02 });
  } else {
    const tex = getProceduralTexture('plaster').clone();
    tex.needsUpdate = true;
    wallMat = new THREE.MeshStandardMaterial({ map: tex, color: 0xf6f4ef, roughness: 0.86, metalness: 0.0 });
  }

  // Floor material (explicit user floorColor overrides roomPhotos/preset)
  let floorMat;
  if (settings.floorColor) {
    const floorTex = getProceduralTexture('concrete').clone();
    floorTex.needsUpdate = true;
    floorTex.repeat.set(6, 6);
    floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: new THREE.Color(settings.floorColor),
      roughness: settings.floorStyle === 'tile' ? 0.38 : 0.62,
      metalness: 0.04,
    });
  } else if (useRoom && roomPhotos.useTextures && roomPhotos.floorTextureUrl) {
    const floorTex = getDataUrlTexture(roomPhotos.floorTextureUrl, { wrap: true, repeatX: 5, repeatY: 5 });
    floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: roomPhotos.floorRoughness ?? 0.62,
      metalness: 0.04,
    });
  } else if (useRoom && roomPhotos.floorColor) {
    const floorTex = getProceduralTexture(settings.floorStyle || 'oak').clone();
    floorTex.needsUpdate = true;
    floorTex.repeat.set(6, 6);
    floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: new THREE.Color(roomPhotos.floorColor),
      roughness: roomPhotos.floorRoughness ?? 0.62,
      metalness: 0.04,
    });
  } else {
    const floorTex = getProceduralTexture(settings.floorStyle || 'oak').clone();
    floorTex.needsUpdate = true;
    floorTex.repeat.set(6, 6);
    floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: settings.floorStyle === 'tile' ? 0.38 : 0.65,
      metalness: 0.04,
    });
  }

  const ceilingMat = new THREE.MeshStandardMaterial({
    color: useRoom && roomPhotos.ceilingColor ? new THREE.Color(roomPhotos.ceilingColor) : 0xfaf9f6,
    roughness: 0.92,
    side: THREE.DoubleSide,
  });

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x2c3036,
    roughness: 0.45,
    metalness: 0.15,
  });

  const doorFrameMat = new THREE.MeshStandardMaterial({
    color: 0xf0ede6,
    roughness: 0.6,
  });

  const doorLeafMat = new THREE.MeshStandardMaterial({
    color: 0x8f6240,
    roughness: 0.55,
    metalness: 0.04,
  });

  const handleMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    roughness: 0.25,
    metalness: 0.85,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8eef8,
    transparent: true,
    opacity: 0.34,
    roughness: 0.08,
    metalness: 0.1,
    reflectivity: 0.9,
    depthWrite: false,
  });

  const baseboardMat = new THREE.MeshStandardMaterial({
    color: 0xe8e5de,
    roughness: 0.65,
  });

  return {
    wallMat,
    floorMat,
    ceilingMat,
    frameMat,
    doorFrameMat,
    doorLeafMat,
    handleMat,
    glassMat,
    baseboardMat,
  };
}

/**
 * Builds the entire 3D house group, collision segments, and interactive door controllers.
 */
export function buildHouse3D(state) {
  const { walls, doors, windows, settings, roomPhotos } = state;
  const mats = createMaterials(settings, roomPhotos);

  const root = new THREE.Group();
  root.name = 'HouseModel';

  const wallsGroup = new THREE.Group();
  wallsGroup.name = 'Walls';
  const doorsGroup = new THREE.Group();
  doorsGroup.name = 'Doors';
  const windowsGroup = new THREE.Group();
  windowsGroup.name = 'Windows';
  const floorGroup = new THREE.Group();
  floorGroup.name = 'Floor';
  const ceilingGroup = new THREE.Group();
  ceilingGroup.name = 'Ceiling';

  root.add(wallsGroup, doorsGroup, windowsGroup, floorGroup, ceilingGroup);

  const colliders = []; // { x1, z1, x2, z2, halfThick }
  const doorControllers = [];

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let maxWallH = settings.wallHeight || 2.8;

  for (const wall of walls) {
    minX = Math.min(minX, wall.x1, wall.x2);
    maxX = Math.max(maxX, wall.x1, wall.x2);
    minZ = Math.min(minZ, wall.y1, wall.y2);
    maxZ = Math.max(maxZ, wall.y1, wall.y2);

    const dx = wall.x2 - wall.x1;
    const dz = wall.y2 - wall.y1;
    const len = Math.hypot(dx, dz);
    if (len < 0.08) continue;

    // Optional per-wall photo texture or per-wall accent paint color
    let activeWallMat = mats.wallMat;
    if (wall.photoUrl) {
      activeWallMat = new THREE.MeshStandardMaterial({
        map: getDataUrlTexture(wall.photoUrl, { wrap: false }),
        roughness: 0.78,
        metalness: 0.02,
      });
    } else if (wall.color) {
      const tex = getProceduralTexture('plaster').clone();
      tex.needsUpdate = true;
      activeWallMat = new THREE.MeshStandardMaterial({
        map: tex,
        color: new THREE.Color(wall.color),
        roughness: 0.85,
        metalness: 0.0,
      });
    }

    const ux = dx / len;
    const uz = dz / len;
    const angleY = -Math.atan2(dz, dx);
    const wallH = wall.height || settings.wallHeight || 2.8;
    const thick = wall.thickness || settings.wallThickness || 0.18;
    maxWallH = Math.max(maxWallH, wallH);

    // Collect all openings on this wall in local U coordinates [0..len]
    const openings = [];
    for (const d of doors) {
      if (d.wallId !== wall.id) continue;
      const center = d.t * len;
      const half = Math.min(d.width / 2, len / 2 - 0.04);
      openings.push({
        kind: 'door',
        data: d,
        u1: Math.max(0.02, center - half),
        u2: Math.min(len - 0.02, center + half),
        bottom: 0,
        top: Math.min(d.height || 2.1, wallH - 0.08),
      });
    }
    for (const w of windows) {
      if (w.wallId !== wall.id) continue;
      const center = w.t * len;
      const half = Math.min(w.width / 2, len / 2 - 0.04);
      const sill = Math.max(0.05, Math.min(w.sillHeight ?? 0.9, wallH - 0.4));
      const top = Math.min(sill + (w.height || 1.35), wallH - 0.08);
      openings.push({
        kind: 'window',
        data: w,
        u1: Math.max(0.02, center - half),
        u2: Math.min(len - 0.02, center + half),
        bottom: sill,
        top,
      });
    }

    openings.sort((a, b) => a.u1 - b.u1);

    // Helper to place a box aligned with this wall in local (uCenter, yCenter, widthU, heightY, depthZ)
    const addWallBox = (uStart, uEnd, yBottom, yTop, targetGroup, material, depth = thick, name = 'WallSeg') => {
      const segW = uEnd - uStart;
      const segH = yTop - yBottom;
      if (segW < 0.015 || segH < 0.015) return null;
      const uMid = (uStart + uEnd) / 2;
      const yMid = (yBottom + yTop) / 2;
      const geo = new THREE.BoxGeometry(segW, segH, depth);
      const mesh = new THREE.Mesh(geo, material === mats.wallMat ? activeWallMat : material);
      mesh.name = name;
      mesh.position.set(wall.x1 + ux * uMid, yMid, wall.y1 + uz * uMid);
      mesh.rotation.y = angleY;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.entity = { type: 'wall', id: wall.id };
      targetGroup.add(mesh);
      return mesh;
    };

    // Walk along wall U from 0 to len
    let cursor = 0;
    for (const op of openings) {
      const start = Math.max(cursor, op.u1);
      const end = Math.max(start, op.u2);

      // Solid wall segment before this opening
      if (start - cursor > 0.02) {
        addWallBox(cursor, start, 0, wallH, wallsGroup, mats.wallMat, thick, 'Wall');
        addWallBox(cursor, start, 0, 0.09, wallsGroup, mats.baseboardMat, thick + 0.02, 'Baseboard');
        colliders.push({
          x1: wall.x1 + ux * cursor,
          z1: wall.y1 + uz * cursor,
          x2: wall.x1 + ux * start,
          z2: wall.y1 + uz * start,
          halfThick: thick / 2,
        });
      }

      // Header / lintel above opening
      if (wallH - op.top > 0.02) {
        addWallBox(start, end, op.top, wallH, wallsGroup, mats.wallMat, thick, 'Lintel');
      }

      if (op.kind === 'window') {
        // Sill wall below window
        if (op.bottom > 0.02) {
          addWallBox(start, end, 0, op.bottom, wallsGroup, mats.wallMat, thick, 'SillWall');
          addWallBox(start, end, 0, 0.09, wallsGroup, mats.baseboardMat, thick + 0.02, 'Baseboard');
        }
        // Windows are solid colliders so you can't walk through glass
        colliders.push({
          x1: wall.x1 + ux * start,
          z1: wall.y1 + uz * start,
          x2: wall.x1 + ux * end,
          z2: wall.y1 + uz * end,
          halfThick: thick / 2,
        });

        buildWindowAssembly(
          windowsGroup,
          wall,
          ux,
          uz,
          angleY,
          start,
          end,
          op.bottom,
          op.top,
          thick,
          mats,
          op.data.id
        );
      } else if (op.kind === 'door') {
        const ctrl = buildDoorAssembly(
          doorsGroup,
          wall,
          ux,
          uz,
          angleY,
          start,
          end,
          op.top,
          thick,
          op.data,
          mats
        );
        doorControllers.push(ctrl);
      }

      cursor = Math.max(cursor, end);
    }

    // Remaining solid wall after last opening
    if (len - cursor > 0.02) {
      addWallBox(cursor, len, 0, wallH, wallsGroup, mats.wallMat, thick, 'Wall');
      addWallBox(cursor, len, 0, 0.09, wallsGroup, mats.baseboardMat, thick + 0.02, 'Baseboard');
      colliders.push({
        x1: wall.x1 + ux * cursor,
        z1: wall.y1 + uz * cursor,
        x2: wall.x1 + ux * len,
        z2: wall.y1 + uz * len,
        halfThick: thick / 2,
      });
    }
  }

  // Floor & Ceiling slabs covering the building footprint
  if (Number.isFinite(minX)) {
    const pad = 0.11;
    const fw = Math.max(2, maxX - minX + pad * 2);
    const fd = Math.max(2, maxZ - minZ + pad * 2);
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;

    if (mats.floorMat.map) {
      mats.floorMat.map.repeat.set(Math.max(1, fw / 2.2), Math.max(1, fd / 2.2));
    }

    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(fw, 0.12, fd), mats.floorMat);
    floorMesh.name = 'FloorSlab';
    floorMesh.position.set(cx, -0.06, cz);
    floorMesh.receiveShadow = true;
    floorMesh.userData.entity = { type: 'floor', id: 'floor' };
    floorGroup.add(floorMesh);

    const ceilingMesh = new THREE.Mesh(new THREE.BoxGeometry(fw, 0.1, fd), mats.ceilingMat);
    ceilingMesh.name = 'CeilingSlab';
    ceilingMesh.position.set(cx, maxWallH + 0.05, cz);
    ceilingMesh.receiveShadow = true;
    ceilingGroup.add(ceilingMesh);
    ceilingGroup.visible = settings.showCeiling;
  }

  // True-scale 3D furniture & solid colliders
  if (state.furniture && state.furniture.length > 0) {
    const builtFurn = buildFurnitureGroup(state.furniture);
    root.add(builtFurn.group);
    colliders.push(...builtFurn.colliders);
  }

  const bounds = Number.isFinite(minX)
    ? { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, maxWallH }
    : { minX: -4, maxX: 4, minZ: -4, maxZ: 4, cx: 0, cz: 0, maxWallH: 2.8 };

  return {
    root,
    ceilingGroup,
    colliders,
    doorControllers,
    bounds,
  };
}

function buildWindowAssembly(targetGroup, wall, ux, uz, angleY, u1, u2, yBottom, yTop, thick, mats, winId) {
  const width = u2 - u1;
  const height = yTop - yBottom;
  if (width < 0.1 || height < 0.1) return;

  const winGroup = new THREE.Group();
  winGroup.name = 'Window';
  winGroup.userData.entity = { type: 'window', id: winId };
  const uMid = (u1 + u2) / 2;
  winGroup.position.set(wall.x1 + ux * uMid, yBottom + height / 2, wall.y1 + uz * uMid);
  winGroup.rotation.y = angleY;

  const frameThick = 0.055;
  const frameDepth = thick + 0.03;

  // Bottom sill ledge (slightly wider & deeper)
  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.08, frameThick, frameDepth + 0.06),
    mats.frameMat
  );
  sill.position.y = -height / 2 + frameThick / 2;
  sill.castShadow = true;
  sill.receiveShadow = true;
  winGroup.add(sill);

  // Top frame
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(width, frameThick, frameDepth), mats.frameMat);
  topBar.position.y = height / 2 - frameThick / 2;
  winGroup.add(topBar);

  // Left & right jambs
  const leftBar = new THREE.Mesh(new THREE.BoxGeometry(frameThick, height, frameDepth), mats.frameMat);
  leftBar.position.x = -width / 2 + frameThick / 2;
  const rightBar = leftBar.clone();
  rightBar.position.x = width / 2 - frameThick / 2;
  winGroup.add(leftBar, rightBar);

  // Center mullion if wide enough
  if (width > 0.9) {
    const mullion = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, height - frameThick * 2, 0.05),
      mats.frameMat
    );
    winGroup.add(mullion);
  }

  // Glass pane
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(width - frameThick * 1.8, height - frameThick * 1.8, 0.018),
    mats.glassMat
  );
  glass.name = 'WindowGlass';
  winGroup.add(glass);

  targetGroup.add(winGroup);
}

function buildDoorAssembly(targetGroup, wall, ux, uz, angleY, u1, u2, yTop, thick, doorData, mats) {
  const width = u2 - u1;
  const height = yTop;
  const style = doorData.style || 'single';

  const doorRoot = new THREE.Group();
  doorRoot.name = `Door_${style}_${doorData.id}`;
  doorRoot.userData.entity = { type: 'door', id: doorData.id };
  const uMid = (u1 + u2) / 2;
  doorRoot.position.set(wall.x1 + ux * uMid, 0, wall.y1 + uz * uMid);
  doorRoot.rotation.y = angleY;

  const jambW = 0.045;
  const jambDepth = thick + 0.03;

  // Frame jambs & top header
  const leftJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, height, jambDepth), mats.doorFrameMat);
  leftJamb.position.set(-width / 2 + jambW / 2, height / 2, 0);
  const rightJamb = new THREE.Mesh(new THREE.BoxGeometry(jambW, height, jambDepth), mats.doorFrameMat);
  rightJamb.position.set(width / 2 - jambW / 2, height / 2, 0);
  const topJamb = new THREE.Mesh(new THREE.BoxGeometry(width, jambW, jambDepth), mats.doorFrameMat);
  topJamb.position.set(0, height - jambW / 2, 0);
  doorRoot.add(leftJamb, rightJamb, topJamb);

  const innerW = Math.max(0.3, width - jambW * 2);
  const leafH = Math.max(0.5, height - jambW - 0.015);
  const leafThick = 0.044;
  const interactMeshes = [];
  let applyProgress = () => {};

  const addLeafWithHandle = (parent, leafW, leafDir, mat) => {
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, leafThick), mat);
    leaf.name = 'DoorLeaf';
    leaf.position.set((leafW / 2) * leafDir, leafH / 2 + 0.008, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.userData.doorId = doorData.id;
    parent.add(leaf);
    interactMeshes.push(leaf);

    const handleOffsetX = Math.max(0.08, leafW - 0.1) * leafDir;
    const handleGeo = new THREE.BoxGeometry(0.1, 0.024, 0.024);
    const handleFront = new THREE.Mesh(handleGeo, mats.handleMat);
    handleFront.position.set(handleOffsetX, 1.02, leafThick / 2 + 0.028);
    handleFront.userData.doorId = doorData.id;
    const handleBack = handleFront.clone();
    handleBack.position.z = -(leafThick / 2 + 0.028);
    handleBack.userData.doorId = doorData.id;
    const spindle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, leafThick + 0.056, 8),
      mats.handleMat
    );
    spindle.rotation.x = Math.PI / 2;
    spindle.position.set(handleOffsetX + 0.035 * leafDir, 1.02, 0);
    spindle.userData.doorId = doorData.id;
    parent.add(handleFront, handleBack, spindle);
    interactMeshes.push(handleFront, handleBack, spindle);
  };

  if (style === 'closet') {
    // Sliding bypass closet doors: top metal track + 2 overlapping offset panels with recessed pulls
    const closetMat = new THREE.MeshStandardMaterial({ color: 0xebe7df, roughness: 0.58 });
    const track = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.035, 0.095), mats.frameMat);
    track.position.set(0, height - jambW - 0.018, 0);
    doorRoot.add(track);

    const panelW = innerW * 0.53;
    const zOff = 0.028;

    const backPanel = new THREE.Mesh(new THREE.BoxGeometry(panelW, leafH, 0.036), closetMat);
    backPanel.name = 'ClosetPanelBack';
    backPanel.position.set(-innerW / 2 + panelW / 2, leafH / 2 + 0.008, -zOff);
    backPanel.castShadow = true;
    backPanel.receiveShadow = true;
    backPanel.userData.doorId = doorData.id;
    doorRoot.add(backPanel);
    interactMeshes.push(backPanel);

    const frontGroup = new THREE.Group();
    frontGroup.name = 'ClosetPanelFront';
    const closedX = innerW / 2 - panelW / 2;
    const openX = -innerW / 2 + panelW / 2 + 0.06;
    frontGroup.position.set(closedX, 0, zOff);

    const frontPanel = new THREE.Mesh(new THREE.BoxGeometry(panelW, leafH, 0.036), closetMat);
    frontPanel.position.set(0, leafH / 2 + 0.008, 0);
    frontPanel.castShadow = true;
    frontPanel.receiveShadow = true;
    frontPanel.userData.doorId = doorData.id;
    frontGroup.add(frontPanel);
    interactMeshes.push(frontPanel);

    // Subtle vertical pull handles on front & back of sliding panel
    const pullF = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.16, 0.02), mats.frameMat);
    pullF.position.set(panelW / 2 - 0.09, 1.05, 0.024);
    pullF.userData.doorId = doorData.id;
    const pullB = pullF.clone();
    pullB.position.z = -0.024;
    pullB.userData.doorId = doorData.id;
    frontGroup.add(pullF, pullB);
    interactMeshes.push(pullF, pullB);

    doorRoot.add(frontGroup);

    applyProgress = (p) => {
      frontGroup.position.x = closedX + (openX - closedX) * p;
    };
  } else if (style === 'double') {
    // Symmetrical double hinged doors meeting in the center
    const singleLeafW = Math.max(0.22, innerW / 2 - 0.008);
    const swingDir = doorData.swingDir || 1;

    const leftPivot = new THREE.Group();
    leftPivot.name = 'DoorPivotLeft';
    leftPivot.position.set(-width / 2 + jambW, 0, 0);
    addLeafWithHandle(leftPivot, singleLeafW, 1, mats.doorLeafMat);
    doorRoot.add(leftPivot);

    const rightPivot = new THREE.Group();
    rightPivot.name = 'DoorPivotRight';
    rightPivot.position.set(width / 2 - jambW, 0, 0);
    addLeafWithHandle(rightPivot, singleLeafW, -1, mats.doorLeafMat);
    doorRoot.add(rightPivot);

    const openRad = Math.PI * 0.52;
    applyProgress = (p) => {
      leftPivot.rotation.y = -swingDir * openRad * p;
      rightPivot.rotation.y = swingDir * openRad * p;
    };
  } else {
    // Single hinged door
    const leafW = Math.max(0.25, innerW - 0.01);
    const hingeAtEnd = doorData.hingeSide === 'end';
    const pivot = new THREE.Group();
    pivot.name = 'DoorPivot';
    pivot.position.set(hingeAtEnd ? width / 2 - jambW : -width / 2 + jambW, 0, 0);
    addLeafWithHandle(pivot, leafW, hingeAtEnd ? -1 : 1, mats.doorLeafMat);
    doorRoot.add(pivot);

    const swingSign = (doorData.swingDir || 1) * (hingeAtEnd ? 1 : -1);
    const openAngle = swingSign * (Math.PI * 0.52);
    applyProgress = (p) => {
      pivot.rotation.y = openAngle * p;
    };
  }

  targetGroup.add(doorRoot);

  // World-space collider when closed
  const collider = {
    x1: wall.x1 + ux * u1,
    z1: wall.y1 + uz * u1,
    x2: wall.x1 + ux * u2,
    z2: wall.y1 + uz * u2,
    halfThick: thick / 2,
  };

  return {
    id: doorData.id,
    style,
    interactMeshes,
    isOpen: false,
    currentOpen: 0,
    targetOpen: 0,
    applyProgress,
    collider,
    worldCenter: new THREE.Vector3(wall.x1 + ux * uMid, 1.15, wall.y1 + uz * uMid),
  };
}
