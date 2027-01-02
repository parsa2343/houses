/**
 * Interactive 2D Architectural Blueprint Editor (HiDPI HTML5 Canvas).
 * Supports panning, zooming, wall drawing with endpoint & angle snapping,
 * door/window placement & sliding, endpoint dragging, scale calibration,
 * and spawn placement.
 */

import { usualWidth } from '../geometry/doors.js';
import { pointOnWall } from '../geometry/faces.js';
import { footprint } from '../furniture/parts.js';
import { itemParts, itemSlots } from '../furniture/catalog.js';
import { clearances, corners, findConflicts, isFlat, snapItem } from '../geometry/fit.js';
import { chosenRoom, knownOf, roomAt, roomNames, roomsOf } from '../geometry/rooms.js';
import { fmt, fmtArea, fmtDims } from '../utils/units.js';

const ACCENT = '#14573f';
const BAD = '#c22f2f';
const FONT = '"DM Sans", system-ui, sans-serif';

export class BlueprintEditor {
  constructor(canvas, store, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.store = store;
    this.onCalibrateComplete = callbacks.onCalibrateComplete || (() => {});
    this.onAnchor = callbacks.onAnchor || (() => {});
    this.onStatusChange = callbacks.onStatusChange || (() => {});

    // Camera transform: screen = world * zoom + pan
    this.zoom = 56; // pixels per meter on screen
    this.panX = 0;
    this.panY = 0;

    // Interaction state
    this.mouseScreen = { x: 0, y: 0 };
    this.mouseWorld = { x: 0, y: 0 };
    this.isPanning = false;
    this.spaceDown = false;
    this.panStart = { x: 0, y: 0, panX: 0, panY: 0 };

    // Tool-specific state
    this.drawStart = null; // { x, y } for wall tool
    this.calibrateStart = null; // { x, y }
    this.dragTarget = null; // { kind: 'endpoint'|'door'|'window'|'spawn', ... }
    this.hoverSnap = null; // { x, y, type }
    this.hoverOpening = null; // { wall, t, type: 'door'|'window' }

    this.bindEvents();
    this.resize();
    this.fitToContent();
  }

