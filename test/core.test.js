import test from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { parseLength, fmt } from '../src/utils/units.js';
import { parseDimensionsText } from '../src/utils/dimensionParser.js';
import { closeGaps, detectRooms, keepIndoors, pointInPolygon, sidesOf } from '../src/geometry/rooms.js';
import { corners, findConflicts, placeInRoom, snapItem, standing, clearances } from '../src/geometry/fit.js';
import { CATALOG, MODELS, itemParts, newItem, sizeForOption } from '../src/furniture/catalog.js';
import { normaliseSpec, footprint } from '../src/furniture/parts.js';
import { buildPartGeometry } from '../src/scene/partMesh.js';
import { SAMPLE_PLANS } from '../src/data/samplePlans.js';
import { greyFrom } from '../src/cv/wallDetector.js';
import { readPlanPixels } from '../src/cv/planReader.js';
import { placeLabels } from '../src/cv/planLabels.js';
import { farWall, plainRoom, planFrom, readRoom } from '../src/cv/roomFromPhotos.js';
import { paintFace, paintOf, pointOnWall, wallFaces } from '../src/geometry/faces.js';
import { productItem } from '../src/furniture/products.js';
import { choosePictures, readNotes } from '../src/cv/pictureNotes.js';
import { furnish, houseFrom, readLink } from '../src/cv/houseFromListing.js';
import { readSize, readTable } from '../src/cv/roomSizes.js';
import { endsOf, heightAt, isStairs } from '../src/furniture/stairs.js';
import { Store } from '../src/state/store.js';
import { addRoom, removeRoom } from '../src/geometry/addRoom.js';
import { clearWays } from '../src/geometry/walkways.js';
import { applyChanges, describe, readCameras } from '../src/cv/matchPhotos.js';
import { matchRows, readPasted } from '../src/cv/pasteSizes.js';
import { readTrace, scaleOf, snapTrace, stackTraced, toStoreys } from '../src/cv/planTrace.js';
import { isLit, lampColor, warmthOf } from '../src/furniture/warmth.js';
import { groundOf, hasOutside } from '../src/scene/outside.js';
import { applyBalconies, applyWindows, joinPlaces, kindFrom, placePrompt, readPlace } from '../src/cv/place.js';

const near = (a, b, tol = 1e-4, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);

test('lengths parse in metric and imperial', () => {
  near(parseLength('210'), 2.1);
  near(parseLength('2.1 m'), 2.1);
  near(parseLength('84"'), 2.1336);
  near(parseLength("6' 3 1/2\""), 1.9177);
  near(parseLength('35½ in'), 0.9017);
  near(parseLength("15'1"), 4.5974);
  near(parseLength('84', 0.0254), 2.1336);
  assert.ok(Number.isNaN(parseLength('sofa')));
  assert.equal(fmt(2.1), '210 cm');
  assert.equal(fmt(2.1336, 'in'), '84"');
  assert.equal(fmt(2.1336, 'ft'), `7'`);
  assert.equal(fmt(2.1082, 'ft'), `6' 11"`);
  assert.equal(fmt(0.3047, 'ft'), `1'`);
  near(parseLength('7', 0.3048), 2.1336);
});

test('product dimension text parses whatever the order or labels', () => {
  const cases = [
    ['84" W x 36" D x 32" H', [2.1336, 0.9144, 0.8128]],
    ['84"W x 36"D x 32"H', [2.1336, 0.9144, 0.8128]],
    ['32"H x 84"W x 36"D', [2.1336, 0.9144, 0.8128]],
    ['210 x 95 x 82 cm', [2.1, 0.95, 0.82]],
    ['W 160cm D 205cm H 105cm', [1.6, 2.05, 1.05]],
    ['Height: 105 cm, Width: 160 cm, Depth: 205 cm', [1.6, 2.05, 1.05]],
    ['1.8m x 0.9m x 0.76m', [1.8, 0.9, 0.76]],
    ['35 1/2" x 23 5/8" x 15 3/4"', [0.9017, 0.6001, 0.4001]],
    ["6' 3\" x 3' x 30\"", [1.905, 0.9144, 0.762]],
    ['2280 x 950 x 830 mm', [2.28, 0.95, 0.83]],
    ['228x95', [2.28, 0.95, null]],
    ['84 inches wide x 36 inches deep x 32 inches high', [2.1336, 0.9144, 0.8128]],
    ['Diameter: 120 cm, Height: 75 cm', [1.2, 1.2, 0.75]],
  ];
  for (const [text, [w, d, h]] of cases) {
    const r = parseDimensionsText(text);
    assert.ok(r, text);
    near(r.width, w, 2e-4, text); near(r.depth, d, 2e-4, text);
    if (h === null) assert.equal(r.height, null, text); else near(r.height, h, 2e-4, text);
  }
  assert.equal(parseDimensionsText('nice sofa'), null);
});

test('rooms are found with clear inner sizes', () => {
  const box = [[0, 0, 5, 0], [5, 0, 5, 4], [5, 4, 0, 4], [0, 4, 0, 0]].map(([x1, y1, x2, y2], i) => ({ id: `w${i}`, x1, y1, x2, y2, thickness: 0.2 }));
  const [r, ...more] = detectRooms(box);
  assert.equal(more.length, 0);
  near(r.width, 4.8); near(r.depth, 3.8); near(r.area, 4.8 * 3.8);
  const split = detectRooms([...box, { id: 'p', x1: 2, y1: 0, x2: 2, y2: 4, thickness: 0.1 }]);
  assert.equal(split.length, 2);
  near(split[0].width, 3 - 0.1 - 0.05); near(split[1].width, 2 - 0.1 - 0.05);
  // Dangling walls do not make or break rooms
  assert.equal(detectRooms([...box, { id: 'n', x1: 2, y1: 0, x2: 2, y2: 1.5, thickness: 0.1 }]).length, 1);
  assert.equal(detectRooms(SAMPLE_PLANS.apartment.walls).length, 3);
  assert.equal(detectRooms(SAMPLE_PLANS.loft.walls).length, 2);
  const u2 = detectRooms(SAMPLE_PLANS.unite2.walls);
  assert.ok(u2.length >= 7, `unite2 rooms: ${u2.length}`);
});

const size = (slots, skip) => {
  const b = new THREE.Box3();
  for (const [, g] of slots) { g.computeBoundingBox(); b.union(g.boundingBox); }
  return b;
};

test('every catalogue model renders at exactly its stated size', () => {
  for (const m of CATALOG) {
    for (const k of [1, 0.85, 1.25]) {
      const item = newItem(m.id, { width: m.width * k, depth: m.depth * k, height: m.height * (k === 1 ? 1 : 1.05) });
      const parts = itemParts(item);
      const hasOver = parts.some((p) => p.over);
      const { slots, correction } = buildPartGeometry(parts, item);
      const b = size(slots);
      near(b.max.x - b.min.x, item.width, 1e-4, `${m.id} width`);
      if (!hasOver) { near(b.max.y, item.height, 1e-3, `${m.id} height`); }
      near(b.max.z - b.min.z, item.depth, 1e-4, `${m.id} depth`);
      assert.ok(b.min.y > -1e-4, `${m.id} floor`);
      if (k === 1) for (const c of correction) assert.ok(c > 0.9 && c < 1.12, `${m.id} is drawn off-size before fitting: ${correction.map((v) => v.toFixed(3))}`);
      for (const g of slots.values()) assert.ok(!g.attributes.position.array.some(Number.isNaN) && !g.attributes.normal.array.some(Number.isNaN), `${m.id} NaN`);
      for (const p of parts) assert.ok(m.slots[p.m], `${m.id} uses unknown slot ${p.m}`);
    }
  }
});

