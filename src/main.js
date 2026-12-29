import './style.css';
import { store } from './state/store.js';
import { detectWallsFromImage } from './cv/wallDetector.js';
import { analyzeRoomPhotos, resizeImageToDataUrl } from './cv/photoAnalyzer.js';
import { FURNITURE_PRESETS, parseDimensionsText, sampleProductPhoto } from './utils/dimensionParser.js';
import { BlueprintEditor } from './editor/blueprintEditor.js';
import { Walkthrough3D } from './scene/walkthrough3D.js';
import { exportGLB, exportOBJ, exportBlenderPython, downloadBlob } from './export/exporters.js';
import { SAMPLE_PLANS } from './data/samplePlans.js';

// DOM references
const view2D = document.getElementById('view-2d');
const view3D = document.getElementById('view-3d');
const btnMode2D = document.getElementById('btn-mode-2d');
const btnMode3D = document.getElementById('btn-mode-3d');
const blueprintCanvas = document.getElementById('blueprint-canvas');
const canvasStage2D = document.getElementById('canvas-stage-2d');
const dropOverlay = document.getElementById('drop-overlay');
const editorHint = document.getElementById('editor-hint');

const btnUploadPlan = document.getElementById('btn-upload-plan');
const inputPlanFile = document.getElementById('input-plan-file');
const inputJsonFile = document.getElementById('input-json-file');
const selectSample = document.getElementById('select-sample');
const blueprintControls = document.getElementById('blueprint-controls');
const blueprintFilename = document.getElementById('blueprint-filename');
const chkBpVisible = document.getElementById('chk-bp-visible');
const rngBpOpacity = document.getElementById('rng-bp-opacity');
const valBpOpacity = document.getElementById('val-bp-opacity');
const rngCvThreshold = document.getElementById('rng-cv-threshold');
const valCvThreshold = document.getElementById('val-cv-threshold');
const rngCvMinLen = document.getElementById('rng-cv-minlen');
const valCvMinLen = document.getElementById('val-cv-minlen');
const btnAutoDetect = document.getElementById('btn-auto-detect');
const btnClearWalls = document.getElementById('btn-clear-walls');

const selectionTitle = document.getElementById('selection-title');
const selectionBody = document.getElementById('selection-body');
const btnDeleteSelected = document.getElementById('btn-delete-selected');

const planStats = document.getElementById('plan-stats');
const rngWallHeight = document.getElementById('rng-wall-height');
const valWallHeight = document.getElementById('val-wall-height');
const selectWallStyle = document.getElementById('select-wall-style');
const selectFloorStyle = document.getElementById('select-floor-style');
const chkCeiling = document.getElementById('chk-ceiling');

const viewport3D = document.getElementById('viewport-3d');
const btnCamWalk = document.getElementById('btn-cam-walk');
const btnCamOrbit = document.getElementById('btn-cam-orbit');
const btnResetSpawn = document.getElementById('btn-reset-spawn');
const crosshair = document.getElementById('crosshair');
const doorPrompt = document.getElementById('door-prompt');
const doorPromptKey = document.getElementById('door-prompt-key');
const doorPromptText = document.getElementById('door-prompt-text');
const walkOverlay = document.getElementById('walk-overlay');
const btnEnterWalk = document.getElementById('btn-enter-walk');
const mobileJoystick = document.getElementById('mobile-joystick');
const joystickBase = document.getElementById('joystick-base');
const joystickKnob = document.getElementById('joystick-knob');
const mobileWalkHint = document.getElementById('mobile-walk-hint');
const btnToggleTools = document.getElementById('btn-toggle-tools');
const btnCloseTools = document.getElementById('btn-close-tools');
const btnToggleInspector = document.getElementById('btn-toggle-inspector');
const btnCloseInspector = document.getElementById('btn-close-inspector');
const toolRailEl = document.getElementById('tool-rail');
const inspectorEl = document.getElementById('inspector-panel');

const exportDropdown = document.getElementById('export-dropdown');
const btnExportMenu = document.getElementById('btn-export-menu');
const toastEl = document.getElementById('toast');

let touchDetected = false;
window.addEventListener(
  'touchstart',
  () => {
    if (!touchDetected) {
      touchDetected = true;
      if (store.state.mode === '3d') update3DOverlayState();
    }
  },
  { passive: true }
);

function isMobileMode() {
  return (
    touchDetected ||
    window.matchMedia('(pointer: coarse)').matches ||
    window.innerWidth <= 768
  );
}

function isNarrowScreen() {
  return window.innerWidth <= 768;
}

// Collapsible Sidebars (both start closed on mobile for a clean, uncluttered canvas)
let toolsOpen = !isNarrowScreen();
let inspectorOpen = !isNarrowScreen();

function syncSidebars(resizeCanvas = true) {
  const narrow = isNarrowScreen();
  if (narrow) {
    toolRailEl.classList.toggle('mobile-open', toolsOpen);
    toolRailEl.classList.remove('collapsed');
    inspectorEl.classList.toggle('mobile-open', inspectorOpen);
    inspectorEl.classList.remove('collapsed');
  } else {
    toolRailEl.classList.remove('mobile-open');
    toolRailEl.classList.toggle('collapsed', !toolsOpen);
    inspectorEl.classList.remove('mobile-open');
    inspectorEl.classList.toggle('collapsed', !inspectorOpen);
  }
  btnToggleTools.classList.toggle('visible', !toolsOpen);
  btnToggleInspector.classList.toggle('visible', !inspectorOpen);
  if (resizeCanvas && store.state.mode === '2d' && typeof editor2D !== 'undefined') {
    editor2D.resize();
  }
}

let toastTimer = null;
function showToast(msg, duration = 3200) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), duration);
}

function parseLengthToMeters(raw) {
  if (!raw || typeof raw !== 'string') return NaN;
  const s = raw.trim().toLowerCase();
  if (!s) return NaN;
  // Feet & inches format: 15' 1", 15'1, 15 ft 1 in
  const ftIn = s.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)?)?$/);
  if (ftIn) {
    const feet = parseFloat(ftIn[1]) || 0;
    const inches = parseFloat(ftIn[2]) || 0;
    return feet * 0.3048 + inches * 0.0254;
  }
  const num = parseFloat(s);
  if (!Number.isFinite(num)) return NaN;
  if (/\bmm\b/.test(s)) return num * 0.001;
  if (/\bcm\b/.test(s)) return num * 0.01;
  if (/"|\bin\b|\binch/.test(s)) return num * 0.0254;
  return num;
}

