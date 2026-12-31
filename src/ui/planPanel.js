/** Plan tab: samples, floor plan picture with wall detection, room photos and building finishes. */
import { detectWallsFromImage } from '../cv/wallDetector.js';
import { analyzeRoomPhotos, resizeImageToDataUrl } from '../cv/photoAnalyzer.js';
import { SAMPLE_PLANS } from '../data/samplePlans.js';
import { FLOORS } from '../scene/materials.js';
import { defaultFactor, fmt, parseLength } from '../utils/units.js';
import { $, field, h, loadImage, readFile, select, toast } from './dom.js';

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

  async function loadPlan(file) {
    if (!file?.type.startsWith('image/')) { toast('Choose a picture of the plan: PNG, JPG, WebP or SVG.'); return; }
    const url = await readFile(file);
    const image = await loadImage(url);
    s().settings.pixelsPerMeter = Math.max(20, Math.round(Math.max(image.width, image.height) / 12)); // about 12 m wide until calibrated
    s().blueprint = { image, url, name: file.name, widthPx: image.width, heightPx: image.height, opacity: 0.55, visible: true };
    app.setMode('2d');
    detect();
    app.fitPlan();
  }

  function detect() {
    const { blueprint, cv, settings } = s();
    const r = detectWallsFromImage(blueprint.image, { threshold: cv.threshold, pixelsPerMeter: settings.pixelsPerMeter, minWallMeters: cv.minWallMeters, mergeGapMeters: cv.mergeGapMeters, defaultWallHeight: settings.wallHeight, defaultWallThickness: settings.wallThickness });
    store.loadPlanData({ walls: r.walls, doors: r.doors || [], windows: [] }, { keepBlueprint: true });
    if (r.walls.length) { toast(`Found ${r.walls.length} walls. Now set the scale: click both ends of a length you know.`, 7000); app.setTool('calibrate'); } else toast('No walls found. Raise the wall darkness, or trace them with the Wall tool.', 5000);
  }

  function render() {
    const { settings: st, blueprint: bp, cv, roomPhotos: rp } = s();
    const setting = (patch) => { store.pushHistory(); Object.assign(st, patch); store.emit('geometry'); };
    root.replaceChildren(...[
      h('section', { class: 'sec' }, h('h3', {}, 'Start from'),
        h('div', { class: 'actions' }, pick('Upload a floor plan', (f) => loadPlan(f[0]), false, 'primary'), btn('Empty room', () => app.newRoom())),
        field('Sample homes', h('select', { onchange: (e) => { const p = SAMPLE_PLANS[e.target.value]; if (p) app.loadPlan(p); } }, h('option', { value: '' }, 'Choose…'), Object.entries(SAMPLE_PLANS).map(([k, p]) => h('option', { value: k }, p.label))))),
      bp.image && h('section', { class: 'sec' }, h('h3', {}, 'Plan picture'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: bp.visible, onchange: (e) => { bp.visible = e.target.checked; app.drawPlan(); } }), `Show ${bp.name}`),
        slider('Picture strength', 10, 100, 1, Math.round(bp.opacity * 100), (v) => `${v}%`, (v) => { bp.opacity = v / 100; app.drawPlan(); }),
        slider('Wall darkness', 40, 230, 1, cv.threshold, String, (v) => { cv.threshold = v; }),
        slider('Shortest wall', 0.25, 2, 0.05, cv.minWallMeters, (v) => fmt(v, st.units), (v) => { cv.minWallMeters = v; }),
        h('div', { class: 'actions' }, btn('Find walls again', detect), btn('Set scale', () => { app.setMode('2d'); app.setTool('calibrate'); }))),
      h('section', { class: 'sec' }, h('h3', {}, 'Building'),
        field('Wall height', h('input', { type: 'text', value: fmt(st.wallHeight, st.units), onchange: (e) => {
          const v = parseLength(e.target.value, defaultFactor(st.units));
          if (!(v >= 1.8 && v <= 6)) { toast(`Wall height can be ${fmt(1.8, st.units)} to ${fmt(6, st.units)}.`); render(); return; }
          store.pushHistory();
          st.wallHeight = v;
          for (const w of s().walls) w.height = v;
          store.emit('geometry');
        } })),
        field('Wall finish', select({ plaster: 'Matte plaster', 'warm-stone': 'Warm stone', concrete: 'Concrete', brick: 'Brick' }, st.wallStyle, (v) => setting({ wallStyle: v, wallColor: null }))),
        field('Floor finish', select(Object.fromEntries(Object.entries(FLOORS).map(([k, f]) => [k, f.label])), st.floorStyle, (v) => setting({ floorStyle: v, floorColor: null }))),
        h('div', { class: 'duo' },
          field('Wall colour', h('input', { type: 'color', value: st.wallColor || '#f6f4ef', onchange: (e) => setting({ wallColor: e.target.value }) })),
          field('Floor colour', h('input', { type: 'color', value: st.floorColor || FLOORS[st.floorStyle]?.color || '#cda57a', onchange: (e) => setting({ floorColor: e.target.value }) }))),
        (st.wallColor || st.floorColor) && btn('Reset colours', () => setting({ wallColor: null, floorColor: null }), 'small'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.showCeiling, onchange: (e) => setting({ showCeiling: e.target.checked }) }), 'Ceiling when walking')),
      h('section', { class: 'sec' }, h('h3', {}, 'Your own rooms'),
        h('p', { class: 'note' }, 'Photos of your rooms set the wall, floor and light tones. They stay in this browser.'),
        rp.thumbs.length ? h('div', { class: 'photo-strip' }, rp.thumbs.map((t) => h('img', { src: t, alt: 'Room photo' }))) : null,
        h('div', { class: 'actions' }, pick('Room photos', async (files) => {
          const imgs = await Promise.all(files.slice(0, 8).map(async (f) => loadImage(await readFile(f))));
          const x = analyzeRoomPhotos(imgs);
          if (!x) return;
          const { wallColor, floorColor, ceilingColor, wallTextureUrl, floorTextureUrl, floorRoughness, lightWarmth, lightBrightness } = x;
          Object.assign(rp, { enabled: true, wallColor, floorColor, ceilingColor, wallTextureUrl, floorTextureUrl, floorRoughness, lightWarmth, lightBrightness, thumbs: imgs.slice(0, 5).map((i) => resizeImageToDataUrl(i, 120, 0.72)) });
          store.emit('geometry');
          toast('Matched walls, floor and light to your photos');
        }, true), pick('Window view', async (f) => { rp.exteriorViewUrl = resizeImageToDataUrl(await loadImage(await readFile(f[0])), 1280, 0.84); store.emit('geometry'); toast('Your view shows through the windows when you walk'); }),
        (rp.enabled || rp.exteriorViewUrl) && btn('Remove photos', () => { Object.assign(rp, { enabled: false, wallColor: null, floorColor: null, ceilingColor: null, wallTextureUrl: null, floorTextureUrl: null, exteriorViewUrl: null, thumbs: [] }); store.emit('geometry'); })),
        rp.enabled && h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: rp.useTextures, onchange: (e) => { rp.useTextures = e.target.checked; store.emit('geometry'); } }), 'Use surfaces from the photos')),
      h('section', { class: 'sec' }, h('div', { class: 'actions' }, btn('Clear everything', () => { store.clearWalls(); toast('Cleared. Undo brings it back.'); }, 'danger'))),
    ].filter(Boolean));
  }
  return { render, loadPlan };
}