  bindEvents() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this.canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
    window.addEventListener('mousemove', (e) => this.onMouseMove(e));
    window.addEventListener('mouseup', (e) => this.onMouseUp(e));
    this.canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.drawStart) {
        this.drawStart = null;
        this.render();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        this.spaceDown = true;
        this.updateCursor();
      }
      if (e.key === 'Escape') {
        this.drawStart = null;
        this.calibrateStart = null;
        this.dragTarget = null;
        this.render();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.spaceDown = false;
        this.updateCursor();
      }
    });

    // Touch support: single-finger tool interaction + two-finger pinch zoom/pan
    this.pinchState = null;
    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        if (this.store.state.mode !== '2d') return;
        e.preventDefault();
        if (e.touches.length === 2) {
          this.dragTarget = null;
          this.isPanning = false;
          const [t1, t2] = e.touches;
          const rect = this.canvas.getBoundingClientRect();
          const cx = (t1.clientX + t2.clientX) / 2 - rect.left;
          const cy = (t1.clientY + t2.clientY) / 2 - rect.top;
          this.pinchState = {
            dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
            cx,
            cy,
            zoom: this.zoom,
            panX: this.panX,
            panY: this.panY,
          };
          return;
        }
        if (e.touches.length === 1) {
          this.pinchState = null;
          const t = e.touches[0];
          this.onMouseDown({ clientX: t.clientX, clientY: t.clientY, button: 0, shiftKey: false });
        }
      },
      { passive: false }
    );

    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (this.store.state.mode !== '2d') return;
        e.preventDefault();
        if (e.touches.length === 2 && this.pinchState) {
          const [t1, t2] = e.touches;
          const rect = this.canvas.getBoundingClientRect();
          const cx = (t1.clientX + t2.clientX) / 2 - rect.left;
          const cy = (t1.clientY + t2.clientY) / 2 - rect.top;
          const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          const ratio = dist / Math.max(10, this.pinchState.dist);
          const nextZoom = Math.max(12, Math.min(260, this.pinchState.zoom * ratio));

          const worldCenterX = (this.pinchState.cx - this.pinchState.panX) / this.pinchState.zoom;
          const worldCenterY = (this.pinchState.cy - this.pinchState.panY) / this.pinchState.zoom;
          this.zoom = nextZoom;
          this.panX = cx - worldCenterX * nextZoom;
          this.panY = cy - worldCenterY * nextZoom;
          this.render();
          return;
        }
        if (e.touches.length === 1 && !this.pinchState) {
          const t = e.touches[0];
          this.onMouseMove({ clientX: t.clientX, clientY: t.clientY, shiftKey: false });
        }
      },
      { passive: false }
    );

    const endTouch = (e) => {
      if (e.touches.length < 2) {
        this.pinchState = null;
      }
      if (e.touches.length === 0) {
        this.onMouseUp();
      }
    };
    this.canvas.addEventListener('touchend', endTouch, { passive: true });
    this.canvas.addEventListener('touchcancel', endTouch, { passive: true });
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.panX === 0 && this.panY === 0) {
      this.panX = this.width / 2;
      this.panY = this.height / 2;
    }
    this.render();
  }

  worldToScreen(wx, wy) {
    return {
      x: wx * this.zoom + this.panX,
      y: wy * this.zoom + this.panY,
    };
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.panX) / this.zoom,
      y: (sy - this.panY) / this.zoom,
    };
  }

  fitToContent() {
    const { walls, blueprint, settings } = this.store.state;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

    for (const w of walls) {
      minX = Math.min(minX, w.x1, w.x2);
      maxX = Math.max(maxX, w.x1, w.x2);
      minY = Math.min(minY, w.y1, w.y2);
      maxY = Math.max(maxY, w.y1, w.y2);
    }

    if (blueprint.image && blueprint.widthPx > 0) {
      const bw = blueprint.widthPx / settings.pixelsPerMeter;
      const bh = blueprint.heightPx / settings.pixelsPerMeter;
      minX = Math.min(minX, -bw / 2);
      maxX = Math.max(maxX, bw / 2);
      minY = Math.min(minY, -bh / 2);
      maxY = Math.max(maxY, bh / 2);
    }

    if (!Number.isFinite(minX)) {
      this.zoom = 56;
      this.panX = this.width / 2;
      this.panY = this.height / 2;
      this.render();
      return;
    }

    const spanX = Math.max(2, maxX - minX);
    const spanY = Math.max(2, maxY - minY);
    const pad = Math.min(90, this.width * 0.08);
    const tools = this.canvas.parentElement.querySelector('.toolbar')?.offsetWidth || 0;
    const left = this.width < 700 && tools ? tools + 8 : 0; // on a phone the tools would cover the plan
    const zx = (this.width - left - pad * 2) / spanX;
    const zy = (this.height - pad * 2) / spanY;
    this.zoom = Math.max(14, Math.min(180, Math.min(zx, zy)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    this.panX = (this.width + left) / 2 - cx * this.zoom;
    this.panY = this.height / 2 - cy * this.zoom;
    this.render();
  }

  /** Brings one room to the middle, large enough to work on. */
  goTo(room) {
    const b = room.bounds;
    this.zoom = Math.max(14, Math.min(150, Math.min(this.width / (b.maxX - b.minX + 2.4), this.height / (b.maxY - b.minY + 2.4))));
    this.panX = this.width / 2 - ((b.minX + b.maxX) / 2) * this.zoom;
    this.panY = this.height / 2 - ((b.minY + b.maxY) / 2) * this.zoom;
    this.render();
  }

  updateCursor() {
    if (this.isPanning || this.spaceDown || this.store.state.tool === 'pan') {
      this.canvas.style.cursor = this.isPanning ? 'grabbing' : 'grab';
      return;
    }
    const tool = this.store.state.tool;
    if (tool === 'wall' || tool === 'door' || tool === 'window' || tool === 'calibrate' || tool === 'spawn') {
      this.canvas.style.cursor = 'crosshair';
    } else {
      this.canvas.style.cursor = 'default';
    }
  }

  snapPoint(wx, wy, ignoreWallId = null, anchor = null, shiftKey = false) {
    const snapDist = 14 / this.zoom;
    let best = null;
    let bestD = snapDist;

    // 1. Snap to existing wall endpoints
    for (const w of this.store.state.walls) {
      if (w.id === ignoreWallId) continue;
      for (const pt of [
        { x: w.x1, y: w.y1 },
        { x: w.x2, y: w.y2 },
      ]) {
        const d = Math.hypot(wx - pt.x, wy - pt.y);
        if (d < bestD) {
          bestD = d;
          best = { x: pt.x, y: pt.y, snapped: 'endpoint' };
        }
      }
    }
    if (best) return best;

    // 2. Orthogonal / 45-degree lock from anchor
    let rx = wx;
    let ry = wy;
    if (anchor) {
      const dx = wx - anchor.x;
      const dy = wy - anchor.y;
      const angle = Math.atan2(dy, dx);
      const dist = Math.hypot(dx, dy);
      if (shiftKey) {
        const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
        rx = anchor.x + Math.cos(snappedAngle) * dist;
        ry = anchor.y + Math.sin(snappedAngle) * dist;
      } else {
        // Gentle magnetic snap to horizontal/vertical within 4 degrees
        const deg = ((angle * 180) / Math.PI + 360) % 90;
        if (deg < 4 || deg > 86) {
          const ortho = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
          rx = anchor.x + Math.cos(ortho) * dist;
          ry = anchor.y + Math.sin(ortho) * dist;
        }
      }
    }

    // 3. Snap to 0.05m grid
    const grid = 0.05;
    return {
      x: Math.round(rx / grid) * grid,
      y: Math.round(ry / grid) * grid,
      snapped: 'grid',
    };
  }

  findClosestWall(wx, wy, maxDistMeters = 0.35) {
    let best = null;
    let bestDist = maxDistMeters;
    for (const wall of this.store.state.walls) {
      const proj = projectPointToSegment(wx, wy, wall.x1, wall.y1, wall.x2, wall.y2);
      if (proj.dist < bestDist) {
        bestDist = proj.dist;
        best = { wall, t: proj.t, dist: proj.dist, x: proj.x, y: proj.y };
      }
    }
    return best;
  }

  hitTest(wx, wy) {
    const tol = Math.max(0.18, 12 / this.zoom);
    const { walls, doors, windows, spawn, selected, furniture = [] } = this.store.state;

    // 1. If a wall is selected, test its endpoints first for dragging
    if (selected && selected.type === 'wall') {
      const w = this.store.getWall(selected.id);
      if (w) {
        if (Math.hypot(wx - w.x1, wy - w.y1) < tol) {
          return { kind: 'endpoint', wall: w, which: 'start' };
        }
        if (Math.hypot(wx - w.x2, wy - w.y2) < tol) {
          return { kind: 'endpoint', wall: w, which: 'end' };
        }
      }
    }

    // 2. Test spawn marker
    if (Math.hypot(wx - spawn.x, wy - spawn.y) < Math.max(0.28, 16 / this.zoom)) {
      return { kind: 'spawn' };
    }

    // 3. Test doors
    for (const d of doors) {
      const wall = this.store.getWall(d.wallId);
      if (!wall) continue;
      const cx = wall.x1 + (wall.x2 - wall.x1) * d.t;
      const cy = wall.y1 + (wall.y2 - wall.y1) * d.t;
      if (Math.hypot(wx - cx, wy - cy) < Math.max(d.width * 0.5, tol)) {
        return { kind: 'door', door: d, wall };
      }
    }

    // 4. Test windows
    for (const win of windows) {
      const wall = this.store.getWall(win.wallId);
      if (!wall) continue;
      const cx = wall.x1 + (wall.x2 - wall.x1) * win.t;
      const cy = wall.y1 + (wall.y2 - wall.y1) * win.t;
      if (Math.hypot(wx - cx, wy - cy) < Math.max(win.width * 0.5, tol)) {
        return { kind: 'window', win, wall };
      }
    }

    // 5. Test walls (only their real thickness when furniture stands against them)
    const closest = this.findClosestWall(wx, wy, furniture.length ? 0.12 : Math.max(0.22, 12 / this.zoom));
    if (closest) {
      return { kind: 'wall', wall: closest.wall };
    }

    // 6. Test furniture (non-rugs first so items on top of rugs are selectable first)
    const ordered = [
      ...furniture.filter((f) => f.category !== 'rug'),
      ...furniture.filter((f) => f.category === 'rug'),
    ];
    // Smallest first, so a lamp on a table stays reachable
    ordered.sort((a, b) => (a.category === 'rug') - (b.category === 'rug') || a.width * a.depth - b.width * b.depth);
    for (let i = 0; i < ordered.length; i++) {
      const f = ordered[i];
      const dx = wx - f.x;
      const dy = wy - f.y;
      const cos = Math.cos(-(f.rotation || 0));
      const sin = Math.sin(-(f.rotation || 0));
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= f.width / 2 + 0.06 && Math.abs(ly) <= f.depth / 2 + 0.06) {
        return { kind: 'furniture', item: f, offsetX: dx, offsetY: dy };
      }
    }

    return null;
  }

  onMouseDown(e) {
    if (this.store.state.mode !== '2d') return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wpt = this.screenToWorld(sx, sy);

    // Middle click or Space+Left click or Pan tool -> pan
    if (e.button === 1 || this.spaceDown || this.store.state.tool === 'pan') {
      this.isPanning = true;
      this.panStart = { x: sx, y: sy, panX: this.panX, panY: this.panY };
      this.updateCursor();
      return;
    }
    if (e.button !== 0) return;

    const tool = this.store.state.tool;

    if (tool === 'wall') {
      const pt = this.snapPoint(wpt.x, wpt.y, null, this.drawStart, e.shiftKey);
      if (!this.drawStart) {
        this.drawStart = { x: pt.x, y: pt.y };
      } else {
        const wall = this.store.addWall(this.drawStart.x, this.drawStart.y, pt.x, pt.y);
        if (wall) {
          // Chain seamlessly to next wall
          this.drawStart = { x: pt.x, y: pt.y };
        }
      }
      this.render();
      return;
    }

    if (tool === 'door') {
      // If tapping an existing door, grab & drag it instead of stacking a duplicate
      for (const d of this.store.state.doors) {
        const dw = this.store.getWall(d.wallId);
        if (!dw) continue;
        const dcx = dw.x1 + (dw.x2 - dw.x1) * d.t;
        const dcy = dw.y1 + (dw.y2 - dw.y1) * d.t;
        if (Math.hypot(wpt.x - dcx, wpt.y - dcy) < Math.max(d.width * 0.55, 22 / this.zoom)) {
          this.store.state.selected = { type: 'door', id: d.id };
          this.store.pushHistory();
          this.dragTarget = { kind: 'door', door: d, wall: dw };
          this.store.emit('selection');
          this.render();
          return;
        }
      }

      let created = this.store.fillGap(wpt.x, wpt.y, 'door');
      if (created) { this.render(); return; }
      const tightHit = this.findClosestWall(wpt.x, wpt.y, Math.max(0.32, 18 / this.zoom));
      if (tightHit) {
        created = this.store.addDoor(tightHit.wall.id, tightHit.t);
      } else {
        // First try bridging an open doorway hole between two collinear wall ends
        created = this.store.bridgeGapAndAddDoor(wpt.x, wpt.y);
        if (!created) {
          // Otherwise snap generously to the nearest wall
          const wideHit = this.findClosestWall(wpt.x, wpt.y, Math.max(0.95, 54 / this.zoom));
          if (wideHit) created = this.store.addDoor(wideHit.wall.id, wideHit.t);
        }
      }
      // Immediately allow dragging the newly placed door into exact position
      if (created) {
        const hostWall = this.store.getWall(created.wallId);
        if (hostWall) {
          this.dragTarget = { kind: 'door', door: created, wall: hostWall };
        }
      }
      this.render();
      return;
    }

    if (tool === 'window') {
      if (this.store.fillGap(wpt.x, wpt.y, 'window')) { this.render(); return; }
      const hit = this.findClosestWall(wpt.x, wpt.y, Math.max(0.75, 42 / this.zoom));
      if (hit) {
        const created = this.store.addWindow(hit.wall.id, hit.t);
        if (created) {
          this.dragTarget = { kind: 'window', win: created, wall: hit.wall };
        }
      }
      this.render();
      return;
    }

    if (tool === 'calibrate') {
      if (!this.calibrateStart) {
        this.calibrateStart = { x: wpt.x, y: wpt.y };
        this.onStatusChange('Click the second point of the known distance...');
      } else {
        const distMeters = Math.hypot(wpt.x - this.calibrateStart.x, wpt.y - this.calibrateStart.y);
        this.calibrateStart = null;
        if (distMeters > 0.05) {
          this.onCalibrateComplete(distMeters);
        }
      }
      this.render();
      return;
    }

    if (tool === 'spawn') {
      this.store.pushHistory();
      this.store.state.spawn.x = Math.round(wpt.x * 20) / 20;
      this.store.state.spawn.y = Math.round(wpt.y * 20) / 20;
      this.dragTarget = { kind: 'spawnAngle' };
      this.store.emit('geometry');
      this.render();
      return;
    }

    // Select tool: tap objects to select/drag, or drag empty space with 1 finger to pan
    const hit = this.hitTest(wpt.x, wpt.y);
    if (!hit) {
      // A tap on a floor chooses that room; a drag moves the plan
      const room = roomAt(roomsOf(this.store.state), wpt.x, wpt.y);
      if (!room) this.store.state.focusRoom = null;
      this.store.state.selected = room && { type: 'floor', id: room.id };
      this.store.emit('selection');
      this.isPanning = true;
      this.panStart = { x: sx, y: sy, panX: this.panX, panY: this.panY };
      this.updateCursor();
      this.render();
      return;
    }

    if (hit.kind === 'endpoint') {
      this.store.pushHistory();
      this.dragTarget = hit;
    } else if (hit.kind === 'spawn') {
      this.store.pushHistory();
      this.dragTarget = { kind: 'spawn' };
    } else if (hit.kind === 'door') {
      this.store.state.selected = { type: 'door', id: hit.door.id };
      this.store.pushHistory();
      this.dragTarget = { kind: 'door', door: hit.door, wall: hit.wall };
      this.store.emit('selection');
    } else if (hit.kind === 'window') {
      this.store.state.selected = { type: 'window', id: hit.win.id };
      this.store.pushHistory();
      this.dragTarget = { kind: 'window', win: hit.win, wall: hit.wall };
      this.store.emit('selection');
    } else if (hit.kind === 'wall') {
      this.store.state.selected = { type: 'wall', id: hit.wall.id, ...pointOnWall(hit.wall, wpt.x, wpt.y) };
      this.store.emit('selection');
    } else if (hit.kind === 'furniture') {
      this.store.state.selected = { type: 'furniture', id: hit.item.id };
      this.store.pushHistory();
      this.dragTarget = {
        kind: 'furniture',
        item: hit.item,
        offsetX: hit.offsetX,
        offsetY: hit.offsetY,
      };
      this.store.emit('selection');
    }
    this.render();
  }

  onMouseMove(e) {
    if (this.store.state.mode !== '2d') return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    this.mouseScreen = { x: sx, y: sy };

    if (this.isPanning) {
      this.panX = this.panStart.panX + (sx - this.panStart.x);
      this.panY = this.panStart.panY + (sy - this.panStart.y);
      this.render();
      return;
    }

    const wpt = this.screenToWorld(sx, sy);
    this.mouseWorld = wpt;

    if (this.dragTarget) {
      if (this.dragTarget.kind === 'endpoint') {
        const w = this.dragTarget.wall;
        const anchor =
          this.dragTarget.which === 'start' ? { x: w.x2, y: w.y2 } : { x: w.x1, y: w.y1 };
        const snapped = this.snapPoint(wpt.x, wpt.y, w.id, anchor, e.shiftKey);
        if (this.dragTarget.which === 'start') {
          w.x1 = snapped.x;
          w.y1 = snapped.y;
        } else {
          w.x2 = snapped.x;
          w.y2 = snapped.y;
        }
        this.store.emit('geometry');
      } else if (this.dragTarget.kind === 'door') {
        const { door } = this.dragTarget;
        // Allow seamlessly sliding along the current wall OR dragging onto another wall!
        const nearest = this.findClosestWall(wpt.x, wpt.y, Math.max(0.9, 50 / this.zoom));
        const wall = nearest ? nearest.wall : this.dragTarget.wall;
        if (nearest && nearest.wall.id !== door.wallId) {
          door.wallId = nearest.wall.id;
          this.dragTarget.wall = nearest.wall;
        }
        const proj = projectPointToSegment(wpt.x, wpt.y, wall.x1, wall.y1, wall.x2, wall.y2);
        const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
        const margin = Math.min(0.45, (door.width / 2 + 0.04) / Math.max(0.2, len));
        door.t = Math.max(margin, Math.min(1 - margin, proj.t));
        this.store.emit('geometry');
      } else if (this.dragTarget.kind === 'window') {
        const { win } = this.dragTarget;
        const nearest = this.findClosestWall(wpt.x, wpt.y, Math.max(0.9, 50 / this.zoom));
        const wall = nearest ? nearest.wall : this.dragTarget.wall;
        if (nearest && nearest.wall.id !== win.wallId) {
          win.wallId = nearest.wall.id;
          this.dragTarget.wall = nearest.wall;
        }
        const proj = projectPointToSegment(wpt.x, wpt.y, wall.x1, wall.y1, wall.x2, wall.y2);
        const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
        const margin = Math.min(0.45, (win.width / 2 + 0.04) / Math.max(0.2, len));
        win.t = Math.max(margin, Math.min(1 - margin, proj.t));
        this.store.emit('geometry');
      } else if (this.dragTarget.kind === 'furniture') {
        const { item, offsetX, offsetY } = this.dragTarget;
        const want = { ...item, x: wpt.x - offsetX, y: wpt.y - offsetY };
        const to = e.altKey || isFlat(item) ? want : snapItem(want, this.store.state);
        item.x = Math.round(to.x * 1000) / 1000;
        item.y = Math.round(to.y * 1000) / 1000;
        this.store.emit('move');
      } else if (this.dragTarget.kind === 'spawn') {
        this.store.state.spawn.x = Math.round(wpt.x * 20) / 20;
        this.store.state.spawn.y = Math.round(wpt.y * 20) / 20;
        this.store.emit('geometry');
      } else if (this.dragTarget.kind === 'spawnAngle') {
        const dx = wpt.x - this.store.state.spawn.x;
        const dy = wpt.y - this.store.state.spawn.y;
        if (Math.hypot(dx, dy) > 0.15) {
          this.store.state.spawn.angle = Math.atan2(dy, dx);
        }
      }
      this.render();
      return;
    }

    const tool = this.store.state.tool;
    this.hoverSnap = null;
    this.hoverOpening = null;

    if (tool === 'wall') {
      this.hoverSnap = this.snapPoint(wpt.x, wpt.y, null, this.drawStart, e.shiftKey);
      this.render();
    } else if (tool === 'door' || tool === 'window') {
      const hit = this.findClosestWall(wpt.x, wpt.y, Math.max(0.45, 24 / this.zoom));
      if (hit) {
        this.hoverOpening = { wall: hit.wall, t: hit.t, type: tool };
      }
      this.render();
    } else if (tool === 'calibrate' && this.calibrateStart) {
      this.render();
    }
  }

  onMouseUp() {
    const dragged = this.dragTarget?.kind === 'furniture';
    this.isPanning = false;
    this.dragTarget = null;
    if (dragged) this.store.emit('geometry');
    this.updateCursor();
  }

  zoomBy(f) {
    const c = this.screenToWorld(this.width / 2, this.height / 2);
    this.zoom = Math.max(12, Math.min(260, this.zoom * f));
    this.panX = this.width / 2 - c.x * this.zoom;
    this.panY = this.height / 2 - c.y * this.zoom;
    this.render();
  }

  onWheel(e) {
    if (this.store.state.mode !== '2d') return;
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = this.screenToWorld(sx, sy);

    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.zoom = Math.max(12, Math.min(260, this.zoom * factor));

    this.panX = sx - before.x * this.zoom;
    this.panY = sy - before.y * this.zoom;
    this.render();
  }

  render() {
    const ctx = this.ctx;
    const { walls, doors, windows, spawn, selected, blueprint, settings, tool } = this.store.state;

    // Drafting paper background
    ctx.fillStyle = '#F0F4F2';
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle architectural 1m drafting ticks / grid
    this.drawGrid(ctx);

    // Blueprint image underlay
    if (blueprint.image && blueprint.visible && blueprint.widthPx > 0) {
      const bw = (blueprint.widthPx / settings.pixelsPerMeter) * this.zoom;
      const bh = (blueprint.heightPx / settings.pixelsPerMeter) * this.zoom;
      const origin = this.worldToScreen(0, 0);
      ctx.save();
      ctx.globalAlpha = blueprint.opacity;
      ctx.drawImage(blueprint.image, origin.x - bw / 2, origin.y - bh / 2, bw, bh);
      ctx.restore();
    }

    this.selectionLabels = null;
    this.drawRooms(ctx);

    // Furniture (rugs first, then solid items, drawn cleanly beneath walls)
    const furniture = this.store.state.furniture || [];
    for (const item of furniture) {
      if (item.category !== 'rug') continue;
      const isSelected = selected && selected.type === 'furniture' && selected.id === item.id;
      this.drawFurniture(ctx, item, isSelected);
    }
    const heightOf = (f) => (f.elevation || 0) + f.height;
    for (const item of [...furniture].sort((a, b) => heightOf(a) - heightOf(b))) {
      if (item.category === 'rug') continue;
      const isSelected = selected && selected.type === 'furniture' && selected.id === item.id;
      this.drawFurniture(ctx, item, isSelected);
    }

    // Walls
    for (const wall of walls) {
      const isSelected = selected && selected.type === 'wall' && selected.id === wall.id;
      this.drawWall(ctx, wall, isSelected);
    }

    // Windows (drawn over walls)
    for (const win of windows) {
      const wall = this.store.getWall(win.wallId);
      if (!wall) continue;
      const isSelected = selected && selected.type === 'window' && selected.id === win.id;
      this.drawWindow(ctx, wall, win, isSelected, false);
    }

    // Doors (drawn over walls with swing arc)
    for (const door of doors) {
      const wall = this.store.getWall(door.wallId);
      if (!wall) continue;
      const isSelected = selected && selected.type === 'door' && selected.id === door.id;
      this.drawDoor(ctx, wall, door, isSelected, false);
    }

    // Hover preview for Door / Window placement
    if (this.hoverOpening) {
      const { wall, t, type } = this.hoverOpening;
      if (type === 'door') {
        const style = this.store.state.doorStyle || 'single';
        const w = usualWidth(style);
        this.drawDoor(ctx, wall, { t, width: w, style, swingDir: 1, hingeSide: 'start' }, false, true);
      } else {
        this.drawWindow(ctx, wall, { t, width: 1.4 }, false, true);
      }
    }

    // Active wall drawing preview
    if (tool === 'wall' && this.drawStart && this.hoverSnap) {
      const p1 = this.worldToScreen(this.drawStart.x, this.drawStart.y);
      const p2 = this.worldToScreen(this.hoverSnap.x, this.hoverSnap.y);
      ctx.save();
      ctx.strokeStyle = '#14573F';
      ctx.lineWidth = Math.max(3, settings.wallThickness * this.zoom);
      ctx.lineCap = 'square';
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.restore();

      const dist = Math.hypot(this.hoverSnap.x - this.drawStart.x, this.hoverSnap.y - this.drawStart.y);
      if (dist > 0.05) {
        this.drawDimensionPill(ctx, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2 - 14, fmt(dist, settings.units));
      }
    }

    // Snap indicator
    if (tool === 'wall' && this.hoverSnap) {
      const sp = this.worldToScreen(this.hoverSnap.x, this.hoverSnap.y);
      ctx.save();
      ctx.fillStyle = this.hoverSnap.snapped === 'endpoint' ? '#14573F' : '#18191B';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, this.hoverSnap.snapped === 'endpoint' ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Scale calibration preview line
    if (tool === 'calibrate' && this.calibrateStart) {
      const p1 = this.worldToScreen(this.calibrateStart.x, this.calibrateStart.y);
      const p2 = this.mouseScreen;
      ctx.save();
      ctx.strokeStyle = '#14573F';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#14573F';
      ctx.beginPath();
      ctx.arc(p1.x, p1.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    this.roomLabels();
    const sel = selected?.type === 'furniture' && this.store.getFurniture(selected.id);
    if (sel) {
      const pts = corners(sel).map((c) => this.worldToScreen(c.x, c.y));
      const out = sel.depth / 2 + 26 / this.zoom;
      const t = this.worldToScreen(sel.x - Math.sin(sel.rotation || 0) * out, sel.y + Math.cos(sel.rotation || 0) * out);
      const mid = this.worldToScreen(sel.x, sel.y);
      this.onAnchor({ centre: [mid.x, mid.y, (Math.max(sel.width, sel.depth) / 2) * this.zoom], x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2, y: Math.min(...pts.map((q) => q.y)), turn: sel.category === 'wall' ? null : [t.x, t.y] });
    }
    this.selectionLabels?.();

    // Spawn marker
    this.drawSpawn(ctx, spawn);

    // Scale bar in bottom-left
    this.drawScaleBar(ctx);
  }

  drawGrid(ctx) {
    const stepM = this.zoom < 28 ? 2 : this.zoom < 60 ? 1 : 0.5;
    const stepPx = stepM * this.zoom;
    const startX = ((this.panX % stepPx) + stepPx) % stepPx;
    const startY = ((this.panY % stepPx) + stepPx) % stepPx;

    ctx.save();
    ctx.strokeStyle = 'rgba(24, 25, 27, 0.055)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x < this.width; x += stepPx) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
    }
    for (let y = startY; y < this.height; y += stepPx) {
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
    }
    ctx.stroke();

    // Subtle origin crosshair
    const origin = this.worldToScreen(0, 0);
    ctx.strokeStyle = 'rgba(24, 25, 27, 0.14)';
    ctx.beginPath();
    ctx.moveTo(origin.x - 10, origin.y);
    ctx.lineTo(origin.x + 10, origin.y);
    ctx.moveTo(origin.x, origin.y - 10);
    ctx.lineTo(origin.x, origin.y + 10);
    ctx.stroke();
    ctx.restore();
  }

  drawWall(ctx, wall, isSelected) {
    const p1 = this.worldToScreen(wall.x1, wall.y1);
    const p2 = this.worldToScreen(wall.x2, wall.y2);
    const thickPx = Math.max(4, wall.thickness * this.zoom);

    ctx.save();
    ctx.lineCap = 'square';
    ctx.strokeStyle = isSelected ? '#14573F' : '#23262B';
    ctx.lineWidth = thickPx;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    // Inner core line for crisp architectural drafting feel
    ctx.strokeStyle = isSelected ? '#3F8A6C' : '#3C4048';
    ctx.lineWidth = Math.max(1, thickPx - 3);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.restore();

    if (isSelected) {
      // Draggable endpoint handles
      for (const pt of [p1, p2]) {
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#14573F';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      const len = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
      this.drawDimensionPill(ctx, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2 - 16, fmt(len, this.store.state.settings.units));
    }
  }

  drawWindow(ctx, wall, win, isSelected, isPreview) {
    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.1) return;
    const ux = dx / len;
    const uy = dy / len;

    const cx = wall.x1 + dx * win.t;
    const cy = wall.y1 + dy * win.t;
    const half = win.width / 2;

    const a = this.worldToScreen(cx - ux * half, cy - uy * half);
    const b = this.worldToScreen(cx + ux * half, cy + uy * half);
    const thickPx = Math.max(5, wall.thickness * this.zoom);

    ctx.save();
    if (isPreview) ctx.globalAlpha = 0.7;

    // Clear wall opening
    ctx.strokeStyle = '#F0F4F2';
    ctx.lineWidth = thickPx + 2;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    // Window glass & double sill lines
    const nx = -uy;
    const ny = ux;
    const off = thickPx * 0.34;
    ctx.strokeStyle = isSelected ? '#14573F' : '#2B6CB0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x + nx * off, a.y + ny * off);
    ctx.lineTo(b.x + nx * off, b.y + ny * off);
    ctx.moveTo(a.x - nx * off, a.y - ny * off);
    ctx.lineTo(b.x - nx * off, b.y - ny * off);
    ctx.stroke();

    // Center glass pane line
    ctx.strokeStyle = isSelected ? '#14573F' : '#63B3ED';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  drawDoor(ctx, wall, door, isSelected, isPreview) {
    const dx = wall.x2 - wall.x1;
    const dy = wall.y2 - wall.y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.1) return;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy * (door.swingDir || 1);
    const ny = ux * (door.swingDir || 1);

    const cx = wall.x1 + dx * door.t;
    const cy = wall.y1 + dy * door.t;
    const half = door.width / 2;

    const pStart = { x: cx - ux * half, y: cy - uy * half };
    const pEnd = { x: cx + ux * half, y: cy + uy * half };
    const hinge = door.hingeSide === 'end' ? pEnd : pStart;
    const latch = door.hingeSide === 'end' ? pStart : pEnd;

    const a = this.worldToScreen(pStart.x, pStart.y);
    const b = this.worldToScreen(pEnd.x, pEnd.y);
    const thickPx = Math.max(5, wall.thickness * this.zoom);
    const style = door.style || 'single';

    ctx.save();
    if (isPreview) ctx.globalAlpha = 0.7;

    // Clear wall opening
    ctx.strokeStyle = '#F0F4F2';
    ctx.lineWidth = thickPx + 2;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    const drawSwingLeaf = (hingePt, latchPt, leafLen) => {
      const hScr = this.worldToScreen(hingePt.x, hingePt.y);
      const openEnd = this.worldToScreen(hingePt.x + nx * leafLen, hingePt.y + ny * leafLen);
      const closedAngle = Math.atan2(latchPt.y - hingePt.y, latchPt.x - hingePt.x);
      const openAngle = Math.atan2(ny, nx);
      let diff = openAngle - closedAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const anticlockwise = diff < 0;

      ctx.strokeStyle = isSelected ? '#14573F' : '#8B5E3C';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(hScr.x, hScr.y, leafLen * this.zoom, closedAngle, openAngle, anticlockwise);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = isSelected ? '#14573F' : '#7A4B2A';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hScr.x, hScr.y);
      ctx.lineTo(openEnd.x, openEnd.y);
      ctx.stroke();
    };

    if (style === 'open' || style === 'passage') {
      // No wall here: only a thin line where one room passes into the other
      ctx.strokeStyle = isSelected ? '#14573F' : '#A9B4AE';
      ctx.lineWidth = isSelected ? 2.5 : 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (style === 'closet' || style === 'barn' || style === 'bifold' || style === 'patio' || style === 'garage') {
      // Overlapping sliding bypass closet doors (two parallel offset panels)
      const pnx = -uy;
      const pny = ux;
      const trackOff = Math.max(2.5, thickPx * 0.22);
      const midPt = { x: cx, y: cy };
      const overlap = door.width * 0.06;
      const leftEnd = this.worldToScreen(midPt.x + ux * overlap, midPt.y + uy * overlap);
      const rightStart = this.worldToScreen(midPt.x - ux * overlap, midPt.y - uy * overlap);

      ctx.strokeStyle = isSelected ? '#14573F' : '#6B4F3B';
      ctx.lineWidth = 3;
      ctx.lineCap = 'butt';
      // Back sliding panel
      ctx.beginPath();
      ctx.moveTo(a.x + pnx * trackOff, a.y + pny * trackOff);
      ctx.lineTo(leftEnd.x + pnx * trackOff, leftEnd.y + pny * trackOff);
      ctx.stroke();
      // Front sliding panel
      ctx.beginPath();
      ctx.moveTo(rightStart.x - pnx * trackOff, rightStart.y - pny * trackOff);
      ctx.lineTo(b.x - pnx * trackOff, b.y - pny * trackOff);
      ctx.stroke();
    } else if (style === 'double') {
      // Two opposing hinged leaves meeting at center
      const midPt = { x: cx, y: cy };
      drawSwingLeaf(pStart, midPt, door.width / 2);
      drawSwingLeaf(pEnd, midPt, door.width / 2);
    } else {
      // Single hinged door
      drawSwingLeaf(hinge, latch, door.width);
    }

    if (isSelected && !isPreview) {
      const cScr = this.worldToScreen(cx, cy);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#14573F';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cScr.x, cScr.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  /** Rooms: soft fill, name, clear width x depth and area. */
  drawRooms(ctx) {
    const { state } = this.store;
    const rooms = roomsOf(state);
    const u = state.settings.units;
    const names = roomNames(rooms, state);
    const chosen = chosenRoom(rooms, state);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of rooms) {
      ctx.fillStyle = chosen === r ? '#dcefe5' : '#ffffff';
      ctx.globalAlpha = state.blueprint.image && state.blueprint.visible ? 0.25 : 1;
      ctx.beginPath();
      r.poly.forEach((q, i) => { const p = this.worldToScreen(q.x, q.y); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); });
      ctx.fill();
      // Open stretches, where a door or window can go
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#14573F';
      ctx.lineWidth = state.tool === 'door' || state.tool === 'window' ? 3 : 1.5;
      ctx.setLineDash([5, 5]);
      for (const g of r.gaps) {
        const p = this.worldToScreen(g.x1, g.y1);
        const q = this.worldToScreen(g.x2, g.y2);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
    this.roomLabels = () => {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      for (const r of rooms) {
        const p = this.worldToScreen(r.center.x, r.center.y);
        const wide = r.width * this.zoom;
        if (wide < 60 && r !== chosen) continue;
        const text = (t, y, font, color) => { ctx.font = font; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 4; ctx.strokeText(t, p.x, y); ctx.fillStyle = color; ctx.fillText(t, p.x, y); };
        if (r === chosen) {
          ctx.font = `700 15px ${FONT}`;
          const w = ctx.measureText(names.get(r.id)).width + 22;
          ctx.fillStyle = '#14573f';
          ctx.beginPath(); ctx.roundRect(p.x - w / 2, p.y - 25, w, 26, 7); ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(names.get(r.id), p.x, p.y - 11);
        } else text(names.get(r.id), p.y - 9, `600 14px ${FONT}`, '#15181c');
        text(wide > 150 ? `${fmtDims([r.width, r.depth], u)} · ${fmtArea(r.area, u)}` : fmtArea(r.area, u), p.y + 9, `500 13px ${FONT}`, '#4b525b');
        if (wide > 90 && r.depth * this.zoom > 80 && knownOf(r, state).guess) text('No photo: guessed', p.y + 26, `600 12px ${FONT}`, '#8a5a00');
      }
      ctx.restore();
    };
  }

  /** The piece seen from above, drawn from the same parts as its 3D model. */
  drawFurniture(ctx, item, isSelected) {
    const p = this.worldToScreen(item.x, item.y);
    const z = this.zoom;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(item.rotation || 0);
    const hung = (item.elevation || 0) > 1.2 && item.height > 0.05;
    ctx.globalAlpha = hung ? 0.45 : item.category === 'rug' ? 0.75 : 1;
    ctx.strokeStyle = 'rgba(20,22,26,.42)';
    ctx.lineWidth = 0.8;
    if (item.glb) {
      ctx.fillStyle = '#d5d8dc';
      ctx.fillRect((-item.width / 2) * z, (-item.depth / 2) * z, item.width * z, item.depth * z);
      ctx.strokeRect((-item.width / 2) * z, (-item.depth / 2) * z, item.width * z, item.depth * z);
    } else {
      const { shapes, box } = planShapes(item);
      const kx = (item.width / (box.x1 - box.x0 || 1)) * z;
      const ky = (item.depth / (box.y1 - box.y0 || 1)) * z;
      const cx = (box.x0 + box.x1) / 2;
      const cy = (box.y0 + box.y1) / 2;
      const slots = itemSlots(item);
      for (const f of shapes) {
        ctx.fillStyle = slots[f.m]?.color || '#c9c4bb';
        ctx.beginPath();
        f.poly.forEach(([x, y], i) => { if (i) ctx.lineTo((x - cx) * kx, (y - cy) * ky); else ctx.moveTo((x - cx) * kx, (y - cy) * ky); });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
    if (!isSelected) return;

    const { state } = this.store;
    const u = state.settings.units;
    const color = findConflicts(item, state).length ? BAD : ACCENT;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    corners(item, 3 / z).forEach((c, i) => { const q = this.worldToScreen(c.x, c.y); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
    ctx.closePath();
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#5b636d';
    ctx.setLineDash([4, 3]);
    const gaps = isFlat(item) ? [] : clearances(item, state).filter((c) => c.dist > 0.015);
    for (const c of gaps) {
      const a = this.worldToScreen(c.x1, c.y1);
      const b = this.worldToScreen(c.x2, c.y2);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.restore();
    this.selectionLabels = () => {
      for (const c of gaps) if (c.dist * z > 34) { const m = this.worldToScreen((c.x1 + c.x2) / 2, (c.y1 + c.y2) / 2); this.drawDimensionPill(ctx, m.x, m.y, fmt(c.dist, u), '#ffffff', '#30363d'); }
      this.drawDimensionPill(ctx, p.x, p.y, fmtDims([item.width, item.depth], u), color);
    };
  }

  drawSpawn(ctx, spawn) {
    const p = this.worldToScreen(spawn.x, spawn.y);
    const angle = spawn.angle || 0;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);

    // View cone
    ctx.fillStyle = 'rgba(20, 87, 63, 0.16)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 26, -0.42, 0.42);
    ctx.closePath();
    ctx.fill();

    // Pin circle
    ctx.fillStyle = '#14573F';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Direction arrow
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(-2, -3.5);
    ctx.lineTo(-2, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawDimensionPill(ctx, x, y, text, bg = '#15181c', ink = '#ffffff') {
    ctx.save();
    ctx.font = '600 13px "DM Sans", system-ui, sans-serif';
    const metrics = ctx.measureText(text);
    const w = metrics.width + 12;
    const h = 22;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 4);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }

  drawScaleBar(ctx) {
    // Pick a clean meter length around 80-140px
    const candidates = this.store.state.settings.units === 'cm' ? [0.5, 1, 2, 5, 10] : [1, 2, 4, 5, 10, 20, 40].map((ft) => ft * 0.3048);
    let meters = candidates[1];
    for (const c of candidates) {
      if (c * this.zoom >= 55) {
        meters = c;
        break;
      }
    }
    const barPx = meters * this.zoom;
    const x = 18;
    const y = this.height - 20;

    ctx.save();
    ctx.strokeStyle = '#18191B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y);
    ctx.lineTo(x + barPx, y);
    ctx.lineTo(x + barPx, y - 5);
    ctx.stroke();

    ctx.fillStyle = '#18191B';
    ctx.font = '600 13px "DM Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(this.store.state.settings.units === 'cm' ? `${meters} m` : fmt(meters, this.store.state.settings.units), x, y - 8);
    ctx.restore();
  }
}

const planCache = new WeakMap();
/** Top-view polygons of a piece, lowest first, with their overall bounds. */
function planShapes(item) {
  const parts = itemParts(item);
  let out = planCache.get(parts);
  if (!out) {
    const shapes = parts.map(footprint).filter((f) => f.poly.length > 2).sort((a, b) => a.top - b.top);
    const xs = shapes.flatMap((f) => f.poly.map((q) => q[0]));
    const ys = shapes.flatMap((f) => f.poly.map((q) => q[1]));
    out = { shapes, box: { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } };
    planCache.set(parts, out);
  }
  return out;
}

export function projectPointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) {
    return { t: 0, x: x1, y: y1, dist: Math.hypot(px - x1, py - y1) };
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const x = x1 + t * dx;
  const y = y1 + t * dy;
  return { t, x, y, dist: Math.hypot(px - x, py - y) };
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
