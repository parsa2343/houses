/**
 * Converts 2D walls, doors and windows into 3D: wall pieces with true openings, room-shaped floors and
 * ceilings, hinged and sliding doors, furniture, and 2D collision segments.
 * Every wall piece carries userData.cut so the viewer can slice away whatever hides the room.
 */

import { atticOf } from '../geometry/slopes.js';
import * as THREE from 'three';
import { paintOf } from '../geometry/faces.js';
import { standing } from '../geometry/fit.js';
import { stairsOf } from '../geometry/storeys.js';
import { SLAB, endsOf, openingOf } from '../furniture/stairs.js';
import { itemSlots } from '../furniture/catalog.js';
import { buildFurniture, buildFurnitureGroup, placeFurniture } from './furnitureBuilder.js';
import { floorMaterial, wallMaterial, slotMaterial, imageTexture } from './materials.js';
import { hasOutside } from './outside.js';
import { shaftsOnGlass } from './lightShader.js';
import { metricUV } from './partMesh.js';
import { makeHandle, makeLeaf } from './doorLeaf.js';
import { buildWallGraph, detectRooms, pointInPolygon, sidesOf } from '../geometry/rooms.js';

/** Saved name and finishes for a detected room, matched by the point they were set at. */
export const roomMeta = (state, room) => (state.roomMeta || []).find((m) => pointInPolygon(m.x, m.y, room.poly)) || null;

/** Panes are unlit, so lamps leave no glare over the view; the viewer sets how clear they are. */
export const windowGlass = shaftsOnGlass(new THREE.MeshBasicMaterial({ color: 0xd9e8ee, transparent: true, opacity: 0.35, depthWrite: false }));
windowGlass.userData.shared = true;

function createMaterials(settings, photos) {
  const photo = photos?.enabled ? photos : null;
  const photoMat = (url, metres, roughness) => new THREE.MeshStandardMaterial({ map: imageTexture(url, metres), roughness });
  return {
    wallMat: !settings.wallColor && photo?.useTextures && photo.wallTextureUrl
      ? photoMat(photo.wallTextureUrl, 1.2, 0.9)
      : wallMaterial(settings.wallStyle, settings.wallColor || photo?.wallColor),
    floorMat: !settings.floorColor && photo?.useTextures && photo.floorTextureUrl
      ? photoMat(photo.floorTextureUrl, 1.2, photo.floorRoughness ?? 0.62)
      : floorMaterial(settings.floorStyle, settings.floorColor || photo?.floorColor),
    ceilingMat: new THREE.MeshStandardMaterial({ color: photo?.ceilingColor || '#faf9f6', roughness: 0.95, side: THREE.DoubleSide }),
    frameMat: slotMaterial({ kind: 'painted', color: settings.windowFrame || '#34383c' }),
    casing: Boolean(settings.casing),
    doorFrameMat: slotMaterial({ kind: 'painted', color: '#f3f0ea' }),
    doorLeafMat: slotMaterial({ kind: 'painted', color: '#efebe3' }),
    handleMat: slotMaterial({ kind: 'metal', color: '#4a4640' }),
    glassMat: windowGlass,
    baseboardMat: slotMaterial({ kind: 'painted', color: '#f3f0ea' }),
  };
}

/** How far to run a wall past its end so that corners close, for walls meeting at any angle. */
function cornerExtension(wall, atEnd, walls) {
  const [x, y, ox, oy] = atEnd ? [wall.x2, wall.y2, wall.x1, wall.y1] : [wall.x1, wall.y1, wall.x2, wall.y2];
  const len = Math.hypot(x - ox, y - oy) || 1;
  const d = [(x - ox) / len, (y - oy) / len];
  let ext = 0;
  for (const w of walls) {
    if (w === wall) continue;
    for (const [ax, ay, bx, by] of [[w.x1, w.y1, w.x2, w.y2], [w.x2, w.y2, w.x1, w.y1]]) {
      if (Math.hypot(ax - x, ay - y) > 0.06) continue;
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const turn = Math.acos(Math.max(-1, Math.min(1, (d[0] * (bx - ax)) / l + (d[1] * (by - ay)) / l)));
      ext = Math.max(ext, Math.min(1.2, Math.tan(turn / 2)) * ((w.thickness || 0.18) / 2));
    }
  }
  return Math.max(0, ext - 0.004); // with the 2 mm overlap, stops just inside the face it meets, or its edge shows as a dashed line
}

/** The part of an outline inside a convex one, drawn in by half a millimetre so that it can be cut out as a hole. */
function clip(outline, convex) {
  const cx = convex.reduce((s, p) => s + p.x / convex.length, 0);
  const cy = convex.reduce((s, p) => s + p.y / convex.length, 0);
  let out = outline;
  convex.forEach((a, i) => {
    const b = convex[(i + 1) % convex.length];
    const side = (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const way = Math.sign(side({ x: cx, y: cy }));
    if (!way) return;
    const from = out;
    out = [];
    from.forEach((p, k) => {
      const q = from[(k + 1) % from.length];
      const [u, v] = [side(p) * way, side(q) * way];
      if (u >= 0) out.push(p);
      if ((u > 0 && v < 0) || (u < 0 && v > 0)) { const t = u / (u - v); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
    });
  });
  out = out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p.x - q.x, p.y - q.y) > 0.002; });
  const [w, d] = ['x', 'y'].map((k) => Math.max(...out.map((p) => p[k])) - Math.min(...out.map((p) => p[k])));
  if (out.length < 3 || w < 0.01 || d < 0.01) return [];
  const [mx, my] = ['x', 'y'].map((k) => (Math.max(...out.map((p) => p[k])) + Math.min(...out.map((p) => p[k]))) / 2);
  return out.map((p) => ({ x: p.x - Math.sign(p.x - mx) * 0.0005, y: p.y - Math.sign(p.y - my) * 0.0005 }));
}

