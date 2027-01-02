import './style.css';
import { genId, store } from './state/store.js';
import { BlueprintEditor } from './editor/blueprintEditor.js';
import { Walkthrough3D, mountOf } from './scene/walkthrough3D.js';
import { loadPhotos } from './scene/photos.js';
import { exportBlenderPython, exportGLB, exportOBJ } from './export/exporters.js';
import { SAMPLE_PLANS } from './data/samplePlans.js';
import { isFlat, placeInRoom, snapItem } from './geometry/fit.js';
import { chosenRoom, detectRooms, knownOf, pointInPolygon, roomAt, roomNames, roomsOf } from './geometry/rooms.js';
import { defaultFactor, fmt, parseLength } from './utils/units.js';
import { $, h, isNarrow, loadImage, readFile, toast } from './ui/dom.js';
import { initLibrary } from './ui/library.js';
import { initInspector } from './ui/inspector.js';
import { initPlanPanel } from './ui/planPanel.js';
import { initRoomPhotos } from './ui/roomPhotos.js';
import { degrees, initTurnHandle, turnControls } from './ui/rotate.js';
import { initSheet } from './ui/sheet.js';
import { initDragIn } from './ui/dragIn.js';
import { initCustom } from './ui/custom.js';
import { initDoors, ownDoors } from './ui/doors.js';
import { family, hangDoor } from './geometry/doors.js';
import { wayOut } from './geometry/outer.js';
import { WHY, initHouse } from './ui/house.js';
import { matchRoom } from './ui/matchRooms.js';
import { cornerOf, photoButton, takePhotos } from './ui/builder.js';
import { addRoom, removeRoom } from './geometry/addRoom.js';
import { SLAB } from './furniture/stairs.js';
import { outerShell, placeStairs, stairsOf, takenBy } from './geometry/storeys.js';
import { initWalkControls } from './ui/walkControls.js';
import { loadAutosave, readPref, saveFile, writeAutosave, writePref } from './platform.js';
import { quality } from './utils/quality.js';
import { initPasteSizes } from './ui/pasteSizes.js';
import { initHouses } from './ui/houses.js';
import { during, track } from './ui/progress.js';
import { groundOf, hasOutside, isApartment } from './scene/outside.js';
import { keepView } from './ui/surroundings.js';

await loadPhotos();
// Best can be more than a small device holds. If the page went down soon after starting with it, start in Auto.
let fellBack = false;
quality.best = (await readPref('quality')) === 'best';
if (quality.best && await readPref('trying')) { quality.best = false; fellBack = true; writePref('quality', 'auto'); writePref('trying', false); }
let trying = 0;
const settle = () => { clearTimeout(trying); trying = 0; writePref('trying', false); };
const tryBest = () => { clearTimeout(trying); writePref('trying', true); trying = setTimeout(settle, 25000); };
if (quality.best) tryBest();
document.addEventListener('visibilitychange', () => { if (document.hidden && trying) settle(); });
const { state } = store;

// ------------------------------------------------------------------ views

const editor = new BlueprintEditor($('blueprint-canvas'), store, {
  onAnchor: (a) => placeSelBar(a),
  onStatusChange: (m) => { $('editor-hint').textContent = m; },
  onCalibrateComplete: async (measured) => {
    const v = await askLength('Set the scale', `That line is ${fmt(measured, state.settings.units)} now. How long is it really?`, measured);
    if (v) { state.blueprint.measured = true; store.rescaleAll(v / measured); editor.fitToContent(); toast(`Scale set. That line is ${fmt(v, state.settings.units)}.`); }
    setTool('select');
  },
});
let walk = null;
let loading = null;
const started = () => $('start')?.remove();
setTimeout(started, 90000);
const viewer = new Walkthrough3D($('viewport-3d'), store, {
  onPointerLockChange: () => walk?.update(),
  onDoorPrompt: (i) => walk?.door(i),
  onAnchor: (a) => placeSelBar(a),
  onRooms: () => renderRoomPicker(),
  onLoad: (words, share) => { if (words === null) { loading?.done(); loading = null; } else (loading ??= track(words)).set(share, words); },
  onFrame: started,
  onOutside: () => { renderFloors(); renderRoomPicker(); renderSelBar(); },
  onLevel: (step) => store.showLevel(state.level + step),
  onModelError: (item, e) => toast(`${item.name} could not be shown. ${e.message}`),
});
walk = initWalkControls(store, viewer);

/** Walls and finishes need a rebuild of the shell; furniture alone does not. */
let shell = '';
const shellKey = () => {
  const { units, evening, pixelsPerMeter, saved, ...s } = state.settings;
  const { thumbs, ...rp } = state.roomPhotos;
  const steps = (l) => stairsOf(l).map((f) => [f.x, f.y, f.width, f.depth, f.height, f.rotation, f.options, f.slots]);
  return JSON.stringify([state.level, steps(state.levels[state.level - 1]), state.levels[state.level + 1] ? steps(state) : 0, state.walls, state.doors, state.windows, state.roomMeta.map(({ name, light, guess, sized, photos, ...m }) => m), s, rp]);
};
function sync() {
  if (state.mode === '2d') { editor.render(); return; }
  const key = shellKey();
  if (key !== shell) { const first = !shell; shell = key; viewer.rebuildHouse({ preserveOrbit: !first }); } else viewer.syncFurniture();
}

const view = () => (state.mode === '2d' ? 'plan' : state.cameraMode3D === 'walk' ? 'walk' : 'room');
function setView(v) {
  const was = view();
  state.mode = v === 'plan' ? '2d' : '3d';
  if (v !== 'plan') state.cameraMode3D = v === 'walk' ? 'walk' : 'orbit';
  document.body.dataset.view = v;
  for (const b of document.querySelectorAll('[data-view]')) if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.dataset.view === v));
  if (v === 'plan') {
    viewer.stop();
    editor.resize();
    editor.fitToContent();
  } else {
    if (v === 'walk') { state.selected = null; openPanel(null); }
    viewer.start();
    const fresh = !shell;
    sync();
    if (!fresh && was !== v) viewer.applyCameraMode(state.cameraMode3D, false);
  }
  walk.reset();
  walk.update();
  refresh('selection');
}
for (const b of document.querySelectorAll('.views [data-view]')) b.addEventListener('click', () => setView(b.dataset.view));