// Initialize 2D Blueprint Editor
const editor2D = new BlueprintEditor(blueprintCanvas, store, {
  onStatusChange: (msg) => {
    editorHint.textContent = msg;
  },
  onCalibrateComplete: (measuredMeters) => {
    const input = window.prompt(
      `Measured segment is currently ${measuredMeters.toFixed(2)} m.\nEnter the real-world length (e.g. 4.6 m, 15' 1", or 460 cm):`,
      measuredMeters.toFixed(2)
    );
    const target = parseLengthToMeters(input);
    if (Number.isFinite(target) && target > 0.1 && target < 200) {
      const factor = target / measuredMeters;
      store.rescaleAll(factor);
      editor2D.fitToContent();
      showToast(`Scale calibrated (${target.toFixed(2)} m)`);
    }
    setTool('select');
  },
});

// Initialize 3D Walkthrough Engine
const viewer3D = new Walkthrough3D(viewport3D, store, {
  onPointerLockChange: () => {
    update3DOverlayState();
  },
  onDoorPrompt: (info) => {
    if (!info || store.state.cameraMode3D !== 'walk') {
      doorPrompt.classList.add('hidden');
      return;
    }
    if (!isMobileMode() && !viewer3D.isLocked) {
      doorPrompt.classList.add('hidden');
      return;
    }
    doorPromptKey.textContent = isMobileMode() ? 'Tap' : 'E';
    doorPromptText.textContent = info.isOpen ? 'Close Door' : 'Open Door';
    doorPrompt.classList.remove('hidden');
  },
});

// Mode Switching (2D <-> 3D)
function setMode(mode) {
  store.state.mode = mode;
  btnMode2D.classList.toggle('active', mode === '2d');
  btnMode3D.classList.toggle('active', mode === '3d');
  view2D.classList.toggle('active', mode === '2d');
  view3D.classList.toggle('active', mode === '3d');

  if (mode === '3d') {
    if (isNarrowScreen()) {
      toolsOpen = false;
      inspectorOpen = false;
      syncSidebars(false);
    }
    if (store.state.walls.length === 0) {
      showToast('Add some walls first (or upload a floor plan) to walk through in 3D.');
    }
    viewer3D.rebuildHouse();
    viewer3D.start();
    update3DOverlayState();
  } else {
    viewer3D.stop();
    resetJoystickVisual();
    editor2D.resize();
    editor2D.render();
    renderMeasurementPill();
  }
}

function update3DOverlayState() {
  const isWalk = store.state.cameraMode3D === 'walk';
  const mobile = isMobileMode();
  btnCamWalk.classList.toggle('active', isWalk);
  btnCamOrbit.classList.toggle('active', !isWalk);

  // Mobile/touch skips desktop Pointer Lock modal and shows virtual joystick instead
  walkOverlay.classList.toggle('hidden', !isWalk || mobile || viewer3D.isLocked);
  crosshair.classList.toggle('hidden', !isWalk || (!mobile && !viewer3D.isLocked));
  mobileJoystick.classList.toggle('hidden', !isWalk || !mobile);
  mobileWalkHint.classList.toggle('hidden', !isWalk || !mobile);

  if (!isWalk || (!mobile && !viewer3D.isLocked)) {
    doorPrompt.classList.add('hidden');
  }
  if (typeof renderMeasurementPill === 'function') {
    renderMeasurementPill();
  }
}

window.addEventListener('resize', () => {
  syncSidebars(false);
  if (store.state.mode === '3d') update3DOverlayState();
});

btnMode2D.addEventListener('click', () => setMode('2d'));
btnMode3D.addEventListener('click', () => setMode('3d'));

btnToggleTools.addEventListener('click', (e) => {
  e.stopPropagation();
  toolsOpen = true;
  if (isNarrowScreen()) inspectorOpen = false;
  syncSidebars(true);
});

btnCloseTools.addEventListener('click', (e) => {
  e.stopPropagation();
  toolsOpen = false;
  syncSidebars(true);
});

btnToggleInspector.addEventListener('click', (e) => {
  e.stopPropagation();
  inspectorOpen = true;
  if (isNarrowScreen()) toolsOpen = false;
  syncSidebars(true);
});

btnCloseInspector.addEventListener('click', (e) => {
  e.stopPropagation();
  inspectorOpen = false;
  syncSidebars(true);
});

blueprintCanvas.addEventListener(
  'touchstart',
  () => {
    if (isNarrowScreen() && (toolsOpen || inspectorOpen)) {
      toolsOpen = false;
      inspectorOpen = false;
      syncSidebars(false);
    }
  },
  { passive: true }
);

syncSidebars(false);

btnCamWalk.addEventListener('click', () => {
  store.state.cameraMode3D = 'walk';
  viewer3D.applyCameraMode('walk', false);
  update3DOverlayState();
});

btnCamOrbit.addEventListener('click', () => {
  store.state.cameraMode3D = 'orbit';
  viewer3D.applyCameraMode('orbit', false);
  resetJoystickVisual();
  update3DOverlayState();
});

btnResetSpawn.addEventListener('click', () => {
  viewer3D.resetToSpawn();
  showToast('Returned to spawn point');
});

btnEnterWalk.addEventListener('click', () => {
  viewer3D.requestPointerLock();
});

// Tappable door prompt (mobile & desktop)
doorPrompt.addEventListener('click', (e) => {
  e.stopPropagation();
  viewer3D.interactFocusedDoor();
});
doorPrompt.addEventListener(
  'touchend',
  (e) => {
    e.preventDefault();
    e.stopPropagation();
    viewer3D.interactFocusedDoor();
  },
  { passive: false }
);

viewport3D.addEventListener('click', () => {
  if (
    !isMobileMode() &&
    store.state.mode === '3d' &&
    store.state.cameraMode3D === 'walk' &&
    !viewer3D.isLocked
  ) {
    viewer3D.requestPointerLock();
  }
});

// Mobile Virtual Joystick (multi-touch safe + mouse fallback)
let joyTouchId = null;
let joyMouseActive = false;
const JOY_MAX_RADIUS = 34;

function updateJoystickFromClient(clientX, clientY) {
  const rect = joystickBase.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > JOY_MAX_RADIUS) {
    dx = (dx / dist) * JOY_MAX_RADIUS;
    dy = (dy / dist) * JOY_MAX_RADIUS;
  }
  joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  // Screen Y down = backward, screen Y up = forward
  viewer3D.setJoystickInput(dx / JOY_MAX_RADIUS, -dy / JOY_MAX_RADIUS);
}