function flatGeometry(poly, y, faceDown = false, holes = []) {
  const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, p.y)));
  shape.holes = holes.map((q) => new THREE.Path(q.map((p) => new THREE.Vector2(p.x, p.y))));
  const g = new THREE.ShapeGeometry(shape); // UVs are x, y in metres
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  if (!faceDown) { const i = g.index.array; for (let k = 0; k < i.length; k += 3) [i[k], i[k + 1]] = [i[k + 1], i[k]]; }
  g.computeVertexNormals();
  return g;
}

/**
 * Builds the house group, collision segments, door controllers and detected rooms.
 */
const capMats = new WeakMap();

/** A flat piece of a sloped ceiling. */
function leaning(poly, height, holes) {
  const g = flatGeometry(poly, 0, true, holes);
  const { position: p } = g.attributes;
  for (let i = 0; i < p.count; i++) p.setY(i, height({ x: p.getX(i), y: p.getZ(i) }));
  g.computeVertexNormals();
  return g;
}

export function buildHouse3D(state, { furniture = true, onReady } = {}) {
  const { walls, doors, windows, settings, roomPhotos } = state;
  const mats = createMaterials(settings, roomPhotos);

  const root = new THREE.Group();
  root.name = 'HouseModel';
  const group = (name) => { const g = new THREE.Group(); g.name = name; root.add(g); return g; };
  const wallsGroup = group('Walls');
  const doorsGroup = group('Doors');
  const windowsGroup = group('Windows');
  const floorGroup = group('Floor');
  const ceilingGroup = group('Ceiling');

  const colliders = []; // { x1, z1, x2, z2, halfThick }
  const doorControllers = [];
  const { cuts } = buildWallGraph(walls);
  const rooms = detectRooms(walls);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let maxWallH = walls.length ? 0 : settings.wallHeight || 2.8;
  const attic = atticOf(state, state.level || 0, Math.max(1, state.levels?.length || 1), settings);

  for (const wall of walls) {
    minX = Math.min(minX, wall.x1, wall.x2);
    maxX = Math.max(maxX, wall.x1, wall.x2);
    minZ = Math.min(minZ, wall.y1, wall.y2);
    maxZ = Math.max(maxZ, wall.y1, wall.y2);

    const dx = wall.x2 - wall.x1;
    const dz = wall.y2 - wall.y1;
    const len = Math.hypot(dx, dz);
    if (len < 0.08) continue;

    const ux = dx / len;
    const uz = dz / len;
    const angleY = -Math.atan2(dz, dx);
    const wallH = wall.height || settings.wallHeight || 2.8;
    const thick = wall.thickness || settings.wallThickness || 0.18;
    maxWallH = Math.max(maxWallH, wallH);

    let bodyMat = mats.wallMat;
    if (wall.photoUrl) bodyMat = new THREE.MeshStandardMaterial({ map: imageTexture(wall.photoUrl), roughness: 0.85 });
    else if (wall.color) bodyMat = wallMaterial('plaster', wall.color);

    const painted = paintOf(wall, rooms);

    // Openings in local wall coordinates [0..len]
    const openings = [];
    for (const d of doors) {
      if (d.wallId !== wall.id) continue;
      if (d.style === 'open') { openings.push({ kind: 'door', data: d, u1: Math.max(0, d.t * len - d.width / 2), u2: Math.min(len, d.t * len + d.width / 2), bottom: 0, top: wallH }); continue; }
      const half = Math.min(d.width / 2, len / 2 - 0.04);
      openings.push({ kind: 'door', data: d, u1: Math.max(0.02, d.t * len - half), u2: Math.min(len - 0.02, d.t * len + half), bottom: 0, top: Math.min(d.height || 2.1, wallH - 0.08) });
    }
    for (const w of windows) {
      if (w.wallId !== wall.id) continue;
      const half = Math.min(w.width / 2, len / 2 - 0.04);
      const sill = Math.max(0.05, Math.min(w.sillHeight ?? 0.9, wallH - 0.4));
      openings.push({ kind: 'window', data: w, u1: Math.max(0.02, w.t * len - half), u2: Math.min(len - 0.02, w.t * len + half), bottom: sill, top: Math.min(sill + (w.height || 1.35), wallH - 0.08) });
    }
    openings.sort((a, b) => a.u1 - b.u1);
    if (attic) for (const op of openings) {
      if (op.data.style === 'open') continue;
      const low = Math.min(...[op.u1 + 0.02, op.u2 - 0.02].map((u) => attic.at(wall.x1 + ux * u, wall.y1 + uz * u)));
      op.top = Math.max(0.5, Math.min(op.top, low - 0.06));
      if (op.kind === 'window') op.bottom = Math.max(0.05, Math.min(op.bottom, op.top - 0.4));
    }

    const addBox = (u1, u2, y1, y2, mat, depth, kind) => {
      if (u2 - u1 < 0.004 || y2 - y1 < 0.004) return;
      const uMid = (u1 + u2) / 2;
      const yMid = (y1 + y2) / 2;
      const geo = metricUV(new THREE.BoxGeometry(u2 - u1 + 0.004, y2 - y1, depth), 0); // overlaps its neighbours by 2 mm
      // Its two long faces, where they are painted apart from the rest
      const own = mat === bodyMat ? [painted(1, uMid), painted(-1, uMid)] : null;
      const faces = own?.some(Boolean) ? own : null;
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i) + uMid;
        const v = uv.getY(i) + yMid;
        if (wall.photoUrl && mat === bodyMat && !(faces && i >= 16 && faces[i < 20 ? 0 : 1])) uv.setXY(i, u / len, v / wallH);
        else uv.setXY(i, u, v);
      }
      // Under a sloped ceiling the top of a wall follows it
      if (attic && kind !== 'Baseboard') {
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) {
          if (p.getY(i) < 0) continue;
          const [lx, lz] = [uMid + p.getX(i) - Math.sign(p.getX(i)) * Math.min(0.012, (u2 - u1) / 4), p.getZ(i)];
          const y = Math.max(y1 + 0.001, Math.min(y2, attic.at(wall.x1 + ux * lx - uz * lz, wall.y1 + uz * lx + ux * lz) + 0.012));
          if (i < 8 || i >= 16) uv.setY(i, uv.getY(i) - (y2 - y));
          p.setY(i, y - yMid);
        }
        geo.computeVertexNormals();
      }
      // End faces lose depth ties with the neighbouring piece, or they flicker through at every joint
      geo.clearGroups();
      if (faces) { geo.addGroup(12, 12, 0); geo.addGroup(24, 6, 2); geo.addGroup(30, 6, 3); } else geo.addGroup(12, 24, 0);
      geo.addGroup(0, 12, 1);
      let cap = capMats.get(mat);
      if (!cap) { cap = mat.clone(); cap.defines = { ...mat.defines }; Object.assign(cap, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 60 }); capMats.set(mat, cap); }
      const mesh = new THREE.Mesh(geo, [mat, cap, ...(faces || []).map((c) => (c ? wallMaterial('plaster', c) : mat))]);
      mesh.name = kind;
      mesh.position.set(wall.x1 + ux * uMid, yMid, wall.y1 + uz * uMid);
      mesh.rotation.y = angleY;
      mesh.castShadow = kind !== 'Baseboard';
      mesh.receiveShadow = true;
      mesh.userData.entity = { type: 'wall', id: wall.id };
      mesh.userData.cut = { wallId: wall.id, u: Math.max(0.01, Math.min(len - 0.01, uMid)), y1, y2 };
      wallsGroup.add(mesh);
    };
    const collide = (u1, u2) => colliders.push({ x1: wall.x1 + ux * u1, z1: wall.y1 + uz * u1, x2: wall.x1 + ux * u2, z2: wall.y1 + uz * u2, halfThick: thick / 2 });
    const splits = [...(cuts.get(wall.id) || []), ...(attic?.bends(wall) || [])].sort((a, b) => a - b);
    const extA = cornerExtension(wall, false, walls);
    const extB = cornerExtension(wall, true, walls);

    // A full-height run, split where other walls meet it so each room can be cut away on its own
    const solid = (a, b) => {
      if (b - a < 0.004) return;
      const at = [a, ...splits.filter((u) => u > a + 0.03 && u < b - 0.03), b];
      for (let i = 1; i < at.length; i++) {
        const u1 = at[i - 1] <= 0.001 ? -extA : at[i - 1];
        const u2 = at[i] >= len - 0.001 ? len + extB : at[i];
        addBox(u1, u2, 0, wallH, bodyMat, thick, 'Wall');
        addBox(at[i - 1], at[i], 0, 0.09, mats.baseboardMat, thick + 0.024, 'Baseboard');
      }
      collide(a, b);
    };

    let cursor = 0;
    for (const op of openings) {
      const start = Math.max(cursor, op.u1);
      const end = Math.max(start, op.u2);
      solid(cursor, start);
      addBox(start, end, op.top, wallH, bodyMat, thick, 'Lintel');
      const cut = { wallId: wall.id, u: (start + end) / 2, opening: true };
      if (op.kind === 'window') {
        addBox(start, end, 0, op.bottom, bodyMat, thick, 'SillWall');
        addBox(start, end, 0, 0.09, mats.baseboardMat, thick + 0.024, 'Baseboard');
        collide(start, end);
        const g = buildWindowAssembly(windowsGroup, wall, ux, uz, angleY, start, end, op.bottom, op.top, thick, mats, op.data);
        if (g) g.userData.cut = cut;
      } else {
        const mid = (start + end) / 2;
        const sides = sidesOf(rooms, wall.x1 + ux * mid, wall.y1 + uz * mid, -uz, ux, thick / 2 + 0.2).map((r) => r?.id ?? null);
        const front = sides.filter(Boolean).length === 1 && hasOutside(state);
        // A door to a balcony is one pane of glass in a frame
        const style = op.data.balcony?.high && ['single', 'french'].includes(op.data.style) ? 'glass' : op.data.style;
        const ctrl = buildDoorAssembly(doorsGroup, wall, ux, uz, angleY, start, end, op.top, thick, { ...op.data, style, inside: sides[0] ? 1 : -1 }, front && !['french', 'glass', 'patio', 'garage'].includes(style) ? { ...mats, doorLeafMat: slotMaterial({ kind: 'painted', color: settings.look?.doorColor || '#2f3d38' }) } : mats);
        ctrl.root.userData.cut = cut;
        // A door with the outdoors on one side is an entrance: it opens only where there is an outside
        ctrl.sides = sides;
        ctrl.entrance = ctrl.sides.filter(Boolean).length === 1;
        doorControllers.push(ctrl);
      }
      cursor = Math.max(cursor, end);
    }
    solid(cursor, len);
  }

  if (attic) maxWallH = attic.H;
  // Stairs up from here open the ceiling, stairs up from the storey below open the floor
  const levels = state.levels || [];
  const down = stairsOf(levels[(state.level || 0) - 1]);
  const up = levels[(state.level || 0) + 1] ? stairsOf(state) : [];
  // An opening that runs on into the next room (no wall between) is cut into both floors
  const holesIn = (r, s) => {
    const pts = openingOf(s).map((e) => e.a);
    if (pts.every((p) => pointInPolygon(p.x, p.y, r.outer))) return [pts];
    if (!pts.every((p) => rooms.some((q) => pointInPolygon(p.x, p.y, q.outer)))) return [];
    const m = pts.length === 6 && { x: pts[1].x + pts[5].x - pts[0].x, y: pts[1].y + pts[5].y - pts[0].y };
    return (m ? [[pts[0], pts[1], m, pts[5]], [pts[4], m, pts[2], pts[3]]] : [pts]).map((q) => clip(r.outer, q)).filter((q) => q.length > 2);
  };
  const holesFor = (r, list) => list.flatMap((s) => holesIn(r, s));
  const wells = buildWells({ state, up, down, rooms, walls, ceilingAt: maxWallH, mats });
  root.add(wells.above, wells.below);

  // Floors and ceilings follow the rooms; a plan with no closed room falls back to its bounding box
  if (Number.isFinite(minX)) {
    const areas = rooms.length ? rooms : [{ id: null, outer: [{ x: minX, y: minZ }, { x: maxX, y: minZ }, { x: maxX, y: maxZ }, { x: minX, y: maxZ }] }];
    const noWall = walls.filter((w) => !standing(state).includes(w));
    for (const r of areas) {
      const meta = r.id && roomMeta(state, r);
      const mat = meta?.floorStyle || meta?.floorColor ? floorMaterial(meta.floorStyle || settings.floorStyle, meta.floorColor) : mats.floorMat;
      const floor = new THREE.Mesh(flatGeometry(r.outer, 0, false, holesFor(r, down)), mat);
      floor.name = 'Floor';
      floor.receiveShadow = true;
      floor.userData.entity = { type: 'floor', id: r.id || 'floor' };
      floor.userData.roomId = r.id;
      floorGroup.add(floor);
      if (attic) {
        for (const part of attic.parts) {
          const poly = clip(r.outer, part.pts);
          if (poly.length < 3) continue;
          const m = new THREE.Mesh(leaning(poly, part.y, part.holes.filter((q) => attic.holds(q, poly))), mats.ceilingMat);
          m.name = 'Ceiling';
          m.castShadow = true;
          ceilingGroup.add(m);
        }
        continue;
      }
      const ceiling = new THREE.Mesh(flatGeometry(r.outer, maxWallH, true, holesFor(r, up)), mats.ceilingMat);
      ceiling.name = 'Ceiling';
      ceiling.castShadow = true;
      ceilingGroup.add(ceiling);
      if (settings.crown && r.poly) {
        const crown = new THREE.Mesh(crownGeometry(r.poly, maxWallH, noWall), mats.baseboardMat);
        crown.name = 'Baseboard'; // lit like one: too narrow for a place in the light map
        crown.receiveShadow = true;
        ceilingGroup.add(crown);
      }
    }
    for (const tri of attic?.cheeks || []) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(tri.flatMap((p) => [p[0] + p[2], p[1]]), 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mats.ceilingMat);
      m.name = 'Ceiling';
      ceilingGroup.add(m);
    }
    ceilingGroup.visible = settings.showCeiling;
  }

  let furnitureGroup = null;
  if (furniture) {
    const built = buildFurnitureGroup(state.furniture, onReady);
    furnitureGroup = built.group;
    root.add(furnitureGroup);
    colliders.push(...built.colliders);
  }

  const bounds = Number.isFinite(minX)
    ? { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, maxWallH }
    : { minX: -4, maxX: 4, minZ: -4, maxZ: 4, cx: 0, cz: 0, maxWallH: 2.8 };

  return { root, wells, ceilingGroup, furnitureGroup, colliders, doorControllers, bounds, rooms, attic };
}