// ------------------------------------------------------------------ actions shared by the panels

const NAMES = ['Ground floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor'];
const nameAbove = (name, n) => (/base|sous/i.test(name) ? 'Ground floor' : NAMES.includes(name) && NAMES[NAMES.indexOf(name) + 1]) || `Floor ${n + 1}`;

/** Puts stairs between the storey in view and its neighbours wherever both now have room for them. Returns which, in words. */
function joinStoreys() {
  const floors = store.floors();
  const said = [];
  for (const i of [state.level - 1, state.level]) {
    const [low, high] = [floors[i], floors[i + 1]];
    if (!low || !high || stairsOf(low).length || !low.walls.length || !high.walls.length) continue;
    const item = placeStairs(low, high, app.height() + SLAB, null, stairsOf(floors[i - 1]).flatMap((f) => takenBy(f, 'top')));
    if (!item) continue;
    item.id = genId('furn');
    if (i === state.level) state.furniture = [...state.furniture, item]; else state.levels[i].furniture = [...state.levels[i].furniture, item];
    said.push(`${low.name.toLowerCase()} and the ${high.name.toLowerCase()}`);
  }
  return said.join(', and the ');
}

const app = {
  sync,
  setMode: (m) => { if ((m === '2d') !== (view() === 'plan')) setView(m === '2d' ? 'plan' : 'room'); },
  setTool,
  fitPlan: () => editor.fitToContent(),
  drawPlan: () => editor.render(),
  focusRoom(id) {
    if (state.mode === '3d') {
      if (state.selected?.type === 'floor') state.selected = null;
      viewer.setFocusRoom(id);
      if (id && view() === 'walk') { viewer.applyCameraMode('walk', true); toast(roomNames(roomsOf(state), state).get(id)); }
    } else {
      state.focusRoom = id; state.selected = null;
      const room = roomsOf(state).find((r) => r.id === id);
      if (room) editor.goTo(room); else editor.fitToContent();
      store.emit('selection');
    }
  },
  remove() { if (store.deleteSelected()) toast('Removed. Undo brings it back.'); },
  duplicate() { store.duplicateSelected(); },
  /** Used by every rotation control: one undo step, live while turning, settled at the end. */
  turning: {
    begin: () => store.pushHistory(),
    turn(item, deg) {
      item.rotation = ((((deg % 360) + 360) % 360) * Math.PI) / 180;
      if (state.mode === '3d') viewer.showItem(item); else editor.render();
      for (const el of document.querySelectorAll('.angle')) el.textContent = `${degrees(item)}°`;
      for (const el of document.querySelectorAll('.turn-range')) el.value = degrees(item);
      for (const el of document.querySelectorAll('.turn-exact')) el.value = `${degrees(item)}°`;
      store.emit('move');
    },
    done: () => store.emit('geometry'),
  },
  rotate(deg = 90) {
    const f = state.selected?.type === 'furniture' && store.getFurniture(state.selected.id);
    if (!f) return;
    store.pushHistory();
    f.rotation = ((f.rotation || 0) + (deg * Math.PI) / 180) % (Math.PI * 2);
    store.emit('geometry');
  },
  loadPlan(data) {
    shell = '';
    store.loadPlanData(data, {});
    const at = data.focusAt && roomAt(roomsOf(state), ...data.focusAt);
    if (at) state.focusRoom = at.id;
    if (state.mode === '3d') sync(); else editor.fitToContent();
    refresh('planLoaded');
  },
  openTab: (t) => openPanel(t),
  /** The leaf of a door in the 3D view. */
  leadsOut: (id) => (state.mode === '3d' ? viewer.leadsOut(id) : null),
  canSwing: (id) => state.mode === '3d' && viewer.canSwing(id),
  isDoorOpen: (id) => viewer.isDoorOpen(id),
  swingDoor: (id) => viewer.swingDoor(id),
  chooseDoor: (d) => doors.open(d, Boolean(d && wayOut(d, state.walls, roomsOf(state)))),
  /** Hangs a real door in the opening that is selected, else in the next one picked or made. */
  useDoor(design) {
    const d = state.selected?.type === 'door' && state.doors.find((q) => q.id === state.selected.id);
    if (!d) {
      store.nextDoor = { design, at: Date.now() };
      if (view() === 'walk') setView('room');
      if (isNarrow()) openPanel(null);
      toast(state.mode === '2d' ? `Tap the door to change, or use the Door tool on a wall, for ${design.name}.` : `Now tap the door that becomes ${design.name}.`, 5000);
      return;
    }
    store.pushHistory();
    hangDoor(state, d, design);
    store.emit('geometry');
    toast(`${design.name} is in place.`);
  },
  /** The same door in every opening it suits, on every storey, outer doors left as they are. */
  useDoorEverywhere(d) {
    store.pushHistory();
    let n = 0;
    for (const l of store.floors()) {
      const rooms = detectRooms(l.walls);
      for (const o of l.doors) {
        if (o === d || family(o.style) !== family(d.style) || o.design?.id === d.design.id || wayOut(o, l.walls, rooms)) continue;
        hangDoor(l, o, d.design);
        n++;
      }
    }
    store.emit('geometry');
    return n;
  },
  myHouses: () => houses.open(),
  countRooms: (l) => detectRooms(l.walls).length,
  /** A small picture of the view, for the list of saved houses. */
  async thumb() {
    try {
      if (state.mode === '2d') editor.render();
      const img = await createImageBitmap(state.mode === '2d' ? $('blueprint-canvas') : await viewer.snapshot());
      const c = h('canvas', { width: 192, height: 128 });
      const k = Math.max(192 / img.width, 128 / img.height);
      c.getContext('2d').drawImage(img, (192 - img.width * k) / 2, (128 - img.height * k) / 2, img.width * k, img.height * k);
      return c.toDataURL('image/jpeg', 0.72);
    } catch { return null; }
  },
  async setQuality(best) {
    if (quality.best === best) return;
    const wasFine = quality.fine;
    quality.best = best;
    writePref('quality', best ? 'best' : 'auto');
    if (best) tryBest(); else settle();
    plan.render();
    viewer.requality(wasFine);
    toast(best ? 'Best quality is on. The light in Walk gets finer over the next minute or so.' : 'Quality now follows what this device can do.', 4500);
  },
  setUnits(u) { state.settings.units = u; library.render(); plan.render(); store.emit('settings'); },
  startSwap() {
    const f = state.selected?.type === 'furniture' && store.getFurniture(state.selected.id);
    if (!f) return;
    swapId = f.id;
    openPanel('library');
    $('swap-note').hidden = false;
    $('swap-note').replaceChildren(`Choose what replaces ${f.name}. `, h('button', { type: 'button', class: 'btn small', onclick: endSwap }, 'Cancel'));
  },
  /** Ceiling height of the storey in view. */
  height: () => Math.max(0, ...state.walls.map((w) => w.height || 0)) || state.settings.wallHeight,
  house: () => house.open(),
  tracePlain: (image, url) => plan.tracePlain(image, url),
  /** A sample is open: nothing of anyone's work is in it yet. */
  settled: () => houses.settle(false),
  /** The pictures last given for a home, to choose its cover from. */
  givenPictures: () => house.pictures(),
  /** One storey of a new home in place of a storey of this one, which the person picks by name. */
  async asStorey(level, name) {
    const floors = store.floors();
    const k = await choose('Replace which storey?', `Everything on the storey you pick is replaced by ${name}. Undo brings it back.`, [...floors.map((l, i) => [String(i), `Replace ${l.name}`, 'danger']).reverse(), ['', 'Cancel']], true);
    if (k === '') return false;
    store.replaceLevel(+k, level);
    if (state.mode === '3d') sync(); else editor.fitToContent();
    toast(`${floors[+k].name} is replaced.`, 5000);
    return true;
  },
  addFloor(where) {
    const floors = store.floors();
    const here = floors[state.level];
    if (!here.walls.length) { toast('Draw the walls of this storey first.'); return; }
    const walls = outerShell(here, genId);
    const name = where === 'below' ? 'Basement' : nameAbove(here.name, floors.length);
    const fresh = { name, walls, doors: [], windows: [], furniture: [], roomMeta: [], spawn: { ...here.spawn } };
    const [low, high] = where === 'above' ? [here, fresh] : [fresh, here];
    const below = where === 'above' && floors[state.level - 1];
    const rise = app.height() + SLAB;
    const old = where === 'above' && stairsOf(here)[0]; // stairs already waiting for a storey to lead to
    const item = old ? null : placeStairs(low, high, rise, null, below ? stairsOf(below).flatMap((f) => takenBy(f, 'top')) : []);
    const was = here.name;
    store.addLevel(where, item && low === fresh ? { ...fresh, furniture: [item] } : fresh);
    if (item && low === here) { state.levels[state.level - 1].furniture = [...state.levels[state.level - 1].furniture, item]; store.emit('geometry'); }
    if (old) old.height = rise;
    toast(item || old ? `${name} added, with stairs ${where === 'above' ? 'up from' : 'up to'} the ${was.toLowerCase()}. Draw its rooms in the Floor plan view.` : `${name} added. No free place for stairs was found: move furniture aside and add a Staircase from Furniture.`, 7000);
  },
  /** Asks what becomes of unsaved work before another home takes its place. False: stay. */
  leave: () => houses.leave(),
  async newProject() {
    const how = await choose('New project', 'How do you want to start? The home you have open stays until the new one is ready.', [
      ['plans', 'From a link, floor plans and photos', 'primary'], ['rooms', 'Room by room'], ['empty', 'One empty room'], ['', 'Cancel']], true);
    if (how === 'plans') house.open();
    else if (how === 'rooms') app.buildUp();
    else if (how === 'empty') app.newRoom();
  },
  /** An empty home, to be built up from its first room. */
  async buildUp() {
    if (!(await app.leave())) return;
    if (view() !== 'plan') setView('plan');
    app.loadPlan({ walls: [], doors: [], windows: [], furniture: [], roomMeta: [], settings: { attic: null, saved: null } });
    houses.fresh('');
    openPanel('room');
    toast('Add the first room with its size. Every next one joins a room that is there. Undo brings back what you had.', 6000);
  },
  /** Adds a room to this storey or a new one. Returns a point in it, or null. */
  addRoom({ storey, over, ...room }) {
    const height = app.height();
    const floors = store.floors();
    const here = floors[state.level];
    const fail = (r) => { if (r.error) toast(r.error, 5000); return Boolean(r.error); };
    let made;
    if (storey === 'above' || storey === 'below') {
      const name = storey === 'below' ? 'Basement' : nameAbove(here.name, floors.length);
      const fresh = { name, walls: [], doors: [], windows: [], furniture: [], roomMeta: [] };
      made = addRoom(fresh, { ...room, next: null, at: cornerOf(here, over), height, newId: genId });
      if (fail(made)) return null;
      fresh.doors = []; // stairs lead there
      store.addLevel(storey, fresh);
    } else {
      store.pushHistory();
      made = addRoom(state, { ...room, height, newId: genId });
      if (fail(made)) { store.history.pop(); return null; }
    }
    const stairs = joinStoreys();
    const now = roomAt(roomsOf(state), made.x, made.y);
    const known = now && state.roomMeta.find((m) => pointInPolygon(m.x, m.y, now.poly));
    if (known) Object.assign(known, { sized: true, guess: true }); // the size is yours; what stands in it is not known yet
    state.selected = null;
    state.focusRoom = null;
    store.emit('geometry');
    if (now) { state.selected = { type: 'floor', id: now.id }; if (state.mode === '2d') editor.fitToContent(); }
    store.emit('selection');
    toast(`${room.name} added.${stairs ? ` Stairs now join the ${stairs}.` : ''}`);
    return made;
  },
  removeRoom(id) {
    store.pushHistory();
    const level = { walls: state.walls, doors: state.doors, windows: state.windows, furniture: state.furniture, roomMeta: state.roomMeta };
    if (!removeRoom(level, id, genId)) { store.history.pop(); return; }
    Object.assign(state, level, { selected: null, focusRoom: null });
    store.emit('geometry');
    toast('Room removed. Undo brings it back.');
  },
  matchRoom: (place, photos) => matchRoom(store, place, photos, { track, toast, why: WHY }),
  removeFloor() { const n = state.levels[state.level]?.name; store.removeLevel(); toast(`${n} removed. Undo brings it back.`); },
  roomPhotos: () => roomPhotos.open(),
  pasteSizes: () => sizes.open(),
  openRooms(data, name) {
    app.loadPlan(data);
    houses.fresh(name);
    plan.render();
    if (view() !== 'room') setView('room');
    if (hasOutside(state) && !data.inside && !isApartment(state)) viewer.setOutside(true); // a house is first seen from the street
  },
  async newRoom() {
    const u = state.settings.units;
    const r = await ask('Empty room', [['Width', fmt(4.2, u)], ['Depth', fmt(3.6, u)]], 'Create room', 'Measure from wall face to wall face.');
    if (!r) return;
    const [w, d] = r.map((v) => parseLength(v, defaultFactor(u)));
    if (!(w > 0.8 && w < 40 && d > 0.8 && d < 40)) { toast('Those sizes could not be used. Try ' + `${fmt(4.2, u)} and ${fmt(3.6, u)}.`); return; }
    if (!(await app.leave())) return;
    const t = 0.15;
    const [x, y] = [(w + t) / 2, (d + t) / 2];
    const H = state.settings.wallHeight;
    const wall = (id, x1, y1, x2, y2) => ({ id, x1, y1, x2, y2, thickness: t, height: H });
    app.loadPlan({
      walls: [wall('n', -x, -y, x, -y), wall('e', x, -y, x, y), wall('s', x, y, -x, y), wall('w', -x, y, -x, -y)],
      doors: [{ wallId: 's', t: 0.22, width: Math.min(0.9, w / 3) }], windows: [{ wallId: 'n', t: 0.5, width: Math.min(1.6, w / 2) }], focusAt: [0, 0],
    });
    if (state.mode === '2d') setView('room');
  },
};