function resetJoystickVisual() {
  joyTouchId = null;
  joyMouseActive = false;
  joystickKnob.classList.remove('dragging');
  joystickKnob.style.transform = 'translate(0px, 0px)';
  viewer3D.setJoystickInput(0, 0);
}

joystickBase.addEventListener(
  'touchstart',
  (e) => {
    if (joyTouchId !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    joyTouchId = t.identifier;
    joystickKnob.classList.add('dragging');
    updateJoystickFromClient(t.clientX, t.clientY);
    e.preventDefault();
    e.stopPropagation();
  },
  { passive: false }
);

window.addEventListener(
  'touchmove',
  (e) => {
    if (joyTouchId === null) return;
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) {
        updateJoystickFromClient(t.clientX, t.clientY);
        e.preventDefault();
        break;
      }
    }
  },
  { passive: false }
);

const endJoyTouch = (e) => {
  if (joyTouchId === null) return;
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) {
      resetJoystickVisual();
      break;
    }
  }
};
window.addEventListener('touchend', endJoyTouch, { passive: true });
window.addEventListener('touchcancel', endJoyTouch, { passive: true });

// Mouse fallback for testing joystick on narrow desktop viewports
joystickBase.addEventListener('mousedown', (e) => {
  e.preventDefault();
  e.stopPropagation();
  joyMouseActive = true;
  joystickKnob.classList.add('dragging');
  updateJoystickFromClient(e.clientX, e.clientY);
});
window.addEventListener('mousemove', (e) => {
  if (!joyMouseActive) return;
  updateJoystickFromClient(e.clientX, e.clientY);
});
window.addEventListener('mouseup', () => {
  if (joyMouseActive) resetJoystickVisual();
});

// Tool Selection
const TOOL_HINTS = {
  select: 'Click walls, doors, or windows to select · Drag endpoints to reshape · Delete key to remove',
  wall: 'Click to place wall points (chains automatically) · Hold Shift for 45°/90° lock · Right-click or Esc to stop',
  door: 'Hover over any wall and click to place an interactive hinged door',
  window: 'Hover over any wall and click to cut a window opening with glass',
  calibrate: 'Click the first point of a known wall length on your blueprint...',
  spawn: 'Click and drag to place the walkthrough start position and look direction',
  pan: 'Drag to pan the drafting board · Scroll wheel to zoom',
};

const doorStyleBar = document.getElementById('door-style-bar');

function setDoorStyle(style) {
  store.state.doorStyle = style;
  document.querySelectorAll('.door-style-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.doorStyle === style);
  });
  editor2D.render();
}

document.querySelectorAll('.door-style-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setDoorStyle(btn.dataset.doorStyle);
  });
});

function setTool(tool) {
  store.state.tool = tool;
  editor2D.drawStart = null;
  editor2D.calibrateStart = null;
  editor2D.updateCursor();
  document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  doorStyleBar.classList.toggle('hidden', tool !== 'door');
  editorHint.textContent = TOOL_HINTS[tool] || '';
  editor2D.render();
}

document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => {
    setTool(btn.dataset.tool);
    if (isNarrowScreen()) {
      toolsOpen = false;
      syncSidebars(false);
    }
  });
});

document.getElementById('btn-undo').addEventListener('click', () => {
  if (store.undo()) editor2D.render();
});
document.getElementById('btn-redo').addEventListener('click', () => {
  if (store.redo()) editor2D.render();
});
document.getElementById('btn-fit-view').addEventListener('click', () => {
  editor2D.fitToContent();
});

// Keyboard shortcuts in 2D mode
window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) store.redo();
    else store.undo();
    editor2D.render();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    store.redo();
    editor2D.render();
    return;
  }

  if (store.state.mode !== '2d') return;
  const k = e.key.toLowerCase();
  if (k === 'v') setTool('select');
  else if (k === 'w') setTool('wall');
  else if (k === 'd') setTool('door');
  else if (k === 'n') setTool('window');
  else if (k === 'c') setTool('calibrate');
  else if (k === 's') setTool('spawn');
  else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (store.deleteSelected()) {
      editor2D.render();
    }
  }
});

// Upload Floor Plan Image (File Picker & Drag-and-Drop)
function loadBlueprintFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Please upload a valid image file (PNG, JPG, WebP, or SVG).');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      // Auto-estimate a sensible initial scale (~12m wide house)
      const estPxPerMeter = Math.max(20, Math.round(Math.max(img.width, img.height) / 12));
      store.state.settings.pixelsPerMeter = estPxPerMeter;
      store.state.blueprint = {
        image: img,
        name: file.name,
        widthPx: img.width,
        heightPx: img.height,
        opacity: Number(rngBpOpacity.value) / 100,
        visible: true,
      };
      blueprintFilename.textContent = file.name;
      blueprintControls.classList.remove('hidden');
      chkBpVisible.checked = true;

      // Immediately run client-side wall detection
      runAutoDetect();
      editor2D.fitToContent();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function runAutoDetect() {
  const { blueprint, cv, settings } = store.state;
  if (!blueprint.image) {
    showToast('Upload a floor plan image first.');
    return;
  }
  const result = detectWallsFromImage(blueprint.image, {
    threshold: cv.threshold,
    pixelsPerMeter: settings.pixelsPerMeter,
    minWallMeters: cv.minWallMeters,
    mergeGapMeters: cv.mergeGapMeters,
    defaultWallHeight: settings.wallHeight,
    defaultWallThickness: settings.wallThickness,
  });

  store.loadPlanData(
    {
      walls: result.walls,
      doors: result.doors || [],
      windows: [],
    },
    { keepBlueprint: true }
  );
  editor2D.render();
  if (result.walls.length > 0) {
    const doorCount = (result.doors || []).length;
    const doorMsg = doorCount > 0 ? ` & ${doorCount} door${doorCount === 1 ? '' : 's'}` : '';
    showToast(
      `Detected ${result.walls.length} walls${doorMsg}! Tap any door to switch Single / Double / Closet.`,
      4400
    );
  } else {
    showToast('No walls detected at this threshold — try raising Wall Darkness Threshold or trace manually (W).', 4200);
  }
}

btnUploadPlan.addEventListener('click', () => inputPlanFile.click());
inputPlanFile.addEventListener('change', (e) => {
  if (e.target.files[0]) loadBlueprintFile(e.target.files[0]);
  e.target.value = '';
});