/**
 * What shows through a stair opening: the edge of the floor and a guard rail. Where the other storey is not drawn
 * (and for the light), it leads into a plain landing with the stairs in it.
 */
function buildWells({ state, up, down, rooms, walls, ceilingAt, mats }) {
  const above = new THREE.Group();
  const below = new THREE.Group();
  above.name = 'WellAbove';
  below.name = 'WellBelow';
  // The landing makes way when the real storey is drawn
  const [upper, lower] = [new THREE.Group(), new THREE.Group()];
  upper.name = lower.name = 'Stub';
  above.add(upper);
  below.add(lower);
  if (!up.length && !down.length) return { above, below };
  const plaster = wallMaterial('plaster', '#efece5').clone();
  Object.assign(plaster, { side: THREE.DoubleSide, emissive: new THREE.Color('#efece5'), emissiveIntensity: 0.22 });
  const boards = mats.floorMat.clone();
  Object.assign(boards, { side: THREE.DoubleSide, emissive: new THREE.Color('#6d543c'), emissiveIntensity: 0.18 });
  const add = (group, geo, mat) => { const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; group.add(m); return m; };
  const upright = (group, a, b, y0, y1, mat = plaster) => {
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 0.01) return;
    const m = add(group, metricUV(new THREE.PlaneGeometry(l, y1 - y0), 0), mat);
    m.position.set((a.x + b.x) / 2, (y0 + y1) / 2, (a.y + b.y) / 2);
    m.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
  };
  const room = (group, pts, toward, y0, y1, open) => {
    // Box round the opening, with space to walk on where the stairs end
    const reach = [...pts, ...toward];
    const [x0, x1] = [Math.min(...reach.map((p) => p.x)) - 0.02, Math.max(...reach.map((p) => p.x)) + 0.02];
    const [z0, z1] = [Math.min(...reach.map((p) => p.y)) - 0.02, Math.max(...reach.map((p) => p.y)) + 0.02];
    const c = [{ x: x0, y: z0 }, { x: x1, y: z0 }, { x: x1, y: z1 }, { x: x0, y: z1 }];
    c.forEach((a, i) => upright(group, a, c[(i + 1) % 4], y0, y1));
    add(group, flatGeometry(c, y0, false, open === 'floor' ? [pts] : []), boards);
    if (open === 'floor') add(group, flatGeometry(c, y1, true), plaster);
  };
  const landing = (s, key) => { const { [key]: p } = endsOf(s, 1.9); const { [key]: q } = endsOf(s, 0); const [dx, dy] = [(p.x - q.x) / 1.9, (p.y - q.y) / 1.9]; return [{ x: p.x - dy * 0.55, y: p.y + dx * 0.55 }, { x: p.x + dy * 0.55, y: p.y - dx * 0.55 }]; };
  for (const s of up) {
    const edges = openingOf(s);
    const pts = edges.map((e) => e.a);
    const floor = Math.max(ceilingAt + 0.05, s.height);
    for (const e of edges) upright(above, e.a, e.b, ceilingAt, floor);
    room(upper, pts, landing(s, 'top'), floor, floor + 2.4, 'floor');
  }
  for (const s of down) {
    const edges = openingOf(s);
    const pts = edges.map((e) => e.a);
    if (!pts.every((p) => rooms.some((r) => pointInPolygon(p.x, p.y, r.outer)))) continue;
    for (const e of edges) upright(below, e.a, e.b, -SLAB, 0);
    room(lower, pts, landing(s, 'bottom'), -s.height, -SLAB, 'ceiling');
    const body = buildFurniture(s);
    placeFurniture(body, s);
    body.position.y -= s.height;
    lower.add(body);
    // A guard rail wherever the opening is not against a wall, except where you step off
    const nearWall = (e) => { const m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }; return walls.some((w) => { const l = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1; const u = ((m.x - w.x1) * (w.x2 - w.x1) + (m.y - w.y1) * (w.y2 - w.y1)) / l; const d = Math.abs((m.x - w.x1) * (w.y2 - w.y1) - (m.y - w.y1) * (w.x2 - w.x1)) / l; return u > 0 && u < l && d < (w.thickness || 0.18) / 2 + 0.2; }); };
    const low = (state.furniture || []).filter((f) => /^half-wall/.test(f.model));
    const guarded = (e) => {
      const m = { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
      const within = (f, by) => { const [c, q] = [Math.cos(f.rotation || 0), Math.sin(f.rotation || 0)]; const [dx, dy] = [m.x - f.x, m.y - f.y]; return Math.abs(dx * c + dy * q) < f.width / 2 + by && Math.abs(-dx * q + dy * c) < f.depth / 2 + by; };
      return low.some((f) => within(f, 0.22)) || up.some((f) => within(f, -0.1)); // a half wall stands there, or the next flight does
    };
    const slots = itemSlots(s);
    const [metal, wood] = [slotMaterial(slots.post), slotMaterial(slots.rail)];
    // Under stairs that go up from here, the way to their first step stays open
    const over = up.find((q) => Math.hypot(q.x - s.x, q.y - s.y) < 0.3);
    const first = over && endsOf(over, 0).bottom;
    for (const e of edges) {
      if (e.exit || nearWall(e) || guarded(e) || (first && Math.hypot((e.a.x + e.b.x) / 2 - first.x, (e.a.y + e.b.y) / 2 - first.y) < 0.2)) continue;
      const l = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
      if (l < 0.15) continue;
      const angle = -Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x);
      const n = Math.max(2, Math.round(l / 0.12));
      const bars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.008, 0.92, 8), metal, n + 1);
      const at = new THREE.Matrix4();
      for (let i = 0; i <= n; i++) bars.setMatrixAt(i, at.makeTranslation(e.a.x + ((e.b.x - e.a.x) * i) / n, 0.46, e.a.y + ((e.b.y - e.a.y) * i) / n));
      const rail = new THREE.Mesh(new THREE.BoxGeometry(l + 0.04, 0.045, 0.06), wood);
      rail.position.set((e.a.x + e.b.x) / 2, 0.94, (e.a.y + e.b.y) / 2);
      rail.rotation.y = angle;
      bars.castShadow = rail.castShadow = rail.receiveShadow = true;
      bars.userData.thin = true;
      below.add(bars, rail);
    }
  }
  return { above, below };
}