let swapId = null;
const endSwap = () => { swapId = null; $('swap-note').hidden = true; };

/** Puts a new piece where it belongs in the room in view. */
function add(item, how = 'wall') {
  const old = swapId && store.getFurniture(swapId);
  endSwap();
  if (old) {
    // Same back edge, same direction
    const shift = (item.depth - old.depth) / 2;
    store.pushHistory();
    state.furniture = state.furniture.filter((f) => f.id !== old.id);
    store.addFurniture({ ...item, x: old.x - Math.sin(old.rotation || 0) * shift, y: old.y + Math.cos(old.rotation || 0) * shift, rotation: old.rotation });
    openPanel(isNarrow() ? null : 'objects');
    toast(`Swapped ${old.name} for ${item.name}`);
    return;
  }
  const rooms = roomsOf(state);
  const sel = state.selected?.type === 'furniture' && store.getFurniture(state.selected.id);
  const room = chosenRoom(rooms, state) || (sel && roomAt(rooms, sel.x, sel.y)) || [...rooms].sort((a, b) => b.area - a.area)[0];
  let at = { x: 0, y: 0, rotation: 0, fits: true };
  const mount = mountOf(item);
  if (room) {
    // Lights hang and rugs lie anywhere; small things go on the selected piece or on a surface
    if (item.category === 'rug' || mount === 'ceiling') at = { ...room.center, rotation: item.category === 'rug' && (room.width < room.depth) !== (item.width < item.depth) ? Math.PI / 2 : 0, fits: true };
    else if (mount === 'small') {
      const tops = state.furniture.filter((f) => mountOf(f) === 'floor' && f.height > 0.3 && f.height < 1.2 && (f.surface || ['nightstand', 'side-table', 'sideboard', 'console', 'dresser', 'desk', 'tv-stand', 'dining-table', 'coffee-table', 'round-table'].includes(f.model)) && roomAt(rooms, f.x, f.y)?.id === room.id);
      const on = (sel && tops.includes(sel) && sel) || tops[0];
      if (on) { at = { x: on.x, y: on.y, rotation: on.rotation, fits: true }; item.elevation = on.height; } else { at = placeInRoom({ ...item, elevation: 0 }, room, state, how); item.elevation = 0; }
    } else at = placeInRoom(item, room, state, how);
  }
  if (mount === 'ceiling') item.elevation = Math.max(0, app.height() - item.height);
  if (item.model === 'stairs') item.height = app.height() + SLAB;
  store.addFurniture({ ...item, x: at.x, y: at.y, rotation: at.rotation });
  openPanel(isNarrow() ? null : 'objects');
  toast(at.fits ? isNarrow() ? 'Added. Drag it into place.' : `${item.name} added. Drag it into place.` : `${item.name} does not fit in the free space here. Move or remove something first.`);
}

