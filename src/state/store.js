/**
 * Central state store for Floorplan-to-3D Studio.
 * Coordinates are stored in real-world meters:
 *   2D X -> 3D X (east/right)
 *   2D Y -> 3D Z (south/down)
 *   3D Y -> elevation (up)
 */

import { applySizes } from '../geometry/applySizes.js';
import { resizeRoom } from '../geometry/resize.js';
import { pointInPolygon, roomAt, roomsOf } from '../geometry/rooms.js';
import { cleanDesign, hangDoor, standardDoors, usualWidth } from '../geometry/doors.js';
import { LEGACY, MODELS } from '../furniture/catalog.js';
import { assetsFor, loadAssets, putAsset } from './assets.js';

let nextId = 1;
export function genId(prefix = 'id') {
  return `${prefix}_${nextId++}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createDefaultState() {
  return {
    mode: '3d', // '2d' | '3d'
    cameraMode3D: 'orbit', // 'walk' | 'orbit'
    tool: 'select', // 'select' | 'wall' | 'door' | 'window' | 'calibrate' | 'spawn' | 'pan'
    doorStyle: 'single', // 'single' | 'double' | 'closet'
    selected: null, // { type: 'wall'|'door'|'window'|'furniture', id: string } | null
    levels: [], // [{ id, name, walls, ... }] lowest first; empty for a home on one floor
    level: 0, // the one in view
    walls: [],
    doors: [],
    windows: [],
    furniture: [],
    roomMeta: [], // [{ x, y, name, floorStyle, floorColor }] anchored to a point inside the room
    focusRoom: null, // room id shown alone in 3D, or null for the whole home
    spawn: { x: 0, y: 0, angle: 0 },
    settings: {
      units: 'cm', // 'cm' | 'ft' | 'in'
      evening: false,
      wallHeight: 2.8,
      wallThickness: 0.18,
      showCeiling: true,
      wallStyle: 'plaster', // 'plaster' | 'concrete' | 'warm-stone' | 'brick'
      floorStyle: 'oak', // 'oak' | 'walnut' | 'tile' | 'concrete'
      wallColor: null,
      floorColor: null,
      pixelsPerMeter: 50,
    },
    blueprint: {
      image: null,
      name: '',
      widthPx: 0,
      heightPx: 0,
      opacity: 0.55,
      visible: true,
    },
    cv: {
      threshold: 145,
      minWallMeters: 0.6,
      mergeGapMeters: 0.25,
    },
    roomPhotos: {
      enabled: false,
      useTextures: true,
      wallColor: null,
      floorColor: null,
      ceilingColor: null,
      wallTextureUrl: null,
      floorTextureUrl: null,
      floorRoughness: 0.62,
      lightWarmth: 0.05,
      lightBrightness: 1.05,
      exteriorViewUrl: null,
      thumbs: [],
    },
  };
}

/** Fills in a furniture record; also upgrades pieces from projects saved before the catalogue existed. */
function normaliseItem(f) {
  const item = {
    id: f.id, name: f.name || 'Furniture', category: f.category || 'solid', x: f.x ?? 0, y: f.y ?? 0,
    width: f.width ?? 1, depth: f.depth ?? 0.6, height: f.height ?? 0.75, rotation: f.rotation ?? 0, elevation: f.elevation ?? 0,
    color: f.color || null, options: { ...f.options }, slots: JSON.parse(JSON.stringify(f.slots || {})), textureUrl: f.textureUrl || null,
  };
  if (f.glb || f.glbDataUrl) item.glb = f.glb || putAsset(genId('glb'), f.glbDataUrl);
  else if (f.spec) { item.spec = f.spec; item.specId = f.specId || genId('spec'); }
  else {
    item.model = MODELS.has(f.model) ? f.model : LEGACY[f.category] || 'sofa';
    const m = MODELS.get(item.model);
    if (!f.model && f.color) item.slots[Object.keys(m.slots)[0]] = { color: f.color };
    item.category = m.category;
    item.options = { ...m.set, ...item.options };
  }
  if (item.glb && f.glbDataUrl) item.category = 'solid';
  if (f.source) item.source = f.source;
  if (f.lamp) item.lamp = f.lamp;
  if (f.surface) item.surface = true;
  return item;
}

/** What belongs to one storey. The storey in view lives in the state itself, the others in state.levels. */
const PER_LEVEL = ['walls', 'doors', 'windows', 'furniture', 'roomMeta', 'spawn'];
const pickLevel = (l) => Object.fromEntries(PER_LEVEL.map((k) => [k, l[k]]));
const NO_PICTURE = { image: null, name: '', widthPx: 0, heightPx: 0, opacity: 0.55, visible: true };

function centreOf(walls) {
  if (!walls.length) return { x: 0, y: 0, angle: 0 };
  const xs = walls.flatMap((w) => [w.x1, w.x2]);
  const ys = walls.flatMap((w) => [w.y1, w.y2]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, angle: 0 };
}

export class Store {
  constructor() {
    this.state = createDefaultState();
    this.listeners = new Set();
    this.history = [];
    this.future = [];
    this.maxHistory = 60;
    this.pictures = new Map(); // storey id -> the plan picture under it
  }

  // ------------------------------------------------------------- storeys, lowest first

  /** Every storey with its contents as they are now. */
  floors() {
    const live = pickLevel(this.state);
    if (!this.state.levels.length) return [{ id: 'home', name: 'Ground floor', ...live }];
    return this.state.levels.map((l, i) => (i === this.state.level ? { ...l, ...live } : l));
  }

  /** Puts another storey in view. */
  showLevel(i, floors = this.floors()) {
    if (!floors[i]) return;
    const { levels, level, blueprint, settings } = this.state;
    this.pictures.set(levels[level]?.id || 'home', { blueprint, ppm: settings.pixelsPerMeter });
    const pic = this.pictures.get(floors[i].id);
    this.state.blueprint = pic?.blueprint || { ...NO_PICTURE };
    if (pic) settings.pixelsPerMeter = pic.ppm;
    Object.assign(this.state, { levels: floors, level: i, ...pickLevel(floors[i]), focusRoom: null, selected: null });
    this.emit('level');
  }

  /** Adds a storey above or below the one in view and shows it. */
  addLevel(where, data) {
    this.pushHistory();
    const floors = this.floors();
    const at = this.state.level + (where === 'above' ? 1 : 0);
    floors.splice(at, 0, { id: genId('level'), name: data.name, ...this.readLevel(data) });
    if (where !== 'above') this.state.level++;
    this.state.levels = floors;
    this.showLevel(at, floors);
  }

  /** Puts another storey in the place of one, over the same middle. */
  replaceLevel(at, data) {
    this.pushHistory();
    const floors = this.floors();
    const old = floors[at];
    const mid = (walls, a) => { const v = walls.flatMap((w) => [w[`${a}1`], w[`${a}2`]]); return v.length ? (Math.min(...v) + Math.max(...v)) / 2 : 0; };
    const [dx, dy] = old.walls.length ? ['x', 'y'].map((a) => mid(old.walls, a) - mid(data.walls, a)) : [0, 0];
    const move = (q) => ({ ...q, x: q.x + dx, y: q.y + dy });
    floors[at] = { id: genId('level'), name: old.name, ...this.readLevel({ ...data, walls: data.walls.map((w) => ({ ...w, x1: w.x1 + dx, x2: w.x2 + dx, y1: w.y1 + dy, y2: w.y2 + dy })), furniture: (data.furniture || []).map(move), roomMeta: (data.roomMeta || []).map(move), spawn: data.spawn ? move(data.spawn) : null }) };
    this.showLevel(at, floors);
    this.pictures.delete(old.id);
  }

  removeLevel() {
    const floors = this.floors();
    if (floors.length < 2) return;
    this.pushHistory();
    const { level } = this.state;
    const next = Math.max(0, level - 1);
    const [gone] = floors.splice(level, 1);
    this.showLevel(next, floors);
    this.pictures.delete(gone.id);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(reason = 'update') {
    for (const fn of this.listeners) {
      fn(this.state, reason);
    }
  }

  snapshot() {
    return JSON.stringify({
      walls: this.state.walls,
      doors: this.state.doors,
      windows: this.state.windows,
      furniture: this.state.furniture,
      roomMeta: this.state.roomMeta,
      spawn: this.state.spawn,
      settings: this.state.settings,
      level: this.state.level,
      levels: this.state.levels.map((l, i) => (i === this.state.level ? { id: l.id, name: l.name } : l)),
    });
  }

  pushHistory() {
    const snap = this.snapshot();
    if (this.history.length > 0 && this.history[this.history.length - 1] === snap) {
      return;
    }
    this.history.push(snap);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    this.future = [];
  }

  /** After undo or redo, the piece in hand stays in hand if it is still there. */
  keepSelected() {
    const s = this.state.selected;
    if (!(s?.type === 'furniture' && this.getFurniture(s.id))) this.state.selected = null;
  }

  /** Undo may lead back to another storey; its plan picture comes along. */
  restore(json) {
    const was = this.state.levels[this.state.level]?.id || 'home';
    this.pictures.set(was, { blueprint: this.state.blueprint, ppm: this.state.settings.pixelsPerMeter });
    const { units } = this.state.settings;
    const next = JSON.parse(json);
    Object.assign(this.state, next, { settings: { ...next.settings, units } });
    const id = this.state.levels[this.state.level]?.id || 'home';
    if (id !== was) this.state.blueprint = this.pictures.get(id)?.blueprint || { ...NO_PICTURE };
    this.keepSelected();
    this.emit('geometry');
  }

  undo() {
    if (this.history.length === 0) return false;
    this.future.push(this.snapshot());
    this.restore(this.history.pop());
    return true;
  }

  redo() {
    if (this.future.length === 0) return false;
    this.history.push(this.snapshot());
    this.restore(this.future.pop());
    return true;
  }

  getWall(id) {
    return this.state.walls.find((w) => w.id === id) || null;
  }

  getWallLength(wall) {
    return Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  }

  addWall(x1, y1, x2, y2, opts = {}) {
    if (Math.hypot(x2 - x1, y2 - y1) < 0.15) return null;
    this.pushHistory();
    const wall = {
      id: genId('w'),
      x1,
      y1,
      x2,
      y2,
      thickness: opts.thickness ?? this.state.settings.wallThickness,
      height: opts.height ?? this.state.settings.wallHeight,
    };
    this.state.walls.push(wall);
    this.emit('geometry');
    return wall;
  }

  /** The real door picked from the catalogue for the next opening chosen or made, while it waits. */
  takeDoor() { const n = this.nextDoor; this.nextDoor = null; return n && Date.now() - n.at < 120000 ? n.design : null; }

  addDoor(wallId, t, opts = {}) {
    const wall = this.getWall(wallId);
    if (!wall) return null;
    const len = this.getWallLength(wall);
    const style = opts.style || this.state.doorStyle || 'single';
    const defaultW = usualWidth(style);
    const width = Math.min(opts.width ?? defaultW, Math.max(0.5, len - 0.16));
    const margin = Math.min(0.45, (width / 2 + 0.06) / Math.max(0.2, len));
    const clampedT = Math.max(margin, Math.min(1 - margin, t));
    this.pushHistory();
    const door = {
      id: genId('d'),
      wallId,
      t: clampedT,
      width,
      height: opts.height ?? 2.1,
      style,
      swingDir: opts.swingDir ?? 1,
      hingeSide: opts.hingeSide ?? 'start',
    };
    this.state.doors.push(door);
    if (!opts.width) standardDoors(this.state);
    const next = this.takeDoor();
    if (next) hangDoor(this.state, door, next);
    this.state.selected = { type: 'door', id: door.id };
    this.emit('geometry');
    return door;
  }

  /**
   * If a user clicks inside an open gap/hole between two collinear wall ends
   * with the Door tool, bridge the two walls into one and place an actual door there.
   */
  bridgeGapAndAddDoor(wx, wy, styleOverride = null) {
    const walls = this.state.walls;
    let bestPair = null;
    let bestScore = Infinity;

    for (let i = 0; i < walls.length; i++) {
      for (let j = i + 1; j < walls.length; j++) {
        const a = walls[i];
        const b = walls[j];
        const da = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
        const db = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
        if (da < 0.2 || db < 0.2) continue;
        const uax = (a.x2 - a.x1) / da;
        const uay = (a.y2 - a.y1) / da;
        const ubx = (b.x2 - b.x1) / db;
        const uby = (b.y2 - b.y1) / db;
        // Must be nearly collinear
        if (Math.abs(uax * ubx + uay * uby) < 0.96) continue;

        // Find closest pair of endpoints between wall a and wall b
        const ptsA = [
          { x: a.x1, y: a.y1, other: { x: a.x2, y: a.y2 } },
          { x: a.x2, y: a.y2, other: { x: a.x1, y: a.y1 } },
        ];
        const ptsB = [
          { x: b.x1, y: b.y1, other: { x: b.x2, y: b.y2 } },
          { x: b.x2, y: b.y2, other: { x: b.x1, y: b.y1 } },
        ];
        for (const pa of ptsA) {
          for (const pb of ptsB) {
            const gap = Math.hypot(pb.x - pa.x, pb.y - pa.y);
            if (gap < 0.45 || gap > 2.6) continue;
            const midX = (pa.x + pb.x) / 2;
            const midY = (pa.y + pb.y) / 2;
            const clickDist = Math.hypot(wx - midX, wy - midY);
            if (clickDist <= gap * 0.65 + 0.35 && clickDist < bestScore) {
              bestScore = clickDist;
              bestPair = { a, b, pa, pb, gap, midX, midY };
            }
          }
        }
      }
    }

    if (!bestPair) return null;
    const { a, b, pa, pb, gap, midX, midY } = bestPair;
    // Create a bridging wall segment right across the gap so existing wall openings stay intact
    const bridgeWall = this.addWall(pa.x, pa.y, pb.x, pb.y, {
      thickness: Math.max(a.thickness, b.thickness),
      height: Math.max(a.height, b.height),
    });
    if (!bridgeWall) return null;
    const style = styleOverride || this.state.doorStyle || (gap >= 1.55 ? 'double' : gap >= 1.18 ? 'closet' : 'single');
    return this.addDoor(bridgeWall.id, 0.5, {
      style,
      width: Math.max(0.76, Math.min(gap - 0.04, 2.3)),
    });
  }

  /** Puts a door or window into an open stretch of a room's outline, building the bit of wall it needs. */
  fillGap(x, y, kind) {
    let best = null;
    for (const r of roomsOf(this.state)) for (const g of r.gaps) {
      const l = Math.hypot(g.x2 - g.x1, g.y2 - g.y1);
      const s = Math.max(0, Math.min(l, ((x - g.x1) * (g.x2 - g.x1) + (y - g.y1) * (g.y2 - g.y1)) / l));
      const d = Math.hypot(g.x1 + ((g.x2 - g.x1) * s) / l - x, g.y1 + ((g.y2 - g.y1) * s) / l - y);
      if (d < 0.35 && s > 0.08 && s < l - 0.08 && l > 0.5 && (!best || d < best.d)) best = { d, g, l };
    }
    if (!best) return null;
    const { g, l } = best;
    this.pushHistory();
    const wall = { id: genId('w'), x1: g.x1, y1: g.y1, x2: g.x2, y2: g.y2, thickness: g.thickness, height: this.state.settings.wallHeight, photoUrl: null, color: null };
    this.state.walls.push(wall);
    const steps = this.history.length;
    const width = l - g.thickness / 2 - 0.06;
    const made = kind === 'window' ? this.addWindow(wall.id, 0.5, { width }) : this.addDoor(wall.id, 0.5, { width: Math.min(width, this.state.doorStyle === 'single' ? 1.1 : 2.6) });
    this.history.length = Math.min(this.history.length, steps); // one undo for both
    return made;
  }

  addWindow(wallId, t, opts = {}) {
    const wall = this.getWall(wallId);
    if (!wall) return null;
    const len = this.getWallLength(wall);
    const width = Math.min(opts.width ?? 1.4, Math.max(0.45, len - 0.2));
    const margin = (width / 2 + 0.08) / len;
    const clampedT = Math.max(margin, Math.min(1 - margin, t));
    this.pushHistory();
    const win = {
      id: genId('win'),
      wallId,
      t: clampedT,
      width,
      height: opts.height ?? 1.35,
      sillHeight: opts.sillHeight ?? 0.9,
    };
    this.state.windows.push(win);
    this.state.selected = { type: 'window', id: win.id };
    this.emit('geometry');
    return win;
  }

  getFurniture(id) {
    return this.state.furniture.find((f) => f.id === id) || null;
  }

  addFurniture(opts = {}) {
    this.pushHistory();
    const item = normaliseItem({ ...opts, id: genId('furn') });
    this.state.furniture.push(item);
    this.state.selected = { type: 'furniture', id: item.id };
    this.emit('geometry');
    return item;
  }

  duplicateSelected() {
    const f = this.state.selected?.type === 'furniture' && this.getFurniture(this.state.selected.id);
    if (!f) return null;
    return this.addFurniture({ ...f, x: f.x + Math.min(0.4, f.width / 2), y: f.y + Math.min(0.4, f.depth / 2) });
  }

  /** Name or finishes for one room, stored at its centre so it survives wall edits. */
  setRoomMeta(room, patch, inside) {
    this.pushHistory();
    let m = this.state.roomMeta.find((e) => inside(e));
    if (!m) { m = { x: room.center.x, y: room.center.y }; this.state.roomMeta.push(m); }
    Object.assign(m, patch);
    this.emit('geometry');
  }

  /** New clear width ('x') or depth ('y') for a room; the room stays chosen. See geometry/resize.js. */
  resizeRoom(room, k, size, which = null) {
    this.pushHistory();
    const done = resizeRoom(this.state, room, k, size, { which, newId: genId });
    if (!done.by) { this.history.pop(); return done; }
    const now = roomAt(roomsOf(this.state), done.at.x, done.at.y)?.id || null;
    if (this.state.selected?.type === 'floor') this.state.selected = now && { type: 'floor', id: now };
    if (this.state.focusRoom) this.state.focusRoom = now;
    this.emit('geometry');
    return done;
  }

  /** Listed sizes for several rooms of this storey, as one step to undo. */
  applySizes(pairs) {
    this.pushHistory();
    const done = applySizes(this.state, pairs, { newId: genId, rescale: this.state.levels.length > 1 ? null : (f) => this.scaleBy(f) });
    for (const [i, q] of done.rooms.entries()) {
      const r = q.got && roomAt(roomsOf(this.state), q.at.x, q.at.y);
      if (!r) continue;
      let m = this.state.roomMeta.find((e) => pointInPolygon(e.x, e.y, r.poly));
      if (!m) this.state.roomMeta.push(m = { x: q.at.x, y: q.at.y, name: pairs[i].name });
      m.sized = true;
    }
    Object.assign(this.state, { selected: null, focusRoom: null });
    this.emit('geometry');
    return done;
  }

  deleteSelected() {
    const sel = this.state.selected;
    if (!sel || sel.type === 'floor') return false;
    this.pushHistory();
    if (sel.type === 'wall') {
      this.state.walls = this.state.walls.filter((w) => w.id !== sel.id);
      this.state.doors = this.state.doors.filter((d) => d.wallId !== sel.id);
      this.state.windows = this.state.windows.filter((w) => w.wallId !== sel.id);
    } else if (sel.type === 'door') {
      this.state.doors = this.state.doors.filter((d) => d.id !== sel.id);
    } else if (sel.type === 'window') {
      this.state.windows = this.state.windows.filter((w) => w.id !== sel.id);
    } else if (sel.type === 'furniture') {
      this.state.furniture = this.state.furniture.filter((f) => f.id !== sel.id);
    }
    this.state.selected = null;
    this.emit('geometry');
    return true;
  }

  /** One storey as the app keeps it, from saved or generated data. */
  readLevel(data) {
    const { settings } = this.state;
    const walls = (data.walls || []).map((w) => ({
      id: w.id || genId('w'), x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2,
      thickness: w.thickness ?? settings.wallThickness, height: w.height ?? settings.wallHeight,
      photoUrl: w.photoUrl || null, color: w.color || null, ...(w.solid ? { solid: true } : {}),
      paint: Array.isArray(w.paint) ? w.paint.filter((p) => p && typeof p.color === 'string').map((p) => ({ ...p })) : [],
    }));
    const known = new Set(walls.map((w) => w.id));
    return standardDoors({
      walls,
      doors: (data.doors || []).filter((d) => known.has(d.wallId)).map((d) => ({
        id: d.id || genId('d'), wallId: d.wallId, t: d.t, width: d.width ?? usualWidth(d.style), height: d.height ?? 2.1,
        style: d.style || 'single', swingDir: d.swingDir ?? 1, hingeSide: d.hingeSide ?? 'start',
        ...(d.balcony ? { balcony: { ...d.balcony } } : {}), ...(d.steps ? { steps: d.steps } : {}), ...(d.sized ? { sized: true } : {}), ...(d.design ? { design: cleanDesign(d.design) } : {}),
      })),
      windows: (data.windows || []).filter((w) => known.has(w.wallId)).map((w) => ({
        id: w.id || genId('win'), wallId: w.wallId, t: w.t, width: w.width ?? 1.4, height: w.height ?? 1.35, sillHeight: w.sillHeight ?? 0.9, ...(w.shape ? { shape: w.shape } : {}),
      })),
      furniture: (data.furniture || []).map((f) => normaliseItem({ ...f, id: f.id || genId('furn') })),
      roomMeta: (data.roomMeta || []).map((m) => ({ ...m })),
      spawn: data.spawn ? { ...data.spawn } : centreOf(walls),
    });
  }

  loadPlanData(data, { keepBlueprint = false, whole = !keepBlueprint } = {}) {
    this.pushHistory();
    loadAssets(data.assets);
    if (data.levels?.length) {
      const level = Math.max(0, Math.min(data.levels.length - 1, data.level || 0));
      this.state.levels = data.levels.map((l, i) => ({ id: l.id || genId('level'), name: String(l.name || `Floor ${i + 1}`).slice(0, 40), ...this.readLevel(i === level && data.walls ? data : l) }));
      this.state.level = level;
    } else if (whole) { this.state.levels = []; this.state.level = 0; } // a plan picture fills only the storey in view
    if (!keepBlueprint) this.pictures.clear();
    Object.assign(this.state, data.levels?.length ? pickLevel(this.state.levels[this.state.level]) : this.readLevel(data));
    this.state.focusRoom = data.focusRoom ?? null;
    {
      const had = this.state.settings.ownDoors || [];
      this.state.settings = { ...this.state.settings, outside: null, outlook: null, kind: null, floor: null, views: [], shots: [], cover: null, from: null, scenery: null, look: null, attic: null, raise: 0, saved: null, crown: false, recessed: false, ...data.settings };
      // Doors added from a link stay at hand in every home
      const mine = [...(data.settings?.ownDoors || []), ...had].map((d) => d && { ...cleanDesign(d), photo: /^data:image\//.test(d.photo) ? d.photo : null }).filter((d) => d?.id);
      this.state.settings.ownDoors = mine.filter((d, i) => mine.findIndex((q) => q.id === d.id) === i).slice(0, 40);
      // Homes saved before this was asked: one storey with a balcony up in the air is an apartment
      const { settings, levels, doors } = this.state;
      // Views kept before they were cut out of their pictures hold frames and railings: they wait to be matched again
      if (settings.views?.some((v) => !v.cut)) { settings.shots = [...settings.shots, ...settings.views.filter((v) => !v.cut).map(({ id }) => ({ id }))]; settings.views = settings.views.filter((v) => v.cut); }
      if (!settings.kind && levels.length < 2 && doors.some((d) => d.balcony?.high)) settings.kind = 'apartment';
    }
    if (!keepBlueprint) {
      this.state.blueprint = {
        image: null,
        name: '',
        widthPx: 0,
        heightPx: 0,
        opacity: 0.55,
        visible: true,
      };
    }
    this.state.selected = null;
    this.emit('planLoaded');
  }

  clearWalls() {
    this.pushHistory();
    this.state.levels = [];
    this.state.level = 0;
    this.state.walls = [];
    this.state.doors = [];
    this.state.windows = [];
    this.state.furniture = [];
    this.state.roomMeta = [];
    this.state.focusRoom = null;
    this.state.selected = null;
    this.emit('geometry');
  }

  rescaleAll(factor) {
    if (!Number.isFinite(factor) || factor <= 0.05 || factor > 20) return;
    this.pushHistory();
    this.scaleBy(factor);
    this.emit('geometry');
  }

  scaleBy(factor) {
    for (const w of this.state.walls) {
      if (w.solid) w.thickness *= factor;
      w.x1 *= factor;
      w.y1 *= factor;
      w.x2 *= factor;
      w.y2 *= factor;
    }
    for (const f of [...this.state.furniture, ...this.state.roomMeta]) {
      f.x *= factor;
      f.y *= factor;
    }
    for (const o of [...this.state.doors, ...this.state.windows]) o.width *= factor;
    this.state.spawn.x *= factor;
    this.state.spawn.y *= factor;
    this.state.settings.pixelsPerMeter = this.state.settings.pixelsPerMeter / factor;
  }

  exportProjectJSON() {
    return JSON.stringify(
      {
        version: 3,
        level: this.state.level,
        levels: this.state.levels.map((l, i) => (i === this.state.level ? { id: l.id, name: l.name } : l)),
        walls: this.state.walls,
        doors: this.state.doors,
        windows: this.state.windows,
        furniture: this.state.furniture,
        assets: assetsFor(this.floors().flatMap((l) => l.furniture), [...(this.state.settings.views || []), ...(this.state.settings.shots || []), { id: this.state.settings.cover }]),
        roomMeta: this.state.roomMeta,
        focusRoom: this.state.focusRoom,
        spawn: this.state.spawn,
        settings: this.state.settings,
      },
      null,
      2
    );
  }
}

export const store = new Store();