function buildWindowAssembly(targetGroup, wall, ux, uz, angleY, u1, u2, yBottom, yTop, thick, mats, { id: winId, shape }) {
  const width = u2 - u1;
  const height = yTop - yBottom;
  if (width < 0.1 || height < 0.1) return null;

  const winGroup = new THREE.Group();
  winGroup.name = 'Window';
  winGroup.userData.entity = { type: 'window', id: winId };
  const uMid = (u1 + u2) / 2;
  winGroup.position.set(wall.x1 + ux * uMid, yBottom + height / 2, wall.y1 + uz * uMid);
  winGroup.rotation.y = angleY;

  const frameThick = 0.045;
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

  // Wide windows are divided into sashes
  const sashes = width > 0.9 ? Math.max(2, Math.round(width / 0.85)) : 1;
  for (let i = 1; i < sashes; i++) {
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.035, height - frameThick * 2, 0.05), mats.frameMat);
    mullion.position.x = -width / 2 + (width * i) / sashes;
    winGroup.add(mullion);
  }
  if (mats.casing) casing(winGroup, width, -height / 2, height / 2, thick, mats.baseboardMat, true);

  // An octagon: its corners are closed by boards as thick as the wall
  if (shape === 'octagon') {
    const [a, b] = [width / 2, height / 2];
    const k = Math.min(a, b) * 0.586;
    for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const tri = [[sx * a, sy * b], [sx * (a - k), sy * b], [sx * a, sy * (b - k)]].map((q) => new THREE.Vector2(...q));
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(tri), { depth: thick + 0.05, bevelEnabled: false });
      g.translate(0, 0, -(thick + 0.05) / 2);
      const m = new THREE.Mesh(g, mats.frameMat);
      m.castShadow = m.receiveShadow = true;
      winGroup.add(m);
    }
  }

  // Glass pane
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(width - frameThick * 1.8, height - frameThick * 1.8, 0.018),
    mats.glassMat
  );
  glass.name = 'WindowGlass';
  winGroup.add(glass);

  targetGroup.add(winGroup);
  return winGroup;
}