test('every option of every model builds', () => {
  for (const m of CATALOG) for (const [k, o] of Object.entries(m.options)) for (const v of Object.keys(o.values)) {
    const item = newItem(m.id, { options: { [k]: v } });
    Object.assign(item, sizeForOption(item, k, v));
    const parts = itemParts(item);
    for (const p of parts) assert.ok(m.slots[p.m], `${m.id} ${k}=${v} slot ${p.m}`);
    const { slots, correction } = buildPartGeometry(parts, item);
    assert.ok(slots.size > 0);
    assert.ok(correction.every((c) => c > 0.75 && c < 1.35), `${m.id} ${k}=${v} ${correction.map((x) => x.toFixed(2))}`);
    for (const p of parts) assert.ok(footprint(p).poly.every((q) => q.every(Number.isFinite)), `${m.id} footprint`);
  }
});

test('custom model specs are validated and sized', () => {
  const s = normaliseSpec({
    name: 'Stool', width: 40, depth: 40, height: 45, materials: { seat: { kind: 'wood', color: '#aa7744' }, bad: { kind: 'evil', color: 'x' } },
    parts: [{ s: 'cyl', m: 'seat', p: [0, 43, 0], d: [40, 4, 40] }, { s: 'nope' }, { s: 'box', m: '__proto__', p: [0, 20, 0], d: ['4', 41, null] }],
  });
  assert.equal(s.parts.length, 2);
  assert.equal(s.slots.bad.kind, 'painted');
  const { slots } = buildPartGeometry(s.parts, s);
  const b = size(slots);
  near(b.max.x - b.min.x, 0.4); near(b.max.y, 0.45);
  assert.throws(() => normaliseSpec({ parts: [] }));
  assert.throws(() => normaliseSpec(null));
});

test('fit checks, snapping and placement', () => {
  const walls = [[0, 0, 4, 0], [4, 0, 4, 3], [4, 3, 0, 3], [0, 3, 0, 0]].map(([x1, y1, x2, y2], i) => ({ id: `w${i}`, x1, y1, x2, y2, thickness: 0.2 }));
  const state = { walls, doors: [], furniture: [] };
  const [room] = detectRooms(walls);
  const sofa = { id: 's', ...newItem('sofa'), x: 2, y: 1.5, rotation: 0 };
  assert.deepEqual(findConflicts(sofa, state), []);
  assert.equal(findConflicts({ ...sofa, y: 0.4 }, state)[0].kind, 'wall');
  const snapped = snapItem({ ...sofa, y: 0.1 + sofa.depth / 2 + 0.06 }, state);
  near(snapped.y, 0.1 + sofa.depth / 2, 2e-3);
  const back = clearances(sofa, state).find((c) => c.side === 'back');
  near(back.dist, 1.5 - sofa.depth / 2 - 0.1, 1e-3);
  const at = placeInRoom(sofa, room, state, 'wall');
  assert.ok(at.fits);
  assert.deepEqual(findConflicts({ ...sofa, ...at }, state), []);
  state.furniture.push({ ...sofa, ...at });
  const next = placeInRoom({ ...newItem('armchair'), id: 'a' }, room, state, 'wall');
  assert.ok(next.fits);
  assert.equal(placeInRoom({ ...newItem('sofa', { width: 4.2 }), id: 'b' }, room, { ...state, furniture: [] }, 'wall').fits, false);
  assert.ok(MODELS.size > 45);
});

test('the furnished sample has no collisions and every piece stands in a room', async () => {
  const { SAMPLE_PLANS } = await import('../src/data/samplePlans.js');
  const { findConflicts } = await import('../src/geometry/fit.js');
  const { detectRooms, roomAt } = await import('../src/geometry/rooms.js');
  const p = SAMPLE_PLANS.apartment;
  const furniture = p.furniture.map((f, i) => ({ ...f, id: `f${i}` }));
  const rooms = detectRooms(p.walls);
  const bad = furniture.flatMap((f) => [...findConflicts(f, { ...p, furniture }).map((c) => `${f.name}: ${c.text}`), ...(roomAt(rooms, f.x, f.y) ? [] : [`${f.name}: outside`])]);
  assert.deepEqual(bad, []);
});

test('walking stays inside the home and the entrance is told apart from inner doors', () => {
  const plan = SAMPLE_PLANS.apartment;
  const rooms = detectRooms(plan.walls);
  const sides = (id) => {
    const d = plan.doors.find((x) => x.id === id);
    const w = plan.walls.find((x) => x.id === d.wallId);
    const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    return sidesOf(rooms, w.x1 + (w.x2 - w.x1) * d.t, w.y1 + (w.y2 - w.y1) * d.t, -(w.y2 - w.y1) / len, (w.x2 - w.x1) / len).filter(Boolean).length;
  };
  assert.equal(sides('d_entry'), 1);
  assert.equal(sides('d_bed'), 2);
  assert.equal(sides('d_bath'), 2);
  const from = { x: -1.8, z: 3.6 };
  assert.deepEqual(keepIndoors(rooms, from, { x: -1.7, z: 3.9 }), { x: -1.7, z: 3.6 }, 'slides along the doorway instead of leaving');
  const inner = { x: 1.02, z: -0.25 };
  assert.deepEqual(keepIndoors(rooms, { x: 0.98, z: -0.25 }, inner), inner, 'inner doorways are free');
});

test('lamps follow the evening until switched, and warm light is redder than cool', () => {
  assert.equal(isLit({}, true), true);
  assert.equal(isLit({}, false), false);
  assert.equal(isLit({ options: { on: false } }, true), false);
  assert.equal(isLit({ options: { on: true } }, false), true);
  assert.equal(warmthOf({ options: { warmth: 400 } }), 1000);
  assert.equal(warmthOf({ options: { warmth: 9000 } }), 5000);
  assert.equal(warmthOf({}), 2700);
  const blue = [1000, 2000, 2700, 4000, 5000].map((k) => { const [r, , b] = lampColor(k); return b / r; });
  for (let i = 1; i < blue.length; i++) assert.ok(blue[i] > blue[i - 1]);
});