/** Dragging out of the library: the piece joins the room as soon as it is over the view. */
let stepped = false;
const draggable = initDragIn({
  started() { if (isNarrow()) $('panel').classList.add('aside'); },
  enter(item, place) {
    endSwap();
    if (mountOf(item) === 'ceiling') item.elevation = Math.max(0, app.height() - item.height);
    if (item.model === 'stairs') item.height = app.height() + SLAB;
    if (mountOf(item) === 'small') item.elevation = 0;
    const at = (chosenRoom(roomsOf(state), state) || roomsOf(state)[0])?.center || { x: 0, y: 0 };
    const before = store.history.length;
    const placed = store.addFurniture({ ...item, x: at.x, y: at.y });
    stepped = store.history.length > before;
    if (state.mode === '3d') viewer.dragIn(placed, place);
    return placed;
  },
  move(item, e) {
    if (state.mode === '3d') { viewer.dragTo(e); return; }
    const r = $('stage').getBoundingClientRect();
    const p = editor.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    Object.assign(item, isFlat(item) || e.altKey ? p : snapItem({ ...item, ...p }, state));
    editor.render();
    store.emit('move');
  },
  leave(item) {
    viewer.drag = null;
    state.furniture = state.furniture.filter((f) => f.id !== item.id);
    if (state.selected?.id === item.id) state.selected = null;
    if (stepped) store.history.pop();
    $('panel').classList.remove('aside');
    store.emit('geometry');
  },
  drop(item) {
    $('panel').classList.remove('aside');
    if (state.mode === '3d') viewer.endDragIn(); else store.emit('geometry');
    openPanel(isNarrow() ? null : 'objects');
    toast(`${item.name} added.`);
  },
});