/** Bevelled strips along the given lines, on both faces of a door: sloped sides catch the light softly. */
function ridges(lines, z) {
  const pos = [];
  const [half, rise] = [0.015, 0.007];
  for (const side of [1, -1]) for (const [x0, y0, x1, y1] of lines) {
    const l = Math.hypot(x1 - x0, y1 - y0);
    const [dx, dy] = [((x1 - x0) / l) * half, ((y1 - y0) / l) * half];
    for (const s of [1, -1]) {
      const edge = [[x0 - dx - dy * s, y0 - dy + dx * s, z], [x1 + dx - dy * s, y1 + dy + dx * s, z], [x1 + dx, y1 + dy, z + rise], [x0 - dx, y0 - dy, z + rise]];
      for (const k of s * side > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) pos.push(edge[k][0], edge[k][1], edge[k][2] * side);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

/** Flat boards round an opening, on both faces of the wall. */
function casing(group, width, y0, y1, thick, mat, below) {
  const W = 0.085;
  for (const s of [1, -1]) for (const [x, y, w, h] of [[-width / 2 - W / 2, (y0 + y1) / 2, W, y1 - y0], [width / 2 + W / 2, (y0 + y1) / 2, W, y1 - y0], [0, y1 + W / 2, width + W * 2 + 0.03, W], ...(below ? [[0, y0 - 0.035, width + W * 2, 0.07]] : [])]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.018), mat);
    m.name = 'Casing';
    m.position.set(x, y, s * (thick / 2 + 0.009));
    m.receiveShadow = true;
    group.add(m);
  }
}

/** Moulding where the walls of a room meet its ceiling, mitred at the corners. It leaves out the sides where `open` has a line with no wall. */
function crownGeometry(poly, top, open = []) {
  const PROFILE = [[0, -0.095], [0.012, -0.095], [0.014, -0.078], [0.022, -0.062], [0.04, -0.036], [0.06, -0.022], [0.066, -0.014], [0.068, 0]];
  const n = poly.length;
  let area = 0;
  poly.forEach((p, i) => { const q = poly[(i + 1) % n]; area += p.x * q.y - q.x * p.y; });
  const s = Math.sign(area) || 1;
  // At each corner, how far a point one metre off both walls lies from it
  const inward = (a, b) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return [(-(b.y - a.y) / l) * s, ((b.x - a.x) / l) * s]; };
  const mitre = poly.map((p, i) => { const [u, v] = [inward(poly[(i + n - 1) % n], p), inward(p, poly[(i + 1) % n])]; const k = 1 + u[0] * v[0] + u[1] * v[1]; return k < 0.15 ? v : [(u[0] + v[0]) / k, (u[1] + v[1]) / k]; });
  const pos = [];
  for (let i = 0; i < n; i++) {
    const [p, q, j] = [poly[i], poly[(i + 1) % n], (i + 1) % n];
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l < 1e-6) continue;
    const [ux, uy] = [(q.x - p.x) / l, (q.y - p.y) / l];
    let runs = [[0, l]];
    for (const w of open) {
      const [u, v] = [[w.x1, w.y1], [w.x2, w.y2]].map(([x, y]) => (x - p.x) * ux + (y - p.y) * uy).sort((a, b) => a - b);
      if ([[w.x1, w.y1], [w.x2, w.y2]].some(([x, y]) => Math.abs((y - p.y) * ux - (x - p.x) * uy) > 0.2)) continue;
      runs = runs.flatMap(([a, b]) => (v <= a + 0.12 || u >= b - 0.12 ? [[a, b]] : [[a, u], [v, b]].filter(([m, o]) => o - m > 0.12)));
    }
    const face = inward(p, q);
    const at = (u, [o, y]) => { const m = u < 1e-6 ? mitre[i] : u > l - 1e-6 ? mitre[j] : face; return [p.x + ux * u + m[0] * o, top + y, p.y + uy * u + m[1] * o]; };
    for (const [u, v] of runs) for (let k = 0; k + 1 < PROFILE.length; k++) {
      const [a, b, c, d] = [at(u, PROFILE[k]), at(v, PROFILE[k]), at(v, PROFILE[k + 1]), at(u, PROFILE[k + 1])];
      pos.push(...(s > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).flat());
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

function buildDoorAssembly(targetGroup, wall, ux, uz, angleY, u1, u2, yTop, thick, doorData, mats) {
  const width = u2 - u1;
  const height = yTop;
  const style = doorData.style || 'single';
  const wallHeight = wall.height || 2.44;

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
  if (style !== 'open' && (style !== 'passage' || (width < 1.5 && (wall.height || 2.44) - height > 0.2))) {
    doorRoot.add(leftJamb, rightJamb, topJamb);
    if (mats.casing) casing(doorRoot, width, 0, height, thick, mats.baseboardMat, false);
  }

  const innerW = Math.max(0.3, width - jambW * 2);
  const leafH = Math.max(0.5, height - jambW - 0.015);
  const leafThick = 0.044;
  const interactMeshes = [];
  let applyProgress = () => {};

  // A real door chosen for this opening, else the plain two-panel door in the colour of the house
  const design = doorData.design || { face: { panels: [[0.155, 0.065, 0.845, 0.5, 'raised'], [0.155, 0.6, 0.845, 0.895, 'raised']] }, kind: 'painted', color: `#${mats.doorLeafMat.color.getHexString()}` };
  const hang = (parent, leafW, x, z, t, flip) => {
    for (const m of makeLeaf(design, leafW, leafH, t, { flip })) { m.position.set(x, 0.008, z); m.userData.doorId = doorData.id; parent.add(m); interactMeshes.push(m); }
  };
  const grip = (parent, x, dir, z, t, own = design) => { for (const m of makeHandle(own, x, dir, t, leafH)) { m.position.z += z; m.userData.doorId = doorData.id; parent.add(m); interactMeshes.push(m); } };

  const addLeafWithHandle = (parent, leafW, leafDir, mat) => {
    if (doorData.design || !['glass', 'french'].includes(style)) {
      hang(parent, leafW, (leafW / 2) * leafDir, 0, leafThick, leafDir < 0);
      grip(parent, Math.max(0.1, leafW - 0.065) * leafDir, -leafDir, 0, leafThick);
      return;
    }
    if (style === 'glass') glassLeaf(parent, leafW, (leafW / 2) * leafDir, 0, 1, 1);
    else glassLeaf(parent, leafW, (leafW / 2) * leafDir, 0, leafW > 0.7 ? 3 : 2, 5);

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

  /** A frame with panes, for French and patio doors. */
  const glassLeaf = (parent, w, x, z, cols, rows) => {
    const [stile, foot, bar] = [cols > 1 ? 0.1 : 0.07, cols > 1 ? 0.2 : 0.09, 0.022];
    const part = (pw, ph, pd, px, py, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), mat); m.position.set(x + px, py + 0.008, z); m.castShadow = mat !== mats.glassMat; m.receiveShadow = true; m.userData.doorId = doorData.id; parent.add(m); interactMeshes.push(m); return m; };
    for (const e of [-1, 1]) part(stile, leafH, 0.04, e * (w - stile) / 2, leafH / 2, mats.doorFrameMat);
    part(w - stile * 2, foot, 0.04, 0, foot / 2, mats.doorFrameMat);
    part(w - stile * 2, stile, 0.04, 0, leafH - stile / 2, mats.doorFrameMat);
    const [pw, ph] = [w - stile * 2, leafH - foot - stile];
    for (let i = 1; i < cols; i++) part(bar, ph, 0.03, -pw / 2 + (pw * i) / cols, foot + ph / 2, mats.doorFrameMat);
    for (let i = 1; i < rows; i++) part(pw, bar, 0.03, 0, foot + (ph * i) / rows, mats.doorFrameMat);
    part(pw, ph, 0.008, 0, foot + ph / 2, mats.glassMat).name = 'WindowGlass';
  };

  if (style === 'passage' || style === 'open') { /* nothing in it */ } else if (style === 'patio') {
    const w = innerW * 0.52;
    glassLeaf(doorRoot, w, -innerW / 2 + w / 2, -0.026, 1, 1);
    const slide = new THREE.Group();
    glassLeaf(slide, w, innerW / 2 - w / 2, 0.026, 1, 1);
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.3, 0.05), mats.handleMat);
    pull.position.set(innerW / 2 - 0.035, 1.05, 0.05);
    pull.userData.doorId = doorData.id;
    slide.add(pull);
    interactMeshes.push(pull);
    doorRoot.add(slide);
    applyProgress = (p) => { slide.position.x = -(innerW - w - 0.04) * p; };
  } else if (style === 'garage') {
    // Four sections that roll up under the ceiling
    const n = 4;
    const door = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(innerW, leafH / n - 0.006, 0.045), mats.doorLeafMat);
      leaf.position.y = (leafH * (i + 0.5)) / n + 0.008;
      const w = innerW / 4;
      const lines = [0, 1, 2, 3].flatMap((c) => { const [x0, x1, y] = [-innerW / 2 + w * c + 0.07, -innerW / 2 + w * (c + 1) - 0.07, leafH / n / 2 - 0.09]; return [[x0, -y, x1, -y], [x0, y, x1, y], [x0, -y, x0, y], [x1, -y, x1, y]]; });
      const trim = new THREE.Mesh(ridges(lines, 0.0225), mats.doorLeafMat);
      trim.position.y = leaf.position.y;
      leaf.castShadow = leaf.receiveShadow = trim.receiveShadow = true;
      leaf.userData.doorId = doorData.id;
      interactMeshes.push(leaf);
      door.add(leaf, trim);
    }
    doorRoot.add(door);
    // Inside: posts, tracks under the ceiling, and the motor with its rail
    const k = doorData.inside;
    const [steel, post] = [slotMaterial({ kind: 'metal', color: '#8f9294' }), slotMaterial({ kind: 'wood', color: '#b98a55' })];
    const bar = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, k * z); m.castShadow = true; doorRoot.add(m); };
    const [z0, long, hang] = [thick / 2, Math.min(2.6, height + 0.3), Math.min(wallHeight - 0.06, height + 0.08)];
    for (const s of [-1, 1]) {
      bar(0.09, height + 0.06, 0.04, s * (width / 2 + 0.045), (height + 0.06) / 2, z0 + 0.02, post);
      bar(0.03, height - 0.1, 0.05, s * (width / 2 + 0.03), height / 2, z0 + 0.07, steel);
      bar(0.03, 0.05, long, s * (width / 2 + 0.03), hang, z0 + long / 2 + 0.06, steel);
    }
    bar(width + 0.18, 0.09, 0.04, 0, height + 0.045, z0 + 0.02, post);
    bar(0.05, 0.05, long, 0, wallHeight - 0.1, z0 + long / 2, steel);
    bar(0.3, 0.15, 0.36, 0, wallHeight - 0.12, z0 + long + 0.15, slotMaterial({ kind: 'plastic', color: '#a8342c' }));
    for (const s of [-1, 1]) bar(0.12, 0.13, 0.3, s * 0.2, wallHeight - 0.12, z0 + long + 0.15, slotMaterial({ kind: 'light', color: '#fff1d6', warmth: 3500 }));
    applyProgress = (p) => { door.scale.y = 1 - 0.93 * p; door.position.y = leafH * 0.93 * p; };
  } else if (style === 'closet' && doorData.design) {
    // Two leaves that slide past each other behind a fascia
    const track = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.06, 0.1), slotMaterial({ kind: design.kind || 'painted', color: design.color || '#efebe3' }));
    track.position.set(0, height - jambW - 0.03, 0);
    doorRoot.add(track);
    const w = innerW * 0.515;
    const own = { ...design, handle: design.handle || 'flush' };
    hang(doorRoot, w, -innerW / 2 + w / 2, -0.024, 0.034, false);
    grip(doorRoot, -innerW / 2 + 0.06, 1, -0.024, 0.034, own);
    const slide = new THREE.Group();
    hang(slide, w, innerW / 2 - w / 2, 0.024, 0.034, true);
    grip(slide, innerW / 2 - 0.06, -1, 0.024, 0.034, own);
    doorRoot.add(slide);
    applyProgress = (p) => { slide.position.x = -(innerW - w - 0.05) * p; };
  } else if (style === 'barn') {
    // Hangs from a rail on one face of the wall and slides clear of the opening
    const side = doorData.swingDir || 1;
    const dir = doorData.hingeSide === 'end' ? 1 : -1;
    const [w, t] = [width + 0.09, 0.04];
    const z = side * (thick / 2 + (mats.casing ? 0.03 : 0.022) + t / 2);
    const slide = new THREE.Group();
    hang(slide, w, 0, z, t, dir > 0);
    grip(slide, -dir * (w / 2 - 0.07), dir, z, t, { ...design, handle: design.handle || 'pull' });
    const iron = slotMaterial({ kind: 'metal', color: design.handleColor || '#2a2928' });
    const bar = (parent, sx, sy, sz, x, y, zz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), iron); m.position.set(x, y, zz); m.castShadow = true; parent.add(m); return m; };
    const top = height + 0.075;
    bar(doorRoot, w * 2 + 0.06, 0.04, 0.007, dir * (w / 2), top, z);
    for (let i = 0; i < 4; i++) bar(doorRoot, 0.022, 0.022, Math.abs(z) - thick / 2, dir * (w / 2) + (i / 3 - 0.5) * (w * 2 - 0.16), top, side * (thick / 2 + (Math.abs(z) - thick / 2) / 2));
    for (const e of [-1, 1]) {
      bar(slide, 0.042, 0.3, 0.006, e * (w / 2 - 0.13), top - 0.1, z + side * (t / 2 + 0.018));
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.022, 24), iron);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(e * (w / 2 - 0.13), top + 0.062, z);
      slide.add(wheel);
    }
    doorRoot.add(slide);
    applyProgress = (p) => { slide.position.x = dir * (width + 0.02) * p; };
  } else if (style === 'bifold') {
    // Leaves in pairs, hinged in the middle, folding against the sides
    const pairs = width > 1 ? [1, -1] : [doorData.hingeSide === 'end' ? -1 : 1];
    const w = innerW / pairs.length / 2 - 0.003;
    const swing = doorData.swingDir || 1;
    const folds = pairs.map((d) => {
      const one = new THREE.Group();
      one.position.set((-d * innerW) / 2, 0, 0);
      hang(one, w, (d * w) / 2, 0, 0.034, d < 0);
      const two = new THREE.Group();
      two.position.set(d * w, 0, 0);
      hang(two, w, (d * w) / 2, 0, 0.034, d > 0);
      grip(two, d * 0.07, d, 0, 0.034, { ...design, handle: design.handle || 'knob' });
      one.add(two);
      doorRoot.add(one);
      return { one, two, d };
    });
    applyProgress = (p) => { for (const { one, two, d } of folds) { const a = swing * d * 1.44 * p; one.rotation.y = -a; two.rotation.y = 2 * a; } };
  } else if (style === 'closet') {
    // Sliding bypass closet doors: top metal track + 2 overlapping offset panels with recessed pulls
    const closetMat = mats.doorLeafMat;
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

  const free = style === 'passage' || style === 'open';
  // World-space collider when closed
  const collider = {
    x1: wall.x1 + ux * u1,
    z1: wall.y1 + uz * u1,
    x2: wall.x1 + ux * u2,
    z2: wall.y1 + uz * u2,
    halfThick: thick / 2,
  };

  // What moves takes its light from the air round it, wherever it stands
  doorRoot.traverse((o) => { if (o.isMesh && ![leftJamb, rightJamb, topJamb].includes(o) && o.name !== 'Casing') o.userData.swings = true; });
  return {
    root: doorRoot,
    id: doorData.id,
    style: style === 'open' ? 'passage' : style,
    interactMeshes,
    isOpen: free,
    currentOpen: free ? 1 : 0,
    targetOpen: free ? 1 : 0,
    applyProgress,
    collider,
    worldCenter: new THREE.Vector3(wall.x1 + ux * uMid, 1.15, wall.y1 + uz * uMid),
  };
}