// Drag & Drop onto 2D stage
let dragCounter = 0;
canvasStage2D.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.add('visible');
});
canvasStage2D.addEventListener('dragover', (e) => e.preventDefault());
canvasStage2D.addEventListener('dragleave', () => {
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) dropOverlay.classList.remove('visible');
});
canvasStage2D.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.remove('visible');
  const file = e.dataTransfer.files[0];
  if (file) loadBlueprintFile(file);
});

// Blueprint & CV Controls
chkBpVisible.addEventListener('change', () => {
  store.state.blueprint.visible = chkBpVisible.checked;
  editor2D.render();
});

rngBpOpacity.addEventListener('input', () => {
  valBpOpacity.textContent = `${rngBpOpacity.value}%`;
  store.state.blueprint.opacity = Number(rngBpOpacity.value) / 100;
  editor2D.render();
});

rngCvThreshold.addEventListener('input', () => {
  valCvThreshold.textContent = rngCvThreshold.value;
  store.state.cv.threshold = Number(rngCvThreshold.value);
});

rngCvMinLen.addEventListener('input', () => {
  valCvMinLen.textContent = `${Number(rngCvMinLen.value).toFixed(2)} m`;
  store.state.cv.minWallMeters = Number(rngCvMinLen.value);
});

btnAutoDetect.addEventListener('click', runAutoDetect);

btnClearWalls.addEventListener('click', () => {
  store.clearWalls();
  editor2D.render();
  showToast('Cleared all walls, doors, and windows');
});

// Sample Plans
selectSample.addEventListener('change', () => {
  const sample = SAMPLE_PLANS[selectSample.value];
  if (!sample) return;
  store.loadPlanData(sample, { keepBlueprint: false });
  blueprintControls.classList.add('hidden');
  syncSettingsUI();
  editor2D.fitToContent();
  showToast(`Loaded "${sample.label}"`);
});

// Building Settings
rngWallHeight.addEventListener('input', () => {
  const h = Number(rngWallHeight.value);
  valWallHeight.textContent = `${h.toFixed(1)} m`;
  store.state.settings.wallHeight = h;
  for (const w of store.state.walls) {
    w.height = h;
  }
  store.emit('settings');
});

const inputWallColor = document.getElementById('input-wall-color');
const btnResetWallColor = document.getElementById('btn-reset-wall-color');
const inputFloorColor = document.getElementById('input-floor-color');
const btnResetFloorColor = document.getElementById('btn-reset-floor-color');

selectWallStyle.addEventListener('change', () => {
  store.state.settings.wallStyle = selectWallStyle.value;
  store.state.settings.wallColor = null;
  syncSettingsUI();
  store.emit('settings');
  if (store.state.mode === '3d') viewer3D.rebuildHouse({ preserveOrbit: true });
});

selectFloorStyle.addEventListener('change', () => {
  store.state.settings.floorStyle = selectFloorStyle.value;
  store.state.settings.floorColor = null;
  syncSettingsUI();
  store.emit('settings');
  if (store.state.mode === '3d') viewer3D.rebuildHouse({ preserveOrbit: true });
});

inputWallColor.addEventListener('input', () => {
  store.state.settings.wallColor = inputWallColor.value;
  btnResetWallColor.classList.remove('hidden');
  store.emit('settings');
  if (store.state.mode === '3d') viewer3D.rebuildHouse({ preserveOrbit: true });
});

btnResetWallColor.addEventListener('click', () => {
  store.state.settings.wallColor = null;
  syncSettingsUI();
  store.emit('settings');
  if (store.state.mode === '3d') viewer3D.rebuildHouse({ preserveOrbit: true });
});

inputFloorColor.addEventListener('input', () => {
  store.state.settings.floorColor = inputFloorColor.value;
  btnResetFloorColor.classList.remove('hidden');
  store.emit('settings');
  if (store.state.mode === '3d') viewer3D.rebuildHouse({ preserveOrbit: true });
});

btnResetFloorColor.addEventListener('click', () => {
  store.state.settings.floorColor = null;
  syncSettingsUI();
  store.emit('settings');
  if (store.state.mode === '3d') viewer3D.rebuildHouse({ preserveOrbit: true });
});

chkCeiling.addEventListener('change', () => {
  store.state.settings.showCeiling = chkCeiling.checked;
  store.emit('settings');
});

function syncSettingsUI() {
  const s = store.state.settings;
  rngWallHeight.value = s.wallHeight;
  valWallHeight.textContent = `${Number(s.wallHeight).toFixed(1)} m`;
  selectWallStyle.value = s.wallStyle;
  selectFloorStyle.value = s.floorStyle;
  inputWallColor.value = s.wallColor || '#f6f4ef';
  inputFloorColor.value = s.floorColor || '#c9a478';
  btnResetWallColor.classList.toggle('hidden', !s.wallColor);
  btnResetFloorColor.classList.toggle('hidden', !s.floorColor);
  chkCeiling.checked = s.showCeiling;
}

// Selection Inspector & Unified Bottom Measurement Pill (2D + 3D Dollhouse Orbit)
const btnRailDelete = document.getElementById('btn-rail-delete');
const selectionFab = document.getElementById('selection-fab');
const fabLabel = document.getElementById('fab-label');
const fabDims = document.getElementById('fab-dims');
const fabActions = document.getElementById('fab-actions');

function syncAfterEdit() {
  if (store.state.mode === '3d') {
    viewer3D.rebuildHouse({ preserveOrbit: true });
  } else {
    editor2D.render();
  }
}

function deleteCurrentSelection() {
  if (store.deleteSelected()) {
    syncAfterEdit();
    showToast('Deleted selected item');
  }
}

btnDeleteSelected.addEventListener('click', deleteCurrentSelection);
btnRailDelete.addEventListener('click', deleteCurrentSelection);

