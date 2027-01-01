/** Plan tab: samples, floor plan picture with wall detection, room photos and building finishes. */
import { readPlan } from '../cv/planReader.js';
import { nameRooms } from '../cv/planLabels.js';
import { analyzeRoomPhotos, resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { SAMPLE_PLANS } from '../data/samplePlans.js';
import { quality } from '../utils/quality.js';
import { SLAB } from '../furniture/stairs.js';
import { FLOORS } from '../scene/materials.js';
import { defaultFactor, fmt, parseLength } from '../utils/units.js';
import { during, track } from './progress.js';
import { hasOutside } from '../scene/outside.js';
import { $, field, h, loadImage, readFile, select, toast, unitSwitch } from './dom.js';

export function initPlanPanel(store, app) {
  const root = $('tab-plan');
  const s = () => store.state;
  const btn = (text, onclick, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, onclick }, text);
  const pick = (text, onfile, multiple = false, cls = '') => h('label', { class: `btn ${cls}` }, text, h('input', { type: 'file', accept: 'image/*', multiple, class: 'sr', onchange: async (e) => {
    const files = [...e.target.files].filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (files.length) { try { await onfile(files); } catch (err) { console.error(err); toast(err.message || 'That picture could not be read.'); } }
  } }));
  const slider = (label, min, max, step, value, show, oninput) => {
    const out = h('output', {}, show(value));
    return h('label', { class: 'field' }, h('span', { class: 'row' }, label, out), h('input', { type: 'range', min, max, step, value, oninput: (e) => { out.textContent = show(+e.target.value); oninput(+e.target.value); } }));
  };

  /** The walls of a plan picture by their darkness alone, as a new home. Resolves to false when the open one is kept. */
  async function tracePlain(image, url) {
    if (!(await app.leave())) return false;
    s().settings.pixelsPerMeter = Math.max(20, Math.round(Math.max(image.width, image.height) / 12)); // about 12 m wide until calibrated
    s().blueprint = { image, url, name: 'the floor plan', widthPx: image.width, heightPx: image.height, opacity: 0.55, visible: true };
    app.setMode('2d');
    app.drawPlan();
    await during('Finding walls, doors and rooms', () => detect(true, true));
    app.fitPlan();
    return true;
  }

  let reading = 0;
  /** `auto` tries several darkness levels; afterwards the slider decides. */
  function detect(auto = false, whole = false) {
    const { blueprint, cv, settings } = s();
    const r = readPlan(blueprint.image, { threshold: cv.threshold, auto, fixedScale: Boolean(blueprint.measured), pixelsPerMeter: settings.pixelsPerMeter, minWallMeters: cv.minWallMeters, mergeGapMeters: cv.mergeGapMeters, defaultWallHeight: settings.wallHeight, defaultWallThickness: settings.wallThickness });
    settings.pixelsPerMeter = r.pixelsPerMeter;
    const big = r.rooms[0];
    store.loadPlanData({ walls: r.walls, doors: r.doors, windows: r.windows, ...(big ? { spawn: { ...big.center, angle: big.width >= big.depth ? 0 : Math.PI / 2 } } : {}) }, { keepBlueprint: true, whole });
    if (!r.walls.length) { toast('No walls found. Raise the wall darkness, or trace them with the Wall tool.', 5000); return; }
    const n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
    app.setTool('select');
    toast(`Found ${n(r.rooms.length, 'room')}, ${n(r.doors.length, 'door')} and ${n(r.windows.length, 'window')}.${r.added ? ` ${n(r.added, 'door')} added where a room had no way in.` : ''} ${blueprint.measured ? 'Fix anything with the Door, Window and Wall tools.' : 'Use Scale to measure one length you know, so sizes are exact.'}`, 9000);
    if (!blueprint.measured) labels(++reading);
  }

  /** Room names and printed sizes, read by Claude where the page can reach it. */
  async function labels(turn) {
    const { blueprint } = s();
    const t = track('Reading room names and sizes');
    t.step('Reading room names and sizes', 0.95, 25);
    try {
      const got = await nameRooms(blueprint.image, s());
      if (!got || turn !== reading || s().blueprint !== blueprint) return;
      for (const m of got.names) store.state.roomMeta.push(m);
      if (got.factor && !blueprint.measured) { blueprint.measured = true; store.rescaleAll(got.factor); app.fitPlan(); } else store.emit('geometry');
      toast(got.factor ? 'Room names and the printed sizes are read, and the scale is set from them.' : 'Room names are read from the plan.', 5000);
    } catch (e) { console.warn('Labels were not read:', e.message); } finally { t.done(); }
  }

  function floorsSection() {
    const floors = store.floors();
    const { level } = s();
    const many = floors.length > 1;
    return h('section', { class: 'sec' }, h('h3', {}, 'Storeys'),
      many && h('div', { class: 'floor-row' }, h('input', { type: 'text', 'aria-label': 'Name of this storey', value: floors[level].name, onchange: (e) => { const v = e.target.value.trim().slice(0, 40); if (v) { s().levels[level].name = v; store.emit('level'); } } }),
        btn('Remove', () => { app.removeFloor(); }, 'small')),
      h('p', { class: 'note' }, many ? 'This is the storey in view. Stairs join it to the one above.' : 'Add a storey with the same outer walls and stairs to reach it.'),
      h('div', { class: 'actions' }, btn('Add storey above', () => app.addFloor('above')), btn('Add storey below', () => app.addFloor('below'))));
  }

  function render() {
    const { settings: st, blueprint: bp, cv, roomPhotos: rp } = s();
    const setting = (patch) => { store.pushHistory(); Object.assign(st, patch); store.emit('geometry'); };
    const size = (label, value, lo, hi, set) => field(label, h('input', { type: 'text', value: fmt(value, st.units), onchange: (e) => {
      const v = parseLength(e.target.value, defaultFactor(st.units));
      if (!(v >= lo && v <= hi)) { toast(`This can be ${fmt(lo, st.units)} to ${fmt(hi, st.units)}.`); render(); return; }
      set(v);
    } }));
    // Spread along the house, on one slope and the other in turn
    const skylightsFor = (n, ridge) => {
      const pts = store.floors().at(-1).walls.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]]).map((p) => (ridge === 'y' ? [p[1], p[0]] : p));
      const span = (k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))];
      const [[a0, a1], [b0, b1]] = [span(0), span(1)];
      return Array.from({ length: n }, (_, i) => { const p = [a0 + ((a1 - a0) * (i + 0.5)) / n, i % 2 ? b1 - 1.1 : b0 + 1.1]; return ridge === 'y' ? { x: p[1], y: p[0] } : { x: p[0], y: p[1] }; });
    };
    root.replaceChildren(...[
      h('section', { class: 'sec' }, h('h3', {}, 'My houses'), h('p', { class: 'note' }, 'Save this home under a name, and open the ones you saved.'), h('div', { class: 'actions' }, btn('New project', () => app.newProject(), 'primary'), btn('Save or open a house', () => app.myHouses()))),
      h('section', { class: 'sec' }, h('h3', {}, 'Start a new home from'),
        h('div', { class: 'actions' }, btn('A link, floor plans and photos', () => app.house()), btn('Build room by room', () => app.buildUp()), btn('Use room photos', () => app.roomPhotos()), btn('Empty room', () => app.newRoom())),
        field('Sample homes', h('select', { onchange: async (e) => { const p = SAMPLE_PLANS[e.target.value]; e.target.value = ''; if (p && await app.leave()) { app.loadPlan(p); app.settled(); } } }, h('option', { value: '' }, 'Choose…'), Object.entries(SAMPLE_PLANS).map(([k, p]) => h('option', { value: k }, p.label))))),
      bp.image && h('section', { class: 'sec' }, h('h3', {}, 'Plan picture'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: bp.visible, onchange: (e) => { bp.visible = e.target.checked; app.drawPlan(); } }), `Show ${bp.name}`),
        slider('Picture strength', 10, 100, 1, Math.round(bp.opacity * 100), (v) => `${v}%`, (v) => { bp.opacity = v / 100; app.drawPlan(); }),
        slider('Wall darkness', 40, 230, 1, cv.threshold, String, (v) => { cv.threshold = v; }),
        slider('Shortest wall', 0.25, 2, 0.05, cv.minWallMeters, (v) => fmt(v, st.units), (v) => { cv.minWallMeters = v; }),
        h('div', { class: 'actions' }, btn('Find walls again', async () => { const many = s().levels.length > 1; if ((many || s().furniture.length) && (await app.choose(many ? `Replace the ${s().levels[s().level].name}?` : 'Replace this floor?', 'Its walls, doors and furniture are replaced by what is found on the picture.', [['', 'Cancel'], ['yes', 'Replace it', 'danger']])) !== 'yes') return; during('Finding walls, doors and rooms', () => detect(false)); }), btn('Set scale', () => { app.setMode('2d'); app.setTool('calibrate'); }))),
      floorsSection(),
      h('section', { class: 'sec' }, h('h3', {}, 'Building'),
        h('div', { class: 'sec-head' }, h('span', { class: 'note' }, 'Measurements in'), unitSwitch(st.units, app.setUnits)),
        btn('Paste room sizes', () => app.pasteSizes()),
        field('Wall height', h('input', { type: 'text', value: fmt(app.height(), st.units), onchange: (e) => {
          const v = parseLength(e.target.value, defaultFactor(st.units));
          if (!(v >= 1.8 && v <= 6)) { toast(`Wall height can be ${fmt(1.8, st.units)} to ${fmt(6, st.units)}.`); render(); return; }
          store.pushHistory();
          st.wallHeight = v;
          for (const w of s().walls) w.height = v;
          for (const f of s().furniture) if (f.model === 'stairs') f.height = v + SLAB;
          store.emit('geometry');
        } })),
        field('Wall finish', select({ plaster: 'Matte plaster', 'warm-stone': 'Warm stone', concrete: 'Concrete', brick: 'Brick' }, st.wallStyle, (v) => setting({ wallStyle: v, wallColor: null }))),
        field('Floor finish', select(Object.fromEntries(Object.entries(FLOORS).map(([k, f]) => [k, f.label])), st.floorStyle, (v) => setting({ floorStyle: v, floorColor: null }))),
        h('div', { class: 'duo' },
          field('Wall colour', h('input', { type: 'color', value: st.wallColor || '#f6f4ef', onchange: (e) => setting({ wallColor: e.target.value }) })),
          field('Floor colour', h('input', { type: 'color', value: st.floorColor || FLOORS[st.floorStyle]?.color || '#cda57a', onchange: (e) => setting({ floorColor: e.target.value }) }))),
        (st.wallColor || st.floorColor) && btn('Reset colours', () => setting({ wallColor: null, floorColor: null }), 'small'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.showCeiling, onchange: (e) => setting({ showCeiling: e.target.checked }) }), 'Ceiling when walking'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: hasOutside(s()), onchange: (e) => setting({ outside: e.target.checked }) }), 'Show the outside, with a garden'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(s().settings.crown), onchange: (e) => setting({ crown: e.target.checked }) }), 'Crown moulding'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(s().settings.recessed), onchange: (e) => setting({ recessed: e.target.checked }) }), 'Recessed ceiling lights')),
      h('section', { class: 'sec' }, h('h3', {}, 'Roof and entrance'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(st.attic), onchange: (e) => setting({ attic: e.target.checked ? { knee: 1.2, angle: 35, ridge: 'x', skylights: [] } : null }) }), 'Sloped ceilings on the top storey'),
        st.attic && h('div', { class: 'duo' }, size('Low wall', st.attic.knee, 0.3, 2.4, (v) => setting({ attic: { ...st.attic, knee: v } })),
          field('Slope in degrees', h('input', { type: 'number', min: 15, max: 60, value: st.attic.angle, onchange: (e) => setting({ attic: { ...st.attic, angle: Math.max(15, Math.min(60, +e.target.value || 35)) } }) }))),
        st.attic && h('div', { class: 'duo' }, field('Low walls', select({ x: 'Front and back', y: 'Left and right' }, st.attic.ridge, (v) => setting({ attic: { ...st.attic, ridge: v, skylights: [] } }))),
          field('Skylights', select({ 0: 'None', 1: '1', 2: '2', 3: '3', 4: '4' }, String(st.attic.skylights?.length || 0), (v) => setting({ attic: { ...st.attic, skylights: skylightsFor(+v, st.attic.ridge) } })))),
        st.attic && h('p', { class: 'note' }, 'A window taller than its low wall gets a dormer.'),
        size('Ground floor above the garden', st.raise || 0, 0, 3, (v) => setting({ raise: v })),
        h('p', { class: 'note' }, 'Steps lead up to a raised door, and a garage door in the basement gets a drive. For a balcony or a terrace, select a door in an outer wall.')),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('h3', {}, 'Quality'),
        h('div', { class: 'seg mini', role: 'group', 'aria-label': 'Quality' }, [['Auto', false], ['Best', true]].map(([t, v]) => h('button', { type: 'button', 'aria-pressed': String(quality.best === v), onclick: () => app.setQuality(v) }, t)))),
        h('p', { class: 'note' }, quality.best ? 'Full detail everywhere. Moving can be less smooth and the light takes longer. Kept for this device.' : 'Adjusts to this device so it stays smooth. Choose Best for full detail, however long it takes.')),
      h('section', { class: 'sec' }, h('h3', {}, 'Match your colours'),
        h('p', { class: 'note' }, 'Photos of your rooms set the wall, floor and light tones. They stay in this browser.'),
        rp.thumbs.length ? h('div', { class: 'photo-strip' }, rp.thumbs.map((t) => h('img', { src: t, alt: 'Room photo' }))) : null,
        h('div', { class: 'actions' }, pick('Photos for colours', async (files) => {
          const imgs = await Promise.all(files.slice(0, 8).map(async (f) => loadImage(await readFile(f))));
          const x = analyzeRoomPhotos(imgs);
          if (!x) return;
          const { wallColor, floorColor, ceilingColor, wallTextureUrl, floorTextureUrl, floorRoughness, lightWarmth, lightBrightness } = x;
          Object.assign(rp, { enabled: true, wallColor, floorColor, ceilingColor, wallTextureUrl, floorTextureUrl, floorRoughness, lightWarmth, lightBrightness, thumbs: imgs.slice(0, 5).map((i) => resizeImageToDataUrl(i, 120, 0.72)) });
          store.emit('geometry');
          toast('Matched walls, floor and light to your photos');
        }, true), pick('Window view', async (f) => { rp.exteriorViewUrl = resizeImageToDataUrl(await loadImage(await readFile(f[0])), 2560, 0.88); store.emit('geometry'); toast('Your view shows through the windows when you walk'); }),
        (rp.enabled || rp.exteriorViewUrl) && btn('Remove photos', () => { Object.assign(rp, { enabled: false, wallColor: null, floorColor: null, ceilingColor: null, wallTextureUrl: null, floorTextureUrl: null, exteriorViewUrl: null, thumbs: [] }); store.emit('geometry'); })),
        rp.enabled && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: rp.useTextures, onchange: (e) => { rp.useTextures = e.target.checked; store.emit('geometry'); } }), 'Use surfaces from the photos')),
      h('section', { class: 'sec' }, h('div', { class: 'actions' }, btn('Clear everything', () => { store.clearWalls(); toast('Cleared. Undo brings it back.'); }, 'danger'))),
    ].filter(Boolean));
  }
  return { render, tracePlain };
}