test('every shop product has a price, a store link, a photo and a model at its listed size', () => {
  const dir = new URL('../src/products/', import.meta.url);
  const ids = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  assert.ok(ids.length > 0);
  for (const id of ids) {
    const raw = JSON.parse(readFileSync(new URL(`${id}.json`, dir), 'utf8'));
    assert.equal(raw.id, id);
    for (const k of ['name', 'brand', 'price', 'url', 'group', 'style', 'checked']) assert.ok(raw[k], `${id} ${k}`);
    assert.match(raw.url, /^https:\/\//, id);
    assert.ok(['Mid-century', 'Scandinavian', 'Japandi', 'Modern', 'Art deco', 'Industrial', 'Bohemian', 'Coastal', 'Farmhouse', 'Traditional', 'Retro'].includes(raw.style), `${id} ${raw.style}`);
    assert.match(raw.price, /^(CA|US)\$[\d,]+(\.\d\d)?$/, `${id} ${raw.price}`);
    assert.ok(existsSync(new URL(`${id}.webp`, dir)), `${id} photo`);
    if (Object.values(raw.materials).some((m) => m.picture)) assert.ok(existsSync(new URL(`${id}-top.webp`, dir)), `${id} picture`);
    const item = productItem(raw);
    near(item.width, raw.width / 100, 1e-6, id); near(item.depth, raw.depth / 100, 1e-6, id); near(item.height, raw.height / 100, 1e-6, id);
    assert.equal(item.spec.parts.length, raw.parts.length, `${id} has parts that cannot be read`);
    const { slots, correction } = buildPartGeometry(item.spec.parts, item);
    for (const c of correction) assert.ok(c > 0.85 && c < 1.18, `${id} is drawn off-size: ${correction.map((v) => v.toFixed(3))}`);
    for (const g of slots.values()) assert.ok(!g.attributes.position.array.some(Number.isNaN), `${id} NaN`);
  }
});

test('a plan with openings still has its rooms, and a picture gives doors and windows', () => {
  // A 6 x 4 m home in two rooms, whose walls stop at a window, an entrance and an inner door
  const seg = (id, x1, y1, x2, y2) => ({ id, x1, y1, x2, y2, thickness: 0.2 });
  const walls = [seg('n1', 0, 0, 1, 0), seg('n2', 2.6, 0, 6, 0), seg('e', 6, 0, 6, 4), seg('s1', 6, 4, 1.8, 4), seg('s2', 1, 4, 0, 4), seg('w', 0, 4, 0, 0), seg('m', 3, 0, 3, 3)];
  assert.equal(closeGaps(walls).length, 3);
  assert.deepEqual(detectRooms(walls).map((r) => Math.round(r.area)).sort(), [11, 11]);
  assert.equal(closeGaps(SAMPLE_PLANS.apartment.walls.map((w, i) => ({ id: `w${i}`, ...w }))).length, 0);

  // The same home drawn at 100 px a metre, with grey glass and a dotted door swing
  const [W, H] = [800, 600];
  const px = new Uint8Array(W * H * 4).fill(255);
  const box = (x0, y0, x1, y1, v) => { for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) px.fill(v, (y * W + x) * 4, (y * W + x) * 4 + 3); };
  for (const w of walls) box(100 + Math.min(w.x1, w.x2) * 100 - (w.y1 === w.y2 ? 0 : 10), 100 + Math.min(w.y1, w.y2) * 100 - (w.y1 === w.y2 ? 10 : 0), 100 + Math.max(w.x1, w.x2) * 100 + (w.y1 === w.y2 ? 0 : 10), 100 + Math.max(w.y1, w.y2) * 100 + (w.y1 === w.y2 ? 10 : 0), 20);
  box(200, 98, 360, 101, 120);
  for (let a = 0; a < 90; a += 1.5) { const q = (a * Math.PI) / 180; const x = 200 + Math.cos(q) * 78; const y = 500 - Math.sin(q) * 78; box(x - 1, y - 1, x + 1, y + 1, 120); }
  const g = greyFrom(px, W, H);
  const r = readPlanPixels(g, g, { pixelsPerMeter: 100 });
  assert.equal(r.rooms.length, 2);
  assert.equal(r.windows.length, 1);
  assert.equal(r.doors.length, 1);
  near(r.pixelsPerMeter, 100, 6);
  near(r.windows[0].width, 1.6, 0.1);

  // Labels name the rooms and correct the scale
  const state = { walls: r.walls, settings: { pixelsPerMeter: r.pixelsPerMeter } };
  const got = placeLabels({ labels: [{ name: 'Bedroom', x: 0.3, y: 0.5, a: 5.6, b: 7.6 }, { name: 'Kitchen', x: 0.7, y: 0.4 }, { name: 'Living room', x: 0.7, y: 0.6 }] }, state, W, H);
  assert.deepEqual(got.names.map((n) => n.name).sort(), ['Bedroom', 'Kitchen and living room']);
  near(got.factor, 2, 0.12);
});

test('photos of rooms become a plan at the marked scale', () => {
  // A 4 x 2.5 m wall seen straight on at 100 px a metre, with a 1.2 m mark on it
  const quad = [[300, 200], [700, 200], [700, 450], [300, 450]].map(([x, y]) => ({ x, y }));
  const w = farWall(quad, [{ x: 400, y: 300 }, { x: 520, y: 300 }], 1.2, 1000, 750);
  near(w.width, 4, 0.01); near(w.height, 2.5, 0.01); near(w.distance, 7.2, 0.01);
  const answer = { name: 'Living', outline: [[0, 0], [420, 4], [420, 510], [0, 510]], height: 250, floor: 'walnut', wallColor: '#eeeeee', guessed: ['x'],
    openings: [{ kind: 'window', side: 0, from: 110, width: 180, height: 130, sill: 90 }, { kind: 'door', side: 2, from: 40, width: 82, height: 203 }],
    furniture: [{ model: 'sofa', x: 210, y: 470, rot: 180, width: 218, depth: 94, height: 84, color: '#8d8f8c' }, { model: 'nonsense' }] };
  const plan = planFrom([readRoom(answer), readRoom({ ...answer, name: 'Bedroom', furniture: [] })]);
  const rooms = detectRooms(plan.walls);
  assert.equal(rooms.length, 2);
  for (const r of rooms) { near(r.width, 4.2, 0.02); near(r.depth, 5.1, 0.02); }
  assert.equal(plan.windows.length, 2);
  assert.equal(plan.doors.length, 3); // two of their own and one between
  assert.equal(plan.furniture.length, 1);
  assert.ok(corners(plan.furniture[0], -0.01).every((p) => pointInPolygon(p.x, p.y, rooms.find((r) => pointInPolygon(plan.furniture[0].x, plan.furniture[0].y, r.poly)).poly)));
  assert.equal(detectRooms(planFrom([plainRoom(w, 'Room')]).walls).length, 1);
  assert.throws(() => readRoom({ outline: [[0, 0]] }));
});