function renderMeasurementPill() {
  const { selected, mode, cameraMode3D, doors, windows } = store.state;
  const allowPill = mode === '2d' || (mode === '3d' && cameraMode3D === 'orbit');
  if (!selected || !allowPill) {
    selectionFab.classList.add('hidden');
    return;
  }

  selectionFab.classList.remove('hidden');
  fabDims.innerHTML = '';
  fabActions.innerHTML = '';

  const addReadoutChip = (text) => {
    const span = document.createElement('span');
    span.className = 'fab-dim-chip';
    span.textContent = text;
    fabDims.appendChild(span);
  };

  const addInputChip = (prefix, value, min, max, step, onChange) => {
    const label = document.createElement('label');
    label.className = 'fab-dim-chip';
    label.innerHTML = `<span>${prefix}</span><input type="number" step="${step}" min="${min}" max="${max}" value="${Number(value).toFixed(2)}" /><span>m</span>`;
    const input = label.querySelector('input');
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v)) {
        onChange(Math.max(min, Math.min(max, v)));
        store.emit('geometry');
        syncAfterEdit();
      }
    });
    fabDims.appendChild(label);
  };

  const addActionBtn = (text, onClick, isDanger = false) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isDanger ? 'fab-btn danger' : 'fab-btn';
    btn.textContent = text;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    fabActions.appendChild(btn);
  };

  const addColorChip = (prefix, value, onChange) => {
    const label = document.createElement('label');
    label.className = 'fab-dim-chip';
    label.innerHTML = `<span>${prefix}</span><input type="color" value="${value}" />`;
    const input = label.querySelector('input');
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('input', (e) => {
      onChange(e.target.value);
      syncAfterEdit();
    });
    fabDims.appendChild(label);
  };

  if (selected.type === 'floor') {
    fabLabel.textContent = 'Floor';
    addColorChip('Color', store.state.settings.floorColor || '#c9a478', (hex) => {
      store.state.settings.floorColor = hex;
      syncSettingsUI();
    });
    addActionBtn('Finish', () => {
      const order = ['oak', 'walnut', 'tile', 'concrete'];
      const next = order[(order.indexOf(store.state.settings.floorStyle) + 1) % order.length];
      store.state.settings.floorStyle = next;
      store.state.settings.floorColor = null;
      syncSettingsUI();
      syncAfterEdit();
      showToast(`Floor finish: ${next}`);
    });
    if (store.state.settings.floorColor) {
      addActionBtn('Reset Color', () => {
        store.state.settings.floorColor = null;
        syncSettingsUI();
        syncAfterEdit();
        renderMeasurementPill();
      });
    }
    return;
  }

  if (selected.type === 'wall') {
    const wall = store.getWall(selected.id);
    if (!wall) {
      selectionFab.classList.add('hidden');
      return;
    }
    const len = store.getWallLength(wall);
    fabLabel.textContent = 'Wall';
    addReadoutChip(`L ${len.toFixed(2)}m`);
    addInputChip('H', wall.height, 1.5, 6.0, 0.1, (v) => (wall.height = v));
    addInputChip('T', wall.thickness, 0.08, 0.6, 0.02, (v) => (wall.thickness = v));
    addColorChip('Color', wall.color || store.state.settings.wallColor || '#f6f4ef', (hex) => {
      wall.color = hex;
      wall.photoUrl = null;
    });
    addActionBtn('+ Door', () => {
      store.addDoor(wall.id, 0.5);
      syncAfterEdit();
    });
    addActionBtn('+ Window', () => {
      store.addWindow(wall.id, 0.5);
      syncAfterEdit();
    });
    addActionBtn('Delete', deleteCurrentSelection, true);
  } else if (selected.type === 'door') {
    const door = doors.find((d) => d.id === selected.id);
    if (!door) {
      selectionFab.classList.add('hidden');
      return;
    }
    const st = door.style || 'single';
    fabLabel.textContent = st === 'double' ? 'Double Door' : st === 'closet' ? 'Closet Door' : 'Single Door';
    addInputChip('W', door.width, 0.55, 2.6, 0.05, (v) => (door.width = v));
    addInputChip('H', door.height, 1.7, 2.6, 0.05, (v) => (door.height = v));
    addActionBtn('Type', () => {
      const order = ['single', 'double', 'closet'];
      const next = order[(order.indexOf(door.style || 'single') + 1) % order.length];
      door.style = next;
      if (next === 'double' && door.width < 1.2) door.width = 1.6;
      else if (next === 'closet' && door.width < 1.1) door.width = 1.5;
      else if (next === 'single' && door.width > 1.25) door.width = 0.92;
      store.emit('geometry');
      syncAfterEdit();
    });
    if (st !== 'closet') {
      addActionBtn('Flip', () => {
        door.swingDir = -(door.swingDir || 1);
        store.emit('geometry');
        syncAfterEdit();
      });
    }
    addActionBtn('Delete', deleteCurrentSelection, true);
  } else if (selected.type === 'window') {
    const win = windows.find((w) => w.id === selected.id);
    if (!win) {
      selectionFab.classList.add('hidden');
      return;
    }
    fabLabel.textContent = 'Window';
    addInputChip('W', win.width, 0.4, 4.0, 0.1, (v) => (win.width = v));
    addInputChip('H', win.height, 0.4, 2.4, 0.1, (v) => (win.height = v));
    addInputChip('Sill', win.sillHeight, 0.1, 2.0, 0.05, (v) => (win.sillHeight = v));
    addActionBtn('Delete', deleteCurrentSelection, true);
  } else if (selected.type === 'furniture') {
    const item = store.getFurniture(selected.id);
    if (!item) {
      selectionFab.classList.add('hidden');
      return;
    }
    fabLabel.textContent = item.name || 'Furniture';
    addInputChip('W', item.width, 0.15, 10, 0.05, (v) => (item.width = v));
    addInputChip('D', item.depth, 0.15, 10, 0.05, (v) => (item.depth = v));
    addInputChip('H', item.height, 0.02, 4, 0.05, (v) => (item.height = v));
    addActionBtn('Rotate 90°', () => {
      item.rotation = ((item.rotation || 0) + Math.PI / 2) % (Math.PI * 2);
      store.emit('geometry');
      syncAfterEdit();
    });
    addActionBtn('Delete', deleteCurrentSelection, true);
  }
}