const library = initLibrary(store, { add, draggable, openCustom: (q) => { custom.open(q); }, addDoor: () => custom.open('', true), useDoor: (d) => app.useDoor(d) });
const custom = initCustom(store, { add, keepDoor: ({ photo, ...design }) => {
  state.settings.ownDoors = [{ ...design, photo }, ...ownDoors(state).filter((q) => q.id !== design.id)].slice(0, 40);
  store.emit('settings');
  library.render();
}, useDoor: (d) => app.useDoor(d) });
const doors = initDoors(store, { useDoor: (d) => app.useDoor(d), addOwn: () => custom.open('', true) });
const inspector = initInspector(store, app);
const plan = initPlanPanel(store, app);
const roomPhotos = initRoomPhotos(store, app);
const sizes = initPasteSizes(store);
const house = initHouse(store, app);
const houses = initHouses(store, app);

// ------------------------------------------------------------------ dialogs

/** A question with a button for each answer: [value, label, class]. Resolves to the value, '' when dismissed. */
function choose(title, note, answers, stacked = false) {
  const dlg = $('ask-dialog');
  return new Promise((res) => {
    $('ask-form').replaceChildren(h('h2', { id: 'ask-title' }, title), note ? h('p', { class: 'note' }, note) : '',
      h('div', { class: `actions ${stacked ? 'stacked' : 'end'}` }, answers.map(([v, label, cls = '']) => h('button', { type: 'button', class: `btn ${cls}`, onclick: () => dlg.close(v) }, label))));
    dlg.returnValue = '';
    dlg.addEventListener('close', () => res(dlg.returnValue || ''), { once: true });
    dlg.showModal();
  });
}
app.choose = choose;
app.ask = ask;
/** Small in-page form; resolves to the typed strings, or null when dismissed. */
function ask(title, fields, action, note) {
  const dlg = $('ask-dialog');
  return new Promise((res) => {
    const inputs = fields.map(([label, value]) => h('label', { class: 'field' }, h('span', {}, label), h('input', { type: 'text', value, onfocus: (e) => e.target.select() })));
    $('ask-form').replaceChildren(h('h2', { id: 'ask-title' }, title), note ? h('p', { class: 'note' }, note) : '', ...inputs,
      h('div', { class: 'actions end' }, h('button', { type: 'button', class: 'btn', onclick: () => dlg.close('') }, 'Cancel'), h('button', { class: 'btn primary', value: 'ok' }, action)));
    dlg.returnValue = '';
    dlg.addEventListener('close', () => res(dlg.returnValue === 'ok' ? inputs.map((i) => i.querySelector('input').value) : null), { once: true });
    dlg.showModal();
  });
}
async function askLength(title, note, value) {
  const u = state.settings.units;
  const r = await ask(title, [['Real length', fmt(value, u)]], 'Set', `${note} Write it like 460 cm, 4.6 m or 15' 1".`);
  if (!r) return null;
  const v = parseLength(r[0], defaultFactor(u));
  if (v > 0.05 && v < 200) return v;
  toast(`"${r[0]}" is not a length.`);
  return null;
}

// ------------------------------------------------------------------ plan tools

const HINTS = {
  select: 'Drag furniture, doors and wall ends. Drag empty space to pan, scroll to zoom.',
  wall: 'Click to place wall corners. Shift locks to 45°. Esc or right-click stops.',
  door: 'Click a wall or a dashed opening to add a door.', window: 'Click a wall or a dashed opening to add a window.',
  calibrate: 'Click the two ends of a length you know.', spawn: 'Click where the walk starts and drag to look that way.',
};
function setTool(t) {
  state.tool = t;
  editor.drawStart = null;
  editor.calibrateStart = null;
  editor.hoverOpening = null;
  editor.updateCursor();
  for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === t));
  $('door-style').hidden = t !== 'door';
  $('editor-hint').textContent = HINTS[t] || '';
  editor.render();
}
for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
const setDoor = (v) => { state.doorStyle = v; for (const b of document.querySelectorAll('[data-door]')) b.setAttribute('aria-pressed', String(b.dataset.door === v)); };
for (const b of document.querySelectorAll('[data-door]')) b.addEventListener('click', () => setDoor(b.dataset.door));
$('btn-fit').addEventListener('click', () => (state.mode === '2d' ? editor.fitToContent() : viewer.frame('corner')));