test('one side of a wall takes paint, as far as the room it faces', () => {
  const W = (id, x1, y1, x2, y2) => ({ id, x1, y1, x2, y2, thickness: 0.15, height: 2.5 });
  // Two rooms side by side below a long wall that both share with one room above it
  const walls = [W('mid', 0, 3, 8, 3), W('l', 0, 0, 0, 6), W('r', 8, 6, 8, 0), W('t', 0, 0, 8, 0), W('b', 8, 6, 0, 6), W('part', 4, 3, 4, 6)];
  const rooms = detectRooms(walls);
  assert.equal(rooms.length, 3);
  const mid = walls[0];
  const faces = wallFaces(mid, rooms);
  assert.equal(faces.length, 3);
  assert.equal(wallFaces(walls[3], rooms).filter((f) => f.room === null).length, 1);
  const stub = W('stub', 2, 0, 2, 1.5);
  assert.ok(wallFaces(stub, detectRooms([...walls, stub])).every((f) => f.room));
  const left = pointOnWall(mid, 1, 4);
  paintFace(mid, rooms, left, '#112233');
  const at = paintOf(mid, rooms);
  assert.equal(at(left.side, 3.5), '#112233');
  assert.equal(at(left.side, 5), null); // the other room below
  assert.equal(at(-left.side, 1), null); // the room above
  paintFace(mid, rooms, { side: left.side, u: 3 }, '#445566');
  assert.deepEqual(mid.paint.map((p) => p.color), ['#445566']);
  paintFace(mid, rooms, left, null);
  assert.equal(mid.paint.length, 0);
});

test('a listing answer becomes storeys with shared walls, reachable rooms and stairs that fit', () => {
  const room = (name, x, y, w, d, more = {}) => ({ name, x, y, w, d, ...more });
  const house = houseFrom({
    name: 'House', sizes: 'listing', entry: 'Ground floor', sources: ['https://example.com/1', 'javascript:alert(1)'],
    storeys: [
      { name: 'Basement', height: 220, rooms: [room('Family room', 0, 0, 900, 500), room('Laundry', 0, 500, 400, 300), room('Hall', 400, 500, 500, 300)], stairs: { x: 620, y: 260, climb: 'up', shape: 'straight', w: 95, d: 390 } },
      { name: 'Ground floor', height: 244, rooms: [room('Living room', 0, 0, 452, 500, { wallColor: '#ddeeff', floor: 'oak' }), room('Kitchen', 460, 0, 440, 500), room('Hall', 0, 500, 900, 300)], doors: [{ between: ['Living room', 'Kitchen'], style: 'open' }, { between: ['Hall', 'outside'], x: 300, y: 800, width: 91 }], windows: [{ room: 'Living room', side: 'left', x: 0, y: 250, width: 180, height: 130, sill: 80 }], stairs: { x: 700, y: 650, climb: 'left', shape: 'u', w: 210, d: 290 } },
      { name: 'Second floor', height: 244, rooms: [room('Bedroom', 0, 0, 450, 480), room('Bathroom', 450, 0, 450, 480), room('Landing', 0, 480, 900, 320)] },
    ],
  });
  assert.equal(house.levels.length, 3);
  assert.equal(house.level, 1);
  assert.deepEqual(house.report.sources, ['https://example.com/1']);
  const store = new Store();
  store.loadPlanData(house);
  const floors = store.floors();
  floors.forEach((l, i) => {
    const rooms = detectRooms(l.walls);
    assert.equal(rooms.length, 3, `${l.name} rooms`);
    assert.equal(l.furniture.filter(isStairs).length, i < 2 ? 1 : 0, `${l.name} stairs`);
    assert.ok(l.doors.length >= 2, `${l.name} doors`);
    assert.ok(rooms.some((r) => pointInPolygon(l.spawn.x, l.spawn.y, r.poly)), `${l.name} start`);
  });
  const s = floors[1].furniture.find(isStairs);
  const { bottom, top } = endsOf(s);
  near(heightAt(s, s.x, s.y) ?? s.height / 2, s.height / 2, s.height / 2);
  assert.ok(detectRooms(floors[1].walls).some((r) => pointInPolygon(bottom.x, bottom.y, r.poly)));
  assert.ok(detectRooms(floors[2].walls).some((r) => pointInPolygon(top.x, top.y, r.poly)));
  assert.equal(furnish(house, 1, { furniture: [{ model: 'sofa', x: -300, y: -200, rot: 0 }, { model: 'sofa', x: 9000, y: 0 }] }), 1);
  // Saved, opened again and undone, every storey comes back
  store.showLevel(2);
  const again = new Store();
  again.loadPlanData(JSON.parse(store.exportProjectJSON()));
  assert.equal(again.state.level, 2);
  assert.deepEqual(again.floors().map((l) => l.walls.length), floors.map((l) => l.walls.length));
  again.removeLevel();
  assert.equal(again.state.levels.length, 2);
  again.undo();
  assert.equal(again.state.levels.length, 3);
  assert.deepEqual(readLink('https://www.centris.ca/en/houses~for-sale~laval/21909149?utm=x'), { url: 'https://www.centris.ca/en/houses~for-sale~laval/21909149', number: '21909149' });
  assert.equal(readLink('hello'), null);
});

test('an open plan has no walls in it, a bay stands out from its wall, and stairs lie one above the other', () => {
  const room = (name, x, y, w, d) => ({ name, x, y, w, d });
  const stairs = { x: 480, y: 400, climb: 'right', shape: 'u', w: 220, d: 240, turn: 'right', stacked: true };
  const house = houseFrom({ name: 'House', entry: 'Ground floor', storeys: [
    { name: 'Basement', height: 230, rooms: [room('Family room', 0, 0, 600, 800)], stairs },
    { name: 'Ground floor', rooms: [room('Kitchen', 0, 0, 300, 280), room('Dining room', 300, 0, 300, 280), room('Living room', 0, 280, 600, 520)], stairs,
      doors: [{ between: ['Kitchen', 'Dining room'], style: 'open' }, { between: ['Kitchen', 'Living room'], style: 'open' }, { between: ['Living room', 'outside'], x: 80, y: 800, width: 91 }, { between: ['Dining room', 'outside'], x: 450, y: 0, width: 180, style: 'patio' }],
      bays: [{ room: 'Living room', side: 'bottom', x: 400, width: 260, depth: 80, sides: 4 }] },
    { name: 'Second floor', rooms: [room('Hall', 0, 280, 600, 240), room('Bedroom', 0, 0, 600, 280), room('Bathroom', 0, 520, 600, 280)] },
  ] });
  const [low, main] = house.levels;
  const [a, b] = [low, main].map((l) => l.furniture.find(isStairs));
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.01 && a.rotation === b.rotation);
  const open = main.doors.filter((d) => d.style === 'open');
  assert.equal(open.length, 2);
  assert.equal(standing(main).length, main.walls.length - 2);
  assert.ok(main.doors.some((d) => d.style === 'patio'));
  const living = detectRooms(main.walls).find((r) => pointInPolygon(house.work[1].rooms[2].x0 + 1, house.work[1].rooms[2].y1 - 1, r.poly));
  assert.ok(living.bounds.maxY > house.work[1].rooms[2].y1 + 0.5, 'the living room runs on into its bay');
  assert.equal(main.windows.filter((w) => /y\d$/.test(w.wallId)).length, 4);
  // An island may stand across the open line, not across a wall
  assert.equal(furnish(house, 1, { furniture: [{ model: 'rug', x: 0, y: -290, rot: 0 }] }), 1);
  assert.ok(Math.abs(main.furniture.at(-1).x) < 0.02);
});

