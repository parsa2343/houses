/**
 * True-scale 3D Furniture Builder (Three.js).
 * Generates clean, detailed procedural architectural furniture meshes at exact
 * width x depth x height meters, applies optional sampled product photo textures,
 * supports imported .glb models via GLTFLoader (auto-scaled to true dimensions),
 * and returns 2D collision segments for solid pieces.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

export function buildFurnitureGroup(furnitureList = []) {
  const group = new THREE.Group();
  group.name = 'Furniture';
  const colliders = [];

  for (const item of furnitureList) {
    const obj = buildSingleFurniture(item);
    obj.name = item.name || item.category;
    obj.userData.entity = { type: 'furniture', id: item.id };
    obj.position.set(item.x, 0, item.y);
    // 2D rotation clockwise matches Three.js negative Y rotation
    obj.rotation.y = -(item.rotation || 0);
    group.add(obj);

    // Add 2D collision box for solid pieces (rugs are walkable!)
    if (item.category !== 'rug') {
      const hw = item.width / 2;
      const hd = item.depth / 2;
      const rot = item.rotation || 0;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const corners = [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ].map(([lx, ly]) => ({
        x: item.x + lx * cos - ly * sin,
        z: item.y + lx * sin + ly * cos,
      }));
      for (let i = 0; i < 4; i++) {
        const a = corners[i];
        const b = corners[(i + 1) % 4];
        colliders.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z, halfThick: 0.03 });
      }
    }
  }

  return { group, colliders };
}

function buildSingleFurniture(item) {
  const w = Math.max(0.15, item.width || 1.2);
  const d = Math.max(0.15, item.depth || 0.8);
  const h = Math.max(0.015, item.height || 0.75);

  const root = new THREE.Group();

  // Custom imported .glb 3D model, auto-scaled to exact W x D x H
  if (item.category === 'glb' && item.glbDataUrl) {
    const placeholder = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: item.color || 0x8b8378, transparent: true, opacity: 0.35 })
    );
    placeholder.position.y = h / 2;
    root.add(placeholder);

    gltfLoader.load(
      item.glbDataUrl,
      (gltf) => {
        root.remove(placeholder);
        placeholder.geometry.dispose();
        placeholder.material.dispose();

        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        if (size.x > 1e-4 && size.y > 1e-4 && size.z > 1e-4) {
          model.scale.set(w / size.x, h / size.y, d / size.z);
          // Recompute bounds after scaling so base sits flush at y = 0 and centered at (0,0)
          const scaledBox = new THREE.Box3().setFromObject(model);
          const scaledCenter = new THREE.Vector3();
          scaledBox.getCenter(scaledCenter);
          model.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);
        }

        model.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
          }
        });
        root.add(model);
      },
      undefined,
      (err) => {
        console.warn('Failed to load .glb furniture:', err);
      }
    );
    return root;
  }

  // Shared materials
  let mainMat;
  if (item.textureUrl) {
    const tex = texLoader.load(item.textureUrl);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    mainMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, metalness: 0.03 });
  } else {
    mainMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(item.color || '#7d756d'),
      roughness: 0.76,
      metalness: 0.04,
    });
  }

  const legMat = new THREE.MeshStandardMaterial({ color: 0x3b312a, roughness: 0.55, metalness: 0.12 });
  const linenMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.9 });
  const cushionMat = mainMat.clone();

  const addBox = (bw, bh, bd, x, y, z, mat = mainMat) => {
    if (bw <= 0.005 || bh <= 0.005 || bd <= 0.005) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
    m.position.set(x, y, z);
    m.castShadow = item.category !== 'rug';
    m.receiveShadow = true;
    root.add(m);
    return m;
  };

  if (item.category === 'rug') {
    addBox(w, Math.max(0.012, h), d, 0, Math.max(0.006, h / 2), 0, mainMat);
    return root;
  }

  if (item.category === 'sofa' || item.category === 'chair') {
    const legH = Math.min(0.14, h * 0.18);
    const seatH = h * 0.48;
    const armW = Math.min(0.18, w * 0.16);
    const backD = Math.min(0.22, d * 0.26);

    // Legs
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBox(0.05, legH, 0.05, sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.08), legMat);
      }
    }
    // Base + seat cushion
    addBox(w - armW * 2, seatH - legH, d - backD * 0.3, 0, legH + (seatH - legH) / 2, backD * 0.15, cushionMat);
    // Backrest (at -Z so facing +Z)
    addBox(w, h - legH, backD, 0, legH + (h - legH) / 2, -d / 2 + backD / 2, mainMat);
    // Left & right armrests
    const armH = h * 0.72 - legH;
    addBox(armW, armH, d, -w / 2 + armW / 2, legH + armH / 2, 0, mainMat);
    addBox(armW, armH, d, w / 2 - armW / 2, legH + armH / 2, 0, mainMat);
    return root;
  }

  if (item.category === 'sectional') {
    const legH = Math.min(0.12, h * 0.16);
    const seatH = h * 0.48;
    const mainD = Math.min(0.95, d * 0.56);
    const chaiseW = Math.min(1.0, w * 0.38);
    const backD = 0.2;
    const armW = 0.16;

    // Main sofa bar along back (-Z)
    addBox(w, seatH - legH, mainD, 0, legH + (seatH - legH) / 2, -d / 2 + mainD / 2, cushionMat);
    addBox(w, h - legH, backD, 0, legH + (h - legH) / 2, -d / 2 + backD / 2, mainMat);
    // Chaise extension on left (-X)
    addBox(chaiseW, seatH - legH, d - mainD, -w / 2 + chaiseW / 2, legH + (seatH - legH) / 2, -d / 2 + mainD + (d - mainD) / 2, cushionMat);
    // Armrests
    const armH = h * 0.7 - legH;
    addBox(armW, armH, d, -w / 2 + armW / 2, legH + armH / 2, 0, mainMat);
    addBox(armW, armH, mainD, w / 2 - armW / 2, legH + armH / 2, -d / 2 + mainD / 2, mainMat);
    return root;
  }

  if (item.category === 'bed') {
    const frameH = Math.min(0.32, h * 0.32);
    const mattH = Math.min(0.26, h * 0.28);
    const headD = 0.1;

    // Platform frame
    addBox(w, frameH, d, 0, frameH / 2, 0, legMat);
    // Headboard at -Z
    addBox(w, h, headD, 0, h / 2, -d / 2 + headD / 2, mainMat);
    // Mattress
    addBox(w - 0.08, mattH, d - headD - 0.06, 0, frameH + mattH / 2, headD / 2, linenMat);
    // Blanket / throw on lower 60% of bed
    addBox(w - 0.05, mattH * 0.35, (d - headD) * 0.62, 0, frameH + mattH + 0.01, d * 0.18, mainMat);
    // Two pillows
    const pw = Math.min(0.62, w * 0.4);
    addBox(pw, 0.14, 0.38, -w * 0.23, frameH + mattH + 0.07, -d / 2 + headD + 0.26, linenMat);
    addBox(pw, 0.14, 0.38, w * 0.23, frameH + mattH + 0.07, -d / 2 + headD + 0.26, linenMat);
    return root;
  }

  if (item.category === 'round-table') {
    const topH = 0.045;
    const radius = Math.min(w, d) / 2;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, topH, 32), mainMat);
    top.position.y = h - topH / 2;
    top.castShadow = true;
    top.receiveShadow = true;
    root.add(top);

    // Pedestal column + base
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.16, radius * 0.22, h - topH, 20), legMat);
    ped.position.y = (h - topH) / 2;
    ped.castShadow = true;
    root.add(ped);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.52, radius * 0.56, 0.04, 24), legMat);
    base.position.y = 0.02;
    root.add(base);
    return root;
  }

  if (item.category === 'table' || item.category === 'desk' || item.category === 'coffee-table') {
    const topH = 0.045;
    addBox(w, topH, d, 0, h - topH / 2, 0, mainMat);
    const legW = 0.05;
    const legH = h - topH;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addBox(legW, legH, legW, sx * (w / 2 - 0.06), legH / 2, sz * (d / 2 - 0.06), legMat);
      }
    }
    return root;
  }

  if (item.category === 'bookshelf') {
    const sideT = 0.035;
    const shelves = Math.max(3, Math.round(h / 0.38));
    // Left, right, back panels
    addBox(sideT, h, d, -w / 2 + sideT / 2, h / 2, 0, mainMat);
    addBox(sideT, h, d, w / 2 - sideT / 2, h / 2, 0, mainMat);
    addBox(w, h, 0.02, 0, h / 2, -d / 2 + 0.01, mainMat);
    // Horizontal shelves
    for (let i = 0; i <= shelves; i++) {
      const sy = (i / shelves) * (h - sideT) + sideT / 2;
      addBox(w - sideT * 2, sideT, d, 0, sy, 0, mainMat);
    }
    return root;
  }

  // TV stand / cabinet / generic piece
  const legH = Math.min(0.12, h * 0.2);
  addBox(w, h - legH, d, 0, legH + (h - legH) / 2, 0, mainMat);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(0.045, legH, 0.045, sx * (w / 2 - 0.07), legH / 2, sz * (d / 2 - 0.07), legMat);
    }
  }
  return root;
}