function renderSelectionPanel() {
  const { selected, walls, doors, windows } = store.state;
  planStats.textContent = `${walls.length}w · ${doors.length}d · ${windows.length}win`;

  renderMeasurementPill();

  if (!selected) {
    selectionTitle.textContent = 'Selection';
    btnDeleteSelected.classList.add('hidden');
    btnRailDelete.disabled = true;
    selectionBody.className = 'selection-empty';
    selectionBody.innerHTML =
      'Select a wall, door, window, or furniture piece to edit or delete, or switch to <strong>3D Walkthrough</strong> to explore.';
    return;
  }

  btnDeleteSelected.classList.remove('hidden');
  btnRailDelete.disabled = false;
  selectionBody.className = 'prop-grid';

  if (selected.type === 'wall') {
    const wall = store.getWall(selected.id);
    if (!wall) return;
    const len = store.getWallLength(wall);
    selectionTitle.textContent = `Wall (${len.toFixed(2)} m)`;
    selectionBody.innerHTML = `
      <div class="field-row">
        <label>Height (m)</label>
        <input type="number" id="prop-wall-h" step="0.1" min="1.5" max="6" value="${wall.height.toFixed(2)}" />
      </div>
      <div class="field-row">
        <label>Thickness (m)</label>
        <input type="number" id="prop-wall-t" step="0.02" min="0.08" max="0.6" value="${wall.thickness.toFixed(2)}" />
      </div>
      <div class="btn-row">
        <button type="button" id="btn-wall-photo" class="btn btn-secondary">${wall.photoUrl ? 'Change Wall Photo' : '+ Wall Photo'}</button>
        ${wall.photoUrl ? '<button type="button" id="btn-clear-wall-photo" class="btn btn-secondary">Clear Photo</button>' : ''}
      </div>
    `;
    document.getElementById('prop-wall-h').addEventListener('change', (e) => {
      wall.height = Math.max(1.5, Math.min(6, Number(e.target.value) || 2.8));
      store.emit('geometry');
    });
    document.getElementById('prop-wall-t').addEventListener('change', (e) => {
      wall.thickness = Math.max(0.08, Math.min(0.6, Number(e.target.value) || 0.18));
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('btn-wall-photo').addEventListener('click', () => {
      pendingWallPhotoId = wall.id;
      inputWallPhoto.click();
    });
    const clearWallPhotoBtn = document.getElementById('btn-clear-wall-photo');
    if (clearWallPhotoBtn) {
      clearWallPhotoBtn.addEventListener('click', () => {
        wall.photoUrl = null;
        store.emit('geometry');
        showToast('Removed wall photo');
      });
    }
  } else if (selected.type === 'door') {
    const door = doors.find((d) => d.id === selected.id);
    if (!door) return;
    const style = door.style || 'single';
    selectionTitle.textContent =
      style === 'double' ? 'Double Door' : style === 'closet' ? 'Closet Door' : 'Single Door';
    selectionBody.innerHTML = `
      <div class="field-row">
        <label>Door Type</label>
        <select id="prop-door-style">
          <option value="single" ${style === 'single' ? 'selected' : ''}>Single Hinged</option>
          <option value="double" ${style === 'double' ? 'selected' : ''}>Double Hinged</option>
          <option value="closet" ${style === 'closet' ? 'selected' : ''}>Closet Sliding</option>
        </select>
      </div>
      <div class="field-row">
        <label>Width (m)</label>
        <input type="number" id="prop-door-w" step="0.05" min="0.55" max="2.6" value="${door.width.toFixed(2)}" />
      </div>
      <div class="field-row">
        <label>Height (m)</label>
        <input type="number" id="prop-door-h" step="0.05" min="1.7" max="2.6" value="${door.height.toFixed(2)}" />
      </div>
      <div class="btn-row">
        <button type="button" id="btn-flip-swing" class="btn btn-secondary">Flip Swing</button>
        <button type="button" id="btn-flip-hinge" class="btn btn-secondary">Flip Hinge</button>
      </div>
    `;
    document.getElementById('prop-door-style').addEventListener('change', (e) => {
      door.style = e.target.value;
      if (door.style === 'double' && door.width < 1.2) door.width = 1.6;
      else if (door.style === 'closet' && door.width < 1.1) door.width = 1.5;
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('prop-door-w').addEventListener('change', (e) => {
      door.width = Math.max(0.55, Math.min(2.6, Number(e.target.value) || 0.92));
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('prop-door-h').addEventListener('change', (e) => {
      door.height = Math.max(1.7, Math.min(2.6, Number(e.target.value) || 2.1));
      store.emit('geometry');
    });
    document.getElementById('btn-flip-swing').addEventListener('click', () => {
      door.swingDir = -(door.swingDir || 1);
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('btn-flip-hinge').addEventListener('click', () => {
      door.hingeSide = door.hingeSide === 'end' ? 'start' : 'end';
      store.emit('geometry');
      editor2D.render();
    });
  } else if (selected.type === 'window') {
    const win = windows.find((w) => w.id === selected.id);
    if (!win) return;
    selectionTitle.textContent = 'Window';
    selectionBody.innerHTML = `
      <div class="field-row">
        <label>Width (m)</label>
        <input type="number" id="prop-win-w" step="0.1" min="0.4" max="4.0" value="${win.width.toFixed(2)}" />
      </div>
      <div class="field-row">
        <label>Height (m)</label>
        <input type="number" id="prop-win-h" step="0.1" min="0.4" max="2.4" value="${win.height.toFixed(2)}" />
      </div>
      <div class="field-row">
        <label>Sill Height (m)</label>
        <input type="number" id="prop-win-sill" step="0.05" min="0.1" max="2.0" value="${win.sillHeight.toFixed(2)}" />
      </div>
    `;
    document.getElementById('prop-win-w').addEventListener('change', (e) => {
      win.width = Math.max(0.4, Math.min(4.0, Number(e.target.value) || 1.4));
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('prop-win-h').addEventListener('change', (e) => {
      win.height = Math.max(0.4, Math.min(2.4, Number(e.target.value) || 1.35));
      store.emit('geometry');
    });
    document.getElementById('prop-win-sill').addEventListener('change', (e) => {
      win.sillHeight = Math.max(0.1, Math.min(2.0, Number(e.target.value) || 0.9));
      store.emit('geometry');
    });
  } else if (selected.type === 'furniture') {
    const item = store.getFurniture(selected.id);
    if (!item) return;
    selectionTitle.textContent = item.name || 'Furniture';
    selectionBody.innerHTML = `
      <div class="field-row">
        <label>Width (m)</label>
        <input type="number" id="prop-furn-w" step="0.05" min="0.15" max="10" value="${item.width.toFixed(2)}" />
      </div>
      <div class="field-row">
        <label>Depth (m)</label>
        <input type="number" id="prop-furn-d" step="0.05" min="0.15" max="10" value="${item.depth.toFixed(2)}" />
      </div>
      <div class="field-row">
        <label>Height (m)</label>
        <input type="number" id="prop-furn-h" step="0.05" min="0.02" max="4" value="${item.height.toFixed(2)}" />
      </div>
      <div class="field-row">
        <label>Color</label>
        <input type="color" id="prop-furn-color" value="${item.color || '#7d756d'}" />
      </div>
      <div class="btn-row">
        <button type="button" id="btn-furn-rot90" class="btn btn-secondary">Rotate 90°</button>
        <button type="button" id="btn-furn-photo" class="btn btn-secondary">${item.textureUrl ? 'Change Photo' : '+ Product Photo'}</button>
      </div>
    `;
    document.getElementById('prop-furn-w').addEventListener('change', (e) => {
      item.width = Math.max(0.15, Math.min(10, Number(e.target.value) || item.width));
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('prop-furn-d').addEventListener('change', (e) => {
      item.depth = Math.max(0.15, Math.min(10, Number(e.target.value) || item.depth));
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('prop-furn-h').addEventListener('change', (e) => {
      item.height = Math.max(0.02, Math.min(4, Number(e.target.value) || item.height));
      store.emit('geometry');
    });
    document.getElementById('prop-furn-color').addEventListener('input', (e) => {
      item.color = e.target.value;
      item.textureUrl = null;
      editor2D.render();
    });
    document.getElementById('btn-furn-rot90').addEventListener('click', () => {
      item.rotation = ((item.rotation || 0) + Math.PI / 2) % (Math.PI * 2);
      store.emit('geometry');
      editor2D.render();
    });
    document.getElementById('btn-furn-photo').addEventListener('click', () => {
      pendingFurnPhotoId = item.id;
      inputFurnPhoto.click();
    });
  }
}

// Export Dropdown Menu
btnExportMenu.addEventListener('click', (e) => {
  e.stopPropagation();
  exportDropdown.classList.toggle('open');
});
window.addEventListener('click', () => exportDropdown.classList.remove('open'));

document.getElementById('btn-export-glb').addEventListener('click', async () => {
  try {
    await exportGLB(store.state, 'floorplan-house.glb');
    showToast('Exported floorplan-house.glb — open in Blender via File → Import → glTF 2.0', 4500);
  } catch (err) {
    console.error(err);
    showToast('Failed to export .glb file.');
  }
});

document.getElementById('btn-export-obj').addEventListener('click', () => {
  exportOBJ(store.state, 'floorplan-house.obj');
  showToast('Exported floorplan-house.obj');
});

document.getElementById('btn-export-bpy').addEventListener('click', () => {
  exportBlenderPython(store.state, 'build_house_in_blender.py');
  showToast('Exported build_house_in_blender.py — run in Blender Scripting tab', 4500);
});

document.getElementById('btn-export-json').addEventListener('click', () => {
  const json = store.exportProjectJSON();
  downloadBlob(new Blob([json], { type: 'application/json' }), 'floorplan-project.json');
  showToast('Saved floorplan-project.json');
});

document.getElementById('btn-import-json').addEventListener('click', () => {
  inputJsonFile.click();
});

inputJsonFile.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      store.loadPlanData(data, { keepBlueprint: false });
      syncSettingsUI();
      editor2D.fitToContent();
      showToast(`Loaded ${file.name}`);
    } catch {
      showToast('Invalid project JSON file.');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
});

// Store Subscriptions
store.subscribe((_, reason) => {
  renderSelectionPanel();
  if (reason === 'planLoaded') {
    editor2D.render();
  }
});

// Room Photos, Exterior Window View & Per-Wall Photo Controls
const btnUploadRoomPhotos = document.getElementById('btn-upload-room-photos');
const btnUploadWindowView = document.getElementById('btn-upload-window-view');
const btnResetPhotos = document.getElementById('btn-reset-photos');
const inputRoomPhotos = document.getElementById('input-room-photos');
const inputWindowView = document.getElementById('input-window-view');
const inputWallPhoto = document.getElementById('input-wall-photo');
const roomPhotosHint = document.getElementById('room-photos-hint');
const roomPhotosSummary = document.getElementById('room-photos-summary');
const roomPhotoThumbs = document.getElementById('room-photo-thumbs');
const swatchWall = document.getElementById('swatch-wall');
const swatchFloor = document.getElementById('swatch-floor');
const swatchCeiling = document.getElementById('swatch-ceiling');
const chkPhotoTextures = document.getElementById('chk-photo-textures');

let pendingWallPhotoId = null;

function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function renderRoomPhotosUI() {
  const rp = store.state.roomPhotos;
  const hasAny = rp.enabled || Boolean(rp.exteriorViewUrl);
  btnResetPhotos.classList.toggle('hidden', !hasAny);
  roomPhotosSummary.classList.toggle('hidden', !rp.enabled);

  if (rp.enabled) {
    swatchWall.style.background = rp.wallColor || '#f2efe9';
    swatchFloor.style.background = rp.floorColor || '#c9a478';
    swatchCeiling.style.background = rp.ceilingColor || '#faf9f6';
    chkPhotoTextures.checked = rp.useTextures;
    roomPhotoThumbs.innerHTML = rp.thumbs
      .map((url) => `<img src="${url}" alt="Uploaded room photo" />`)
      .join('');
    roomPhotosHint.textContent = rp.exteriorViewUrl
      ? 'Matched wall, floor, ceiling, lighting & exterior window view.'
      : 'Matched wall, floor, ceiling & lighting from your room photos.';
  } else if (rp.exteriorViewUrl) {
    roomPhotosHint.textContent = 'Exterior window view applied! Add room photos to match interior surfaces.';
  } else {
    roomPhotosHint.textContent =
      'Upload photos of your rooms to auto-match real wall, floor, ceiling, and lighting tones in 3D.';
  }
}

btnUploadRoomPhotos.addEventListener('click', () => inputRoomPhotos.click());
btnUploadWindowView.addEventListener('click', () => inputWindowView.click());

inputRoomPhotos.addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
  e.target.value = '';
  if (files.length === 0) return;

  try {
    const images = await Promise.all(files.slice(0, 8).map(loadImageFromFile));
    const extracted = analyzeRoomPhotos(images);
    if (!extracted) return;

    const thumbs = images.slice(0, 5).map((img) => resizeImageToDataUrl(img, 120, 0.72));
    Object.assign(store.state.roomPhotos, {
      enabled: true,
      wallColor: extracted.wallColor,
      floorColor: extracted.floorColor,
      ceilingColor: extracted.ceilingColor,
      wallTextureUrl: extracted.wallTextureUrl,
      floorTextureUrl: extracted.floorTextureUrl,
      floorRoughness: extracted.floorRoughness,
      lightWarmth: extracted.lightWarmth,
      lightBrightness: extracted.lightBrightness,
      thumbs,
    });
    renderRoomPhotosUI();
    showToast(`Matched 3D surfaces & lighting from ${images.length} room photo${images.length > 1 ? 's' : ''}!`, 4000);
  } catch (err) {
    console.error(err);
    showToast('Could not analyze room photo(s).');
  }
});

inputWindowView.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !file.type.startsWith('image/')) return;
  try {
    const img = await loadImageFromFile(file);
    store.state.roomPhotos.exteriorViewUrl = resizeImageToDataUrl(img, 1280, 0.84);
    renderRoomPhotosUI();
    showToast('Applied exterior window view for 3D walkthrough!');
  } catch {
    showToast('Could not load window view image.');
  }
});

inputWallPhoto.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !file.type.startsWith('image/') || !pendingWallPhotoId) return;
  const wall = store.getWall(pendingWallPhotoId);
  pendingWallPhotoId = null;
  if (!wall) return;
  try {
    const img = await loadImageFromFile(file);
    wall.photoUrl = resizeImageToDataUrl(img, 1024, 0.84);
    store.emit('geometry');
    showToast('Applied photo texture to selected wall!');
  } catch {
    showToast('Could not load wall photo.');
  }
});

chkPhotoTextures.addEventListener('change', () => {
  store.state.roomPhotos.useTextures = chkPhotoTextures.checked;
});

btnResetPhotos.addEventListener('click', () => {
  Object.assign(store.state.roomPhotos, {
    enabled: false,
    wallColor: null,
    floorColor: null,
    ceilingColor: null,
    wallTextureUrl: null,
    floorTextureUrl: null,
    exteriorViewUrl: null,
    thumbs: [],
  });
  renderRoomPhotosUI();
  showToast('Reset to default architectural materials');
});

// True-Scale Furniture Builder & .GLB Importer
const selectFurnCat = document.getElementById('select-furn-cat');
const inputFurnDims = document.getElementById('input-furn-dims');
const btnAddFurn = document.getElementById('btn-add-furn');
const btnImportGlb = document.getElementById('btn-import-glb');
const inputFurnGlb = document.getElementById('input-furn-glb');
const inputFurnPhoto = document.getElementById('input-furn-photo');

let pendingFurnPhotoId = null;

function getRoomCenter() {
  const { walls } = store.state;
  if (!walls || walls.length === 0) return { x: 0, y: 0 };
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const w of walls) {
    minX = Math.min(minX, w.x1, w.x2);
    maxX = Math.max(maxX, w.x1, w.x2);
    minY = Math.min(minY, w.y1, w.y2);
    maxY = Math.max(maxY, w.y1, w.y2);
  }
  return {
    x: Math.round(((minX + maxX) / 2) * 20) / 20,
    y: Math.round(((minY + maxY) / 2) * 20) / 20,
  };
}

btnAddFurn.addEventListener('click', () => {
  const cat = selectFurnCat.value;
  const preset = FURNITURE_PRESETS[cat] || FURNITURE_PRESETS.sofa;
  const parsed = parseDimensionsText(inputFurnDims.value);
  const center = getRoomCenter();

  const item = store.addFurniture({
    name: preset.label,
    category: cat,
    x: center.x,
    y: center.y,
    width: parsed?.width ?? preset.width,
    depth: parsed?.depth ?? preset.depth,
    height: parsed?.height ?? preset.height,
    color: preset.color,
  });

  setTool('select');
  editor2D.render();
  if (isNarrowScreen()) {
    inspectorOpen = false;
    syncSidebars(false);
  }
  showToast(
    `Added ${item.name} (${item.width.toFixed(2)} × ${item.depth.toFixed(2)} × ${item.height.toFixed(2)} m) — drag in 2D to position`,
    3800
  );
});

btnImportGlb.addEventListener('click', () => inputFurnGlb.click());

inputFurnGlb.addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const parsed = parseDimensionsText(inputFurnDims.value);
    const center = getRoomCenter();
    const cleanName = file.name.replace(/\.(glb|gltf)$/i, '').slice(0, 22) || '3D Model';
    const item = store.addFurniture({
      name: cleanName,
      category: 'glb',
      x: center.x,
      y: center.y,
      width: parsed?.width ?? 1.2,
      depth: parsed?.depth ?? 0.9,
      height: parsed?.height ?? 0.85,
      color: '#6b7280',
      glbDataUrl: reader.result,
    });
    setTool('select');
    editor2D.render();
    if (isNarrowScreen()) {
      inspectorOpen = false;
      syncSidebars(false);
    }
    showToast(`Imported ${item.name} (.glb) at ${item.width.toFixed(2)} × ${item.depth.toFixed(2)} × ${item.height.toFixed(2)} m`, 4000);
  };
  reader.readAsDataURL(file);
});