test('a balcony and the way its steps go are kept when a house is opened again', () => {
  const store = new Store();
  store.loadPlanData({ walls: [{ id: 'a', x1: 0, y1: 0, x2: 4, y2: 0 }], doors: [{ wallId: 'a', t: 0.5, balcony: { width: 3, depth: 1.5 }, steps: 'left' }] });
  const [d] = JSON.parse(store.exportProjectJSON()).doors;
  assert.deepEqual([d.balcony, d.steps], [{ width: 3, depth: 1.5 }, 'left']);
});

test('angled walls, closets, a stair of its own shape and centimetres come through from a listing', () => {
  const house = houseFrom({ entry: 'Ground floor', storeys: [
    { name: 'Basement', height: 230, rooms: [{ name: 'Laundry', x: 0, y: 0, w: 300, d: 800 }, { name: 'Garage', x: 300, y: 0, w: 400, d: 800 }, { name: 'Storage', x: 500, y: 500, w: 200, d: 300 }],
      doors: [{ between: ['Laundry', 'Garage'], x: 300, y: 137, width: 81, style: 'single' }, { between: ['Garage', 'outside'], x: 400, y: 800, width: 180, style: 'garage' }],
      corners: [{ room: 'Storage', corner: 'top-left', x: 80, y: 80, door: { width: 76, style: 'single' } }],
      stairs: { x: 130, y: 500, climb: 'down', shape: 'l', w: 224, d: 285, turn: 'right', winders: true } },
    { name: 'Ground floor', height: 244, rooms: [{ name: 'Hall', x: 0, y: 0, w: 700, d: 800 }], doors: [{ between: ['Hall', 'outside'], x: 350, y: 800, width: 91, style: 'single' }] },
  ] });
  const [base] = house.levels;
  const cut = base.walls.find((w) => w.id.startsWith('cut'));
  assert.ok(Math.abs(Math.abs(cut.x2 - cut.x1) - 0.8) < 0.01 && Math.abs(Math.abs(cut.y2 - cut.y1) - 0.8) < 0.01, 'the corner is cut as asked');
  assert.ok(base.doors.some((d) => d.wallId === cut.id) && base.doors.some((d) => d.style === 'garage'), 'with its door');
  assert.equal(detectRooms(base.walls).length, 3, 'and every room stays closed');
  const flight = base.furniture.find((f) => f.model === 'stairs');
  assert.deepEqual([flight.options.shape, flight.options.corner], ['l', 'winder']);
  const door = base.doors.find((d) => d.style === 'single' && d.wallId !== cut.id && Math.abs(d.width - 0.81) < 0.01);
  const w = base.walls.find((q) => q.id === door.wallId);
  assert.ok(Math.abs(w.y1 + (w.y2 - w.y1) * door.t - (1.37 - 4)) < 0.011, 'a door stands where it was seen');
});

test('no staircase shuts off a room: every room of a narrow house can be walked to', () => {
  const room = (name, x, y, w, d) => ({ name, x, y, w, d });
  const upper = [room('Linen closet', 224, 0, 319, 157), room('Bedroom', 224, 157, 319, 321), room('Bathroom', 128, 478, 415, 265), room('Master bedroom', 128, 743, 415, 587), room('Walk-in closet 1', 0, 934, 128, 132), room('Walk-in closet 2', 0, 1066, 128, 264), { ...room('Upstairs hall', 0, 0, 224, 478), more: [{ x: 0, y: 478, w: 128, d: 456 }] }];
  // The stairs from below are drawn right in the narrow part of the hall, those to the top along the doors
  const house = houseFrom({ name: 'House', entry: 'Ground floor', storeys: [
    { name: 'Ground floor', rooms: [room('Living room', 0, 0, 543, 700), room('Kitchen', 0, 700, 543, 630)], stairs: { x: 64, y: 700, climb: 'up', shape: 'straight', w: 95, d: 390 } },
    { name: 'Second floor', rooms: upper, doors: [{ between: ['Upstairs hall', 'Bedroom'], x: 224, y: 300 }], stairs: { x: 170, y: 220, climb: 'down', shape: 'straight', w: 95, d: 390 } },
    { name: 'Third floor', rooms: [room('Mezzanine', 0, 0, 543, 700), room('Office', 0, 700, 543, 630)] },
  ] });
  assert.equal(house.levels.flatMap((l) => l.furniture.filter(isStairs)).length, 2);
  assert.ok(!house.report.guessed.some((g) => /given a door|did not fit/.test(g)), house.report.guessed.join('; '));
  assert.ok(house.levels[1].doors.length >= 6);
});

test('with many pictures every room is among those that go along, tables first', () => {
  const kind = (i) => (i === 57 ? 'table' : i > 50 ? 'other' : i > 45 ? 'outside' : 'room');
  const numbers = Array.from({ length: 60 }, (_, i) => i + 1);
  const notes = readNotes({ pictures: [...numbers.map((i) => ({ picture: i, kind: kind(i), room: `Room ${i % 9}`, sees: 'a window', worth: i % 11 })), { picture: 99, sees: 'not asked about' }] }, numbers);
  assert.equal(notes.length, 60);
  const got = choosePictures(notes, 60, 24);
  assert.equal(new Set(got).size, 24);
  assert.ok(got.includes(57));
  assert.ok(!got.some((n) => kind(n) === 'other'));
  assert.equal(new Set(got.filter((n) => kind(n) === 'room').map((n) => n % 9)).size, 9);
  assert.deepEqual(choosePictures([], 5, 24), [1, 2, 3, 4, 5]);
  assert.equal(choosePictures([], 60, 24).length, 24);
});

test('sizes printed in a listing are read in every notation and set the rooms', () => {
  for (const [s, a, b] of [['12.4 X 10.6 P', 3.759, 3.2], ['12 ft ,4 in X 10 ft ,6 in', 3.759, 3.2], ['13.11 x 9.2 p irr', 4.242, 2.794], ["12'4\" x 10'", 3.759, 3.048], ['3,76 m x 3.2 m', 3.76, 3.2], ['10 pi x 8 pi 6 po', 3.048, 2.591]]) {
    const r = readSize(s);
    near(r.a, a, 0.004, s);
    near(r.b, b, 0.004, s);
  }
  assert.equal(readSize('n/a'), null);
  const table = readTable([{ storey: 'Ground floor', name: 'Living room', size: '16.0 X 12.0 P' }, { storey: 'Ground floor', name: 'Kitchen', size: '12.0 X 10.0 P' }, { storey: 'Second floor', name: 'Bedroom', size: '14.0 X 13.6 P' }]);
  const room = (name, row, x, y, w, d) => ({ name, row, x, y, w, d });
  const house = houseFrom({ name: 'House', storeys: [
    { name: 'Ground floor', rooms: [room('Living room', 1, 0, 0, 420, 560), room('Kitchen', 2, 420, 0, 380, 300), room('Hall', null, 420, 300, 380, 260)], stairs: { x: 620, y: 420, climb: 'left', shape: 'straight', w: 90, d: 300 } },
    { name: 'Second floor', rooms: [room('Bedroom', 3, 0, 0, 480, 560), room('Landing', null, 480, 0, 320, 560)] },
  ] }, { table });
  const clear = (n, storey) => { const r = detectRooms(house.levels[storey].walls); const m = house.levels[storey].roomMeta.find((q) => q.name === n); const q = r.find((p) => pointInPolygon(m.x, m.y, p.poly)); return [q.width, q.depth].sort((p, k) => p - k); };
  for (const [n, s, a, b] of [['Living room', 0, 3.658, 4.877], ['Kitchen', 0, 3.048, 3.658], ['Bedroom', 1, 4.115, 4.267]]) { const [p, q] = clear(n, s); near(p, a, 0.02, `${n} short side`); near(q, b, 0.02, `${n} long side`); }
  assert.equal(house.report.set, 3);
  assert.deepEqual(house.report.off, []);
});