let drags = 0;
const drop = $('drop-overlay');
$('stage').addEventListener('dragenter', (e) => { e.preventDefault(); drags++; drop.hidden = false; });
$('stage').addEventListener('dragover', (e) => e.preventDefault());
$('stage').addEventListener('dragleave', () => { if (--drags <= 0) { drags = 0; drop.hidden = true; } });
$('stage').addEventListener('drop', (e) => { e.preventDefault(); drags = 0; drop.hidden = true; const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')); if (files.length) house.open(files, true); });

// ------------------------------------------------------------------ room view controls

/** The whole house from the street, or in Walk the garden in front of the door. */
function goOutside() {
  if (state.mode === '2d') setView('room');
  if (view() === 'walk') {
    const g = groundOf(state);
    if (g !== state.level && state.levels.length) { store.showLevel(g); sync(); }
    if (isApartment(state)) { toast('An apartment is walked from inside. Step onto the balcony, or look at the building in the 3D view.', 5000); return; }
    if (!viewer.yard) { toast('There is no front door yet. Add a door to an outer wall in the Floor plan view.', 5000); return; }
  }
  viewer.setOutside(true);
}
// On a phone the tools and the storeys fold away behind two small buttons
for (const side of ['tools', 'floors']) {
  const b = $(`fold-${side}`);
  const set = (off) => { $('workspace').classList.toggle(`no-${side}`, off); b.setAttribute('aria-expanded', String(!off)); };
  set(Boolean(await readPref(`hide-${side}`)));
  b.addEventListener('click', () => { const off = !$('workspace').classList.contains(`no-${side}`); set(off); writePref(`hide-${side}`, off); });
}
function renderFloors() {
  const { levels, level } = state;
  const garden = hasOutside(state);
  const out = garden && state.mode === '3d' && viewer.showOutside;
  $('floors').hidden = $('fold-floors').hidden = levels.length < 2 && !garden;
  if ($('floors').hidden) return;
  const inside = levels.length ? levels : [{ name: 'Inside' }];
  $('floors').replaceChildren(...[garden && h('button', { type: 'button', 'aria-pressed': String(out), onclick: goOutside }, 'Outside'),
    ...inside.map((l, i) => h('button', { type: 'button', 'aria-pressed': String(!out && i === level), title: l.name, onclick: () => { if (viewer.showOutside) viewer.setOutside(false); if (i !== state.level) store.showLevel(i); } }, l.name)).reverse()].filter(Boolean));
}
function renderRoomPicker() {
  const rooms = roomsOf(state);
  const names = roomNames(rooms, state);
  const now = chosenRoom(rooms, state)?.id;
  $('sel-room').replaceChildren(h('option', { value: '', selected: !now }, 'Whole home'), ...rooms.map((r) => h('option', { value: r.id, selected: r.id === now }, names.get(r.id))));
}
$('sel-room').addEventListener('change', (e) => {
  app.focusRoom(e.target.value || null);
});
$('btn-corner').addEventListener('click', () => viewer.frame('corner'));
$('btn-top').addEventListener('click', () => viewer.frame('top'));
const WALLS = { auto: 'Auto walls', low: 'Low walls', full: 'Full walls' };
$('btn-walls').addEventListener('click', () => {
  const k = Object.keys(WALLS);
  viewer.wallMode = k[(k.indexOf(viewer.wallMode) + 1) % 3];
  $('btn-walls').querySelector('span').textContent = WALLS[viewer.wallMode];
  viewer.invalidate();
});
$('btn-dims').addEventListener('click', (e) => { viewer.showDims = !viewer.showDims; e.currentTarget.setAttribute('aria-pressed', String(viewer.showDims)); viewer.refreshOverlay(); });
$('btn-evening').addEventListener('click', () => { state.settings.evening = !state.settings.evening; viewer.applyDaylight(); store.emit('settings'); });
$('btn-undo').addEventListener('click', () => store.undo());
$('btn-redo').addEventListener('click', () => store.redo());

// ------------------------------------------------------------------ panels

let tab = 'library';
function setTab(t) {
  tab = t;
  if (t !== 'library') endSwap();
  for (const b of document.querySelectorAll('[data-tab]')) { b.setAttribute('aria-selected', String(b.dataset.tab === t)); $(`tab-${b.dataset.tab}`).hidden = b.dataset.tab !== t; }
  if (t === 'plan') plan.render();
}
/** Shows a tab; on phones the panel is a bottom sheet that null folds away. */
const sheet = initSheet({ close: () => openPanel(null) });
function openPanel(t) {
  $('panel').classList.toggle('open', Boolean(t));
  if (!t) sheet.size(false);
  if (t) setTab(t);
}
for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => openPanel(b.dataset.tab === tab && isNarrow() && $('panel').classList.contains('open') ? null : b.dataset.tab));
document.querySelector('[data-close]').addEventListener('click', () => openPanel(null));
$('btn-add').addEventListener('click', () => { openPanel('library'); if (!isNarrow()) $('lib-search').focus(); });
$('btn-out').addEventListener('click', () => (state.mode === '2d' ? editor : viewer).zoomBy(1 / 1.2));
$('btn-in').addEventListener('click', () => (state.mode === '2d' ? editor : viewer).zoomBy(1.2));

let fine = false; // whether the bar shows the rotation slider
function renderSelBar() {
  const bar = $('sel-bar');
  const f = state.selected?.type === 'furniture' && store.getFurniture(state.selected.id);
  const room = !f && state.selected?.type === 'floor' && view() !== 'walk' && roomsOf(state).find((r) => r.id === state.selected.id);
  if (room) {
    // A room you tap: its photos are one tap away
    const { guess, photos } = knownOf(room, state);
    bar.hidden = false;
    $('turn-handle').hidden = true;
    bar.style.left = bar.style.top = '';
    bar.classList.add('for-room');
    bar.replaceChildren(h('p', { class: 'room-known' }, h('strong', {}, roomNames(roomsOf(state), state).get(room.id)), h('span', {}, guess ? 'No photo of this room yet, so it is a guess' : photos ? `Matched to ${photos} ${photos === 1 ? 'photo' : 'photos'}` : '')),
      h('div', { class: 'sel-row' }, photoButton(guess ? 'Add photos to match it' : 'Add photos', async (files) => { const p = await takePhotos(files); if (p.length) app.matchRoom(room.center, p); }, 'primary'),
        h('button', { type: 'button', class: 'btn', onclick: () => openPanel('room') }, 'Edit room'),
        h('button', { type: 'button', class: 'btn quiet', 'aria-label': 'Deselect', onclick: () => { state.selected = null; store.emit('selection'); } }, 'Close')));
    return;
  }
  bar.classList.remove('for-room');
  bar.hidden = !f || view() === 'walk';
  if (bar.hidden) { $('turn-handle').hidden = true; return; }
  const icon = (d) => { const t = document.createElement('template'); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; return t.content; };
  const b = (t, d, fn, cls = '') => h('button', { type: 'button', class: `tool ${cls}`, title: t, 'aria-label': t, onclick: fn }, icon(d));
  const row = h('div', { class: 'sel-row' },
    b('Turn left 90° (Shift+R)', '<path d="M4 10a8 8 0 1 1 1 6M4 4v6h6"/>', () => app.rotate(-90)),
    h('button', { type: 'button', class: 'angle', 'aria-expanded': String(fine), title: 'Turn by the degree', onclick: () => { fine = !fine; renderSelBar(); viewer.refreshOverlay(); if (state.mode === '2d') editor.render(); } }, `${degrees(f)}°`),
    b('Turn right 90° (R)', '<path d="M20 10a8 8 0 1 0-1 6M20 4v6h-6"/>', () => app.rotate(90)),
    b('Duplicate', '<path d="M9 9h11v11H9zM5 15H4V4h11v1"/>', () => app.duplicate()),
    b('Edit', '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>', () => openPanel('objects'), 'only-narrow'),
    b('Remove', '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>', () => app.remove()),
    b('Deselect', '<path d="M6 6l12 12M18 6L6 18"/>', () => { state.selected = null; store.emit('selection'); }));
  bar.replaceChildren(row, fine ? turnControls(f, app.turning) : '');
}
/** Floats the turn bar just above the selected piece. */
function placeSelBar({ x, y, turn, centre }) {
  const bar = $('sel-bar');
  if (bar.classList.contains('for-room') && !bar.hidden) return; // stays at the foot of the view
  const handle = $('turn-handle');
  handle.hidden = bar.hidden || !turn;
  if (turn && !bar.hidden) {
    // Clear of the piece and its size labels, and always inside the view
    const W = $('stage').clientWidth;
    const H = $('stage').clientHeight;
    const [cx, cy, reach] = centre;
    const d = Math.hypot(turn[0] - cx, turn[1] - cy) || 1;
    const k = Math.max(1, (reach + (isNarrow() ? 46 : 34)) / d);
    turn = [Math.max(24, Math.min(W - 24, cx + (turn[0] - cx) * k)), Math.max(24, Math.min(H - 24, cy + (turn[1] - cy) * k))];
  }
  if (turn) { handle.style.left = `${turn[0]}px`; handle.style.top = `${turn[1]}px`; }
  if (bar.hidden) return;
  if (isNarrow()) { bar.style.left = bar.style.top = ''; return; }
  const W = $('stage').clientWidth;
  const half = bar.offsetWidth / 2;
  bar.style.left = `${Math.max(half + 8, Math.min(W - half - 8, x))}px`;
  bar.style.top = `${Math.max(66, y - bar.offsetHeight - 16)}px`;
}

initTurnHandle({
  selected: () => (state.selected?.type === 'furniture' ? store.getFurniture(state.selected.id) : null),
  angleAt(e, item) {
    if (state.mode === '3d') return viewer.angleAt(e, item);
    const r = $('stage').getBoundingClientRect();
    const p = editor.screenToWorld(e.clientX - r.left, e.clientY - r.top);
    return (Math.atan2(-(p.x - item.x), p.y - item.y) * 180) / Math.PI;
  },
  ...app.turning,
});

function refresh(reason) {
  inspector.render(reason);
  if (reason === 'move') return;
  renderSelBar();
  renderFloors();
  if (state.mode === '2d' || reason === 'selection') renderRoomPicker();
  $('btn-undo').disabled = !store.history.length;
  $('btn-redo').disabled = !store.future.length;
  $('btn-evening').setAttribute('aria-pressed', String(Boolean(state.settings.evening)));
  if (tab === 'plan' && !$('tab-plan').contains(document.activeElement)) plan.render();
}

let queued = false;
store.subscribe((_, reason) => {
  if (reason === 'selection' && state.selected?.type === 'door' && store.nextDoor) { const next = store.takeDoor(); if (next) { app.useDoor(next); setTab('objects'); return; } }
  if (reason === 'selection' && state.selected) setTab(state.selected.type === 'floor' ? 'room' : 'objects');
  if (reason === 'level' && view() === 'walk') { sync(); renderFloors(); return; } // you took the stairs: nothing changed but where you are
  if (reason !== 'move') autosave();
  if (reason === 'move') { refresh('move'); return; }
  if (reason === 'selection') { if (state.mode === '2d') editor.render(); else viewer.refreshOverlay(); refresh(reason); return; }
  // Several edits in one frame need one rebuild
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    sync();
    if (state.mode === '3d') { viewer.applyDaylight(); renderRoomPicker(); }
    refresh(reason);
  });
});