inputFurnPhoto.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || !file.type.startsWith('image/') || !pendingFurnPhotoId) return;
  const item = store.getFurniture(pendingFurnPhotoId);
  pendingFurnPhotoId = null;
  if (!item) return;
  try {
    const img = await loadImageFromFile(file);
    const sampled = sampleProductPhoto(img);
    item.color = sampled.color;
    item.textureUrl = sampled.textureUrl;
    store.emit('geometry');
    editor2D.render();
    showToast(`Matched ${item.name} color & fabric texture from photo!`);
  } catch {
    showToast('Could not sample product photo.');
  }
});

// Boot with Modern 1BR Apartment sample so the app is immediately rich & interactive
store.loadPlanData(SAMPLE_PLANS.apartment);
syncSettingsUI();
renderSelectionPanel();
renderRoomPhotosUI();
editor2D.fitToContent();

// PWA Service Worker Registration & Native Install Prompt
const btnInstallPwa = document.getElementById('btn-install-pwa');
let deferredInstallPrompt = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service worker registration skipped:', err);
    });
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (btnInstallPwa) {
    btnInstallPwa.classList.remove('hidden');
  }
});

if (btnInstallPwa) {
  btnInstallPwa.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    btnInstallPwa.classList.add('hidden');
    if (outcome === 'accepted') {
      showToast('Installing PlanWalk 3D...');
    }
  });
}

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (btnInstallPwa) btnInstallPwa.classList.add('hidden');
  showToast('PlanWalk 3D installed on your device!');
});