test('stairs never take from a listed room, and a size that cannot come out is told', () => {
  const table = readTable([['Cellar', "12'6 x 8'2"], ['Laundry', "7'7 x 10'4"], ['Living room', "15'2 x 12'5"], ['Dining room', "10'3 x 9'"], ['Bedroom', "11'3 x 19'2"], ['Bath', "8'1 x 14'5"]].map(([name, size]) => ({ storey: '', name, size })));
  const room = (name, row, x, y, w, d) => ({ name, row, x, y, w, d });
  // Drawn 60 cm too short for what is listed, with walls that nearly line up from storey to storey
  const storeys = [
    { name: 'Basement', rooms: [room('Garage', null, 0, 0, 330, 900), room('Laundry', 2, 330, 0, 250, 320), room('Stairs', null, 330, 320, 250, 240), room('Cellar', 1, 330, 560, 250, 340)], stairs: { x: 455, y: 440, climb: 'left', shape: 'l', w: 224, d: 225, turn: 'right', winders: true } },
    { name: 'Ground floor', rooms: [room('Kitchen', null, 0, 0, 300, 500), room('Dining room', 4, 300, 0, 280, 290), room('Hall', null, 300, 290, 280, 210), room('Entrance', null, 0, 500, 200, 400), room('Living room', 3, 200, 500, 380, 400)], stairs: { x: 455, y: 395, climb: 'left', shape: 'u', w: 190, d: 224, turn: 'left' } },
    { name: 'Second floor', rooms: [room('Bath', 6, 0, 0, 260, 440), room('Landing', null, 260, 0, 320, 550), room('Closet', null, 0, 440, 260, 110), room('Bedroom', 5, 0, 550, 580, 350)] },
  ];
  const house = houseFrom({ storeys }, { table });
  assert.deepEqual(house.report.off, [], 'every listed room has its size');
  assert.equal(house.levels.flatMap((l) => l.furniture.filter((f) => f.model === 'stairs')).length, 2, 'and the stairs stand too');
  const tight = houseFrom({ storeys: [{ name: 'One', rooms: [room('Living room', 3, 0, 0, 400, 400), room('Bedroom', 5, 0, 400, 400, 400)] }] }, { table });
  assert.ok(tight.report.off.length > 0 && tight.report.off.every((q) => q.listed && q.size));
});

test('a room takes the size typed in: one wall moves, the room behind it gives way and doors stay put', () => {
  const store = new Store();
  const w = (id, x1, y1, x2, y2) => ({ id, x1, y1, x2, y2, thickness: 0.1 });
  store.loadPlanData({
    walls: [w('t', 0, 0, 8, 0), w('r', 8, 0, 8, 6), w('b', 8, 6, 0, 6), w('l', 0, 6, 0, 0), w('m', 4, 0, 4, 6), w('h', 0, 3, 8, 3)],
    doors: [{ id: 'd', wallId: 'h', t: 0.75, width: 0.9 }, { id: 'e', wallId: 'm', t: 0.25, width: 0.9 }],
    furniture: [{ id: 's', model: 'sofa', x: 3.45, y: 1, width: 0.9, depth: 0.9, height: 0.8 }], roomMeta: [{ x: 2, y: 1.5, name: 'A' }, { x: 6, y: 1.5, name: 'B' }, { x: 2, y: 4.5, name: 'C' }, { x: 6, y: 4.5, name: 'D' }],
  });
  const at = (n) => { const m = store.state.roomMeta.find((q) => q.name === n); return detectRooms(store.state.walls).find((r) => pointInPolygon(m.x, m.y, r.poly)); };
  const before = JSON.stringify(store.state.walls);
  for (const size of [4.5, 3.2]) {
    const d = store.resizeRoom(at('A'), 'x', size);
    near(at('A').width, size, 0.002, 'new width');
    near(at('B').width, 7.8 - size, 0.002, 'the room behind it');
    for (const n of ['C', 'D']) near(at(n).width, 3.9, 0.002, n);
    assert.equal(detectRooms(store.state.walls).length, 4);
    near(store.state.furniture[0].x, size - 0.45, 0.06, 'the sofa stays against the wall');
    const door = store.state.doors.find((q) => q.id === 'd');
    const on = store.state.walls.find((q) => q.id === door.wallId);
    near(on.x1 + (on.x2 - on.x1) * door.t, 6, 0.002, 'the other door');
    assert.equal(d.side, 'right');
    store.undo();
    assert.equal(JSON.stringify(store.state.walls), before);
  }
  const far = store.resizeRoom(at('A'), 'x', 30, 'right');
  assert.ok(far.why === 'wall' && at('B').width > 0.4, 'the room behind it is never lost');
});

/** A home of three rooms, built up one after the other. */
function builtUp() {
  let n = 0;
  const newId = (p) => p + n++;
  const level = { walls: [], doors: [], windows: [], furniture: [], roomMeta: [] };
  const room = (name) => { const m = level.roomMeta.find((q) => q.name === name); return detectRooms(level.walls).find((r) => pointInPolygon(m.x, m.y, r.poly)); };
  const add = (name, width, depth, next, more = {}) => addRoom(level, { name, width, depth, next: next && room(next).id, newId, ...more });
  add('Living room', 3.68, 4.71);
  add('Kitchen', 2.89, 4.17, 'Living room', { side: 'top', join: 'open' });
  add('Hall', 1.93, 2.84, 'Living room', { side: 'left', line: 'end' });
  return { level, room, add, newId };
}

test('a home built room by room keeps every size that was given', () => {
  const { level, room, add, newId } = builtUp();
  const sizes = { 'Living room': [3.68, 4.71], Kitchen: [2.89, 4.17], Hall: [1.93, 2.84] };
  const check = (names) => { for (const k of names) { near(room(k).width, sizes[k][0], 0.002, k); near(room(k).depth, sizes[k][1], 0.002, k); } };
  check(Object.keys(sizes));
  assert.equal(level.doors.length, 3);
  const before = JSON.stringify(level);
  assert.ok(add('Study', 9, 9, 'Living room', { side: 'top', line: 'start' }).error);
  assert.equal(JSON.stringify(level), before, 'a room that does not fit changes nothing');
  assert.ok(removeRoom(level, room('Kitchen').id, newId));
  check(['Living room', 'Hall']);
  assert.equal(detectRooms(level.walls).length, 2);
  assert.ok([...level.doors, ...level.windows].every((d) => level.walls.some((w) => w.id === d.wallId)));
});