// ------------------------------------------------------------------ keyboard

window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (k === 'z') { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); }
    if (k === 'y') { e.preventDefault(); store.redo(); }
    if (k === 'd' && state.selected?.type === 'furniture') { e.preventDefault(); app.duplicate(); }
    return;
  }
  if (view() === 'walk') return;
  const f = state.selected?.type === 'furniture' && store.getFurniture(state.selected.id);
  if (k === 'delete' || k === 'backspace') { app.remove(); return; }
  if (k === 'escape') { if (state.mode === '2d' && state.tool !== 'select') setTool('select'); else if (state.selected) { state.selected = null; store.emit('selection'); } return; }
  if (k === 'r' && f) { app.rotate(e.shiftKey ? -90 : 90); return; }
  if ((k === '[' || k === ']') && f) { app.rotate(k === '[' ? -1 : 1); return; }
  if (f && k.startsWith('arrow')) {
    e.preventDefault();
    const step = e.shiftKey ? 0.1 : 0.01;
    store.pushHistory();
    if (k === 'arrowleft') f.x -= step; if (k === 'arrowright') f.x += step; if (k === 'arrowup') f.y -= step; if (k === 'arrowdown') f.y += step;
    store.emit('geometry');
    return;
  }
  if (state.mode === '2d') { const t = { v: 'select', w: 'wall', d: 'door', n: 'window', c: 'calibrate', s: 'spawn' }[k]; if (t) setTool(t); }
});