test('furniture is moved out of the way between doors', () => {
  const { level, room } = builtUp();
  const r = room('Hall');
  const cabinet = { ...newItem('dresser'), id: 'c', x: r.bounds.maxX - 0.5, y: r.center.y, width: 0.9, depth: 0.9, rotation: 0 }; // right before the only door
  const sofa = { ...newItem('sofa'), id: 's', width: 1.5, x: room('Living room').center.x, y: room('Living room').bounds.minY + 1.6, rotation: 0 };
  level.furniture = [cabinet, sofa];
  const was = { x: sofa.x, y: sofa.y };
  const { moved, out } = clearWays(level);
  assert.equal(moved.length, 1);
  assert.equal(out.length, 0);
  assert.ok(pointInPolygon(cabinet.x, cabinet.y, r.outer));
  assert.deepEqual({ x: sofa.x, y: sofa.y }, was, 'what is not in the way stays');
  assert.equal(clearWays(level).moved.length, 0);
});

test('changes from photos are checked before they are made', () => {
  const { level, newId } = builtUp();
  level.furniture = [{ ...newItem('sofa'), id: 'sofa1', x: 0, y: 1, rotation: 0 }];
  const d = describe(level);
  const doors = level.doors.length;
  const walls = JSON.stringify(level.walls.map((w) => [w.x1, w.y1, w.x2, w.y2]));
  const r = applyChanges(level, d, { alike: 4, left: ['light'], changes: [null, { do: 'remove', id: 'd1' }, { do: 'change', id: 'f1', color: '#112233' }, { do: 'add', model: 'armchair', x: 9000, y: 0 }, { do: 'add', model: 'armchair', x: 100, y: -100, rot: 0 }, { do: 'move', id: 'f77', x: 0, y: 0 }, { do: 'floor', room: 'Kitchen', style: 'walnut' }] }, { height: 2.44, newId });
  assert.deepEqual(r.left, ['light']);
  assert.equal(level.furniture.length, 2, 'nothing is put outside');
  assert.ok(level.doors.length >= doors - 1);
  assert.equal(level.roomMeta.find((m) => m.name === 'Kitchen').floorStyle, 'walnut');
  assert.equal(JSON.stringify(level.walls.map((w) => [w.x1, w.y1, w.x2, w.y2])), walls, 'sizes stay');
  const [cam] = readCameras({ cameras: [{ photo: 1, room: 'Kitchen', x: 0, y: 900, toX: 0, toY: -300 }, { photo: 9 }] }, level, 4);
  assert.ok(detectRooms(level.walls).some((q) => pointInPolygon(cam.x, cam.y, q.poly)), 'a camera is brought inside');
});

test('photos correct the size of a guessed room, never of a measured one', () => {
  const { level, room, newId } = builtUp();
  for (const m of level.roomMeta) Object.assign(m, m.name === 'Hall' ? { guess: true } : { sized: true });
  const d = describe(level);
  assert.equal(d.guessed.length, 1);
  const size = (name, width, depth) => ({ do: 'size', room: name, width, depth });
  applyChanges(level, d, { changes: [size('Hall', 230, 284), size('Kitchen', 500, 500)] }, { height: 2.44, newId });
  near(room('Hall').width, 2.3, 0.011);
  near(room('Kitchen').width, 2.89, 0.011);
  near(room('Living room').width, 3.68, 0.011);
});

test('a traced floor plan gets its edges from the picture, keeps its doors and columns, and comes out at its printed size', () => {
  // 1 unit is 1 pixel is 1 cm: two rooms side by side with a 12 cm wall between them, a column in a corner, glass on the right
  const [w, h] = [1000, 700];
  const lum = new Uint8Array(w * h).fill(250);
  const fill = (x0, y0, x1, y1, v) => { for (let y = y0; y < y1; y++) lum.fill(v, y * w + x0, y * w + x1); };
  fill(80, 80, 920, 620, 10);
  fill(100, 100, 500, 600, 250);
  fill(512, 100, 900, 600, 250);
  fill(100, 100, 160, 180, 10); // the column
  fill(500, 300, 512, 382, 250); // the doorway
  const raw = { storeys: [{ name: 'Flat', rooms: [{ name: 'Bedroom', rects: [[165, 104, 494, 183], [96, 176, 503, 596]] }, { name: 'Living room', rects: [[507, 95, 905, 606]] }], solids: [[94, 96, 163, 176]],
    doors: [{ between: ['Bedroom', 'Living room'], a: [506, 304], b: [505, 379], hinge: 'b', to: [450, 340], style: 'single' }, { between: ['Living room', 'outside'], a: [600, 610], b: [690, 610], hinge: 'a', to: [640, 560] }],
    windows: [{ room: 'Living room', a: [910, 200], b: [910, 500], full: true }], furniture: [{ model: 'bed', box: [250, 397, 402, 600], rot: 180 }, { model: 'no-such-piece', box: [0, 0, 50, 50] }] }], known: [{ a: [100, 300], b: [500, 300], cm: 400, from: 'printed' }] };
  const trace = snapTrace(readTrace(raw), { lum, w, h });
  const [bed, living] = trace.storeys[0].rooms;
  assert.deepEqual(living.rects[0], { x0: 512, y0: 100, x1: 900, y1: 600 });
  assert.ok(Math.abs(bed.rects[1].x0 - 100) <= 1 && Math.abs(bed.rects[1].x1 - 500) <= 1);
  assert.deepEqual(scaleOf(trace), { cm: 1, why: 'printed' });
  const storeys = stackTraced(toStoreys(trace, 1));
  const house = houseFrom({ storeys, sizes: 'plan' });
  const level = house.levels[0];
  const rooms = detectRooms(level.walls);
  assert.equal(rooms.length, 2, 'the column is no room and no wall of one');
  const size = (name) => { const m = level.roomMeta.find((q) => q.name === name); const r = rooms.find((q) => pointInPolygon(m.x, m.y, q.poly)); return [r.width, r.depth]; };
  for (const [got, want] of [[size('Bedroom'), [4, 5]], [size('Living room'), [3.88, 5]]]) got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 0.011, `${v} is ${want[i]} on the plan`));
  const between = level.doors.find((d) => Math.abs(d.width - 0.82) < 0.06 && level.walls.find((q) => q.id === d.wallId && Math.abs(q.x1 - q.x2) < 0.01));
  assert.deepEqual([between.hingeSide, between.swingDir], ['end', 1], 'it hangs and opens as it is drawn');
  assert.equal(level.walls.filter((q) => q.solid).length, 1);
  assert.equal(level.windows.length, 1);
  const spot = house.spot(storeys[0].furniture[0], 0);
  assert.ok(spot && storeys[0].furniture.length === 1);
});