// ------------------------------------------------------------------ save, open, export

const menu = $('menu-list');
const toggleMenu = (on) => { menu.hidden = !on; $('btn-menu').setAttribute('aria-expanded', String(on)); };
$('btn-save').addEventListener('click', () => houses.saveNow());
$('btn-menu').addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(menu.hidden); });
window.addEventListener('click', () => toggleMenu(false));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleMenu(false); });
const ACTS = {
  save: () => saveFile(new Blob([store.exportProjectJSON()], { type: 'application/json' }), 'planwalk-project.json'),
  png: async () => { if (state.mode === '2d') { editor.render(); return saveFile(await new Promise((r) => $('blueprint-canvas').toBlob(r)), 'planwalk-plan.png'); } return saveFile(await viewer.snapshot(), 'planwalk-room.png'); },
  glb: () => during('Building the 3D file', async () => saveFile(await exportGLB(state), 'planwalk-home.glb')),
  obj: () => during('Building the 3D file', async () => saveFile(await exportOBJ(state), 'planwalk-home.obj')),
  py: () => saveFile(new Blob([exportBlenderPython(state)]), 'build_house_in_blender.py'),
};
menu.addEventListener('click', async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'open') { $('input-project').click(); return; }
  if (act === 'new') { app.newProject(); return; }
  if (act === 'houses') { houses.open(); return; }
  try { toast(`Saved ${await ACTS[act]()}`); } catch (err) { console.error(err); toast(`That could not be saved. ${err.message || ''}`); }
});
$('input-project').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await readFile(f, 'Text'));
    if (!Array.isArray(data.walls)) throw new Error('no walls');
    if (!(await app.leave())) return;
    app.loadPlan(data);
    houses.fresh(f.name.replace(/\.json$/i, ''));
    toast(`Opened ${f.name}`);
  } catch { toast(`${f.name} is not a PlanWalk project.`); }
});

let saveTimer = 0;
let booted = false;
function autosave() {
  if (!booted) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { image, ...bp } = state.blueprint;
    writeAutosave({ project: store.exportProjectJSON(), changed: houses.changed(), roomPhotos: state.roomPhotos, blueprint: image ? bp : null });
  }, 700);
}

async function boot() {
  const saved = await loadAutosave();
  try {
    if (!saved) throw null;
    store.loadPlanData(JSON.parse(saved.project), {});
    Object.assign(state.roomPhotos, saved.roomPhotos || {});
    // The one picture of the view that was kept apart from the home before
    const old = state.roomPhotos.exteriorViewUrl;
    if (old) { if (!state.settings.views?.length) state.settings.views = [keepView({ url: old })]; state.roomPhotos.exteriorViewUrl = null; }
    if (saved.blueprint?.url) state.blueprint = { ...saved.blueprint, image: await loadImage(saved.blueprint.url) };
  } catch {
    // The first visit opens the home that comes with the page, if there is one
    try {
      if (saved || !(await houses.first((d) => store.loadPlanData(d, {})))) throw null;
    } catch {
      const first = SAMPLE_PLANS.apartment;
      store.loadPlanData(first, {});
      state.focusRoom = roomAt(roomsOf(state), ...first.focusAt)?.id || null;
    }
  }
  store.history = [];
  houses.settle(saved ? saved.changed !== false : false);
  setTool('select');
  setDoor('single');
  setTab('library');
  setView('room');
  library.render();
  booted = true;
  if (fellBack) toast('The page stopped early last time, so quality is back on Auto. Best is in the Home tab.', 7000);
}
boot();

// ------------------------------------------------------------------ host page or installed web app

if (import.meta.env.MODE !== 'artifact') {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    const updating = Boolean(navigator.serviceWorker.controller); // not on the very first visit
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch((e) => console.warn('Offline use is off:', e.message));
    // A new version takes over at once while the page is fresh, later only when you look away
    let ready = false;
    if (updating) navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (ready) return;
      ready = true;
      if (performance.now() < 15000) { location.reload(); return; }
      toast('A new version is ready. Reload to use it.');
      document.addEventListener('visibilitychange', () => { if (document.hidden) location.reload(); });
    });
  }
  let prompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; $('btn-install').hidden = false; });
  $('btn-install').addEventListener('click', async () => { await prompt?.prompt(); $('btn-install').hidden = true; });
}

// Lets the performance check reach the renderer; stripped from real builds
if (import.meta.env.MODE === 'debug') { window.__v = viewer; import('./scene/roomShots.js').then((m) => { window.__shoot = m.shootRooms; }); }