test('a pasted list of room sizes is read and sets the rooms of the open home', () => {
  const text = 'Living room\n13 ft ,2 in x 16 ft\nPrimary Bedroom\n9 ft x 13 ft ,2 in\nBedroom\n10 ft x 9 ft ,1 in\nKitchen\n9 ft ,9 in x 10 ft';
  for (const t of [text, text.replace(/\n/g, ' ')]) {
    const r = readPasted(t);
    assert.ok(r.plain);
    assert.deepEqual(r.table.map((q) => q.name), ['Living room', 'Primary Bedroom', 'Bedroom', 'Kitchen']);
    near(r.table[0].a, 4.013, 0.002);
    near(r.table[3].b, 3.048, 0.002);
  }
  assert.deepEqual(readPasted("Main level\nBedroom 2\n9 x 10'\nSecond level\nBath\t5' x 8'").table.map((q) => [q.storey, q.name]), [['Main level', 'Bedroom 2'], ['Second level', 'Bath']]);
  assert.equal(readPasted('We like the living room and have 2 cats').table.length, 0);
  // Two rows of two rooms, drawn roughly
  const store = new Store();
  const wall = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, thickness: 0.12 });
  store.loadPlanData({ walls: [wall(0, 0, 7.5, 0), wall(7.5, 0, 7.5, 8), wall(7.5, 8, 0, 8), wall(0, 8, 0, 0), wall(0, 5, 7.5, 5), wall(4.2, 0, 4.2, 5), wall(4.2, 5, 4.2, 8)], doors: [], windows: [], furniture: [],
    roomMeta: [{ x: 2, y: 2, name: 'Living room' }, { x: 6, y: 2, name: 'Kitchen' }, { x: 2, y: 6.5, name: 'Bedroom 1' }, { x: 6, y: 6.5, name: 'Bedroom 2' }] });
  const { table } = readPasted(text);
  const rooms = detectRooms(store.state.walls);
  const named = rooms.map((r) => ({ r, name: store.state.roomMeta.find((m) => pointInPolygon(m.x, m.y, r.poly)).name, w: r.width, d: r.depth }));
  const rows = matchRows(named, table);
  assert.deepEqual(rows.map((j) => named[j].name), ['Living room', 'Bedroom 1', 'Bedroom 2', 'Kitchen']);
  const done = store.applySizes(table.map((t, i) => ({ room: named[rows[i]].r, name: t.name, a: t.a, b: t.b })));
  for (const i of [0, 1]) done.rooms[i].got.forEach((v, k) => near(v, done.rooms[i].want[k], 0.01, table[i].name));
  assert.equal(detectRooms(store.state.walls).length, 4);
  store.undo();
  near(detectRooms(store.state.walls)[0].width, rooms[0].width, 0.001);
});

test('pictures turn a home into an apartment, give its balcony their look and keep the size drawn in the plan', () => {
  const store = new Store();
  store.loadPlanData({ walls: [[0, 0, 6, 0], [6, 0, 6, 4], [6, 4, 0, 4], [0, 4, 0, 0]].map(([x1, y1, x2, y2], i) => ({ id: `w${i}`, x1, y1, x2, y2, thickness: 0.18, height: 2.5 })),
    doors: [{ id: 'd1', wallId: 'w1', t: 0.5, width: 1.8, style: 'patio', balcony: { width: 3.4, depth: 1.5, high: true } }, { id: 'd2', wallId: 'w3', t: 0.5, width: 0.9, style: 'single' }],
    windows: [{ id: 'n1', wallId: 'w2', t: 0.5, width: 2 }], furniture: [], roomMeta: [{ x: 3, y: 2, name: 'Living room' }], settings: { kind: 'apartment', floor: 5, views: [{ id: 'view_1', side: 'right', cut: true }] } });
  assert.equal(hasOutside(store.state), true);
  assert.equal(groundOf(store.state), 0);
  assert.match(placePrompt(store.floors(), { count: 2, views: 1 }), /outer door \(patio\) in Living room, right side, at x 600 y 200, 180 wide, with a balcony 340 wide and 150 deep/);
  const place = readPlace({ kind: 'apartment', floor: 5, balconies: [
    { room: 'living room', side: 'right', width: 600, depth: 300, rail: 'glass', railColor: '#222222', covered: true, screens: 'both', furniture: [{ model: 'chair', along: 90, out: 80, faces: 'in' }] },
    { room: 'Living room', side: 'front', width: 300, depth: 160, rail: 'nonsense' }, { room: 'Attic', side: 'back' }],
  views: [{ picture: 1, side: 'right', crop: [0, 0, 100, 60], horizon: 40, bars: [[20, 22], [30, 80]] }, { picture: 9 }],
  windows: [{ room: 'Living room', side: 'front', full: true }], sky: 'overcast', sides: { right: { land: 'towers', colors: ['#aabbcc', 'red'], hills: true }, left: { land: 'moon' } } }, 2);
  assert.deepEqual(place.views, [{ picture: 1, side: 'right', crop: [0, 0, 1, 0.6], bars: [[0.2, 0.22]], horizon: 0.4, fov: 0 }]);
  assert.deepEqual(place.scenery, { sky: 'overcast', sides: { right: { land: 'towers', colors: ['#aabbcc'], treeColors: [], hills: true } } });
  assert.deepEqual(joinPlaces([{ from: 0, place }, { from: 12, place }]).views.map((v) => v.picture), [1, 13]);
  const [l] = store.floors().map((q) => ({ ...q, doors: [...q.doors], windows: [...q.windows], furniture: [...q.furniture] }));
  let n = 0;
  assert.equal(applyWindows([l], place.windows), 1);
  assert.deepEqual([l.windows[0].sillHeight, l.windows[0].height], [0.05, 2.35]); // from the floor to the ceiling
  assert.deepEqual(applyBalconies([l], place.balconies, () => `new${n++}`, () => ({ model: 'metal-chair', width: 0.5, depth: 0.5 })), ['Living room', 'Living room']);
  const d = l.doors.find((q) => q.id === 'd1');
  assert.deepEqual([d.balcony.width, d.balcony.depth, d.balcony.rail, d.balcony.screens], [3.4, 1.5, 'glass', 'both']);
  const [chair] = l.furniture; // right of someone looking to the right of the plan is further down it
  assert.ok(Math.abs(chair.y - 2.9) < 0.01 && Math.abs(chair.x - 6.8) < 0.01 && Math.abs(chair.rotation - Math.PI / 2) < 0.01);
  assert.equal(l.windows.length, 0); // the window in front made way for a door
  assert.equal(l.doors.length, 3);
  assert.equal(kindFrom('Two bedroom condo with balcony'), 'apartment');
  assert.equal(kindFrom('Detached house'), 'house');
  assert.equal(kindFrom('Bright rooms'), null);
  const again = new Store();
  again.loadPlanData(JSON.parse(store.exportProjectJSON()));
  assert.deepEqual([again.state.settings.kind, again.state.settings.floor, again.state.settings.views.length], ['apartment', 5, 1]);
  const old = JSON.parse(store.exportProjectJSON());
  delete old.settings.kind;
  again.loadPlanData(old); // saved before homes had a kind
  assert.equal(again.state.settings.kind, 'apartment');
  again.loadPlanData({ walls: [], doors: [], windows: [], furniture: [] });
  assert.equal(again.state.settings.views.length, 0);
});
