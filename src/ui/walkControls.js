/** First-person extras: click-to-start card, crosshair, door prompt and the touch joystick. */
import { $, h } from './dom.js';

const R = 38;
export function initWalkControls(store, viewer) {
  let touch = window.matchMedia('(pointer: coarse)').matches;
  const base = $('joystick');
  const knob = $('joystick-knob');
  let id = null;

  const move = (e) => {
    const r = base.getBoundingClientRect();
    let dx = e.clientX - r.left - r.width / 2;
    let dy = e.clientY - r.top - r.height / 2;
    const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    viewer.setJoystickInput(dx / R, -dy / R);
  };
  const reset = () => { id = null; knob.style.transform = ''; viewer.setJoystickInput(0, 0); };
  // Keep the look-around touch handlers on the canvas from seeing this finger
  for (const t of ['touchstart', 'touchmove', 'touchend']) base.addEventListener(t, (e) => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
  base.addEventListener('pointerdown', (e) => { if (id === null) { id = e.pointerId; base.setPointerCapture(id); move(e); } });
  base.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) base.addEventListener(t, (e) => { if (e.pointerId === id) reset(); });

  const update = () => {
    const walk = store.state.mode === '3d' && store.state.cameraMode3D === 'walk';
    $('walk-card').hidden = !walk || touch || viewer.isLocked;
    $('crosshair').hidden = !walk || (!touch && !viewer.isLocked);
    base.hidden = !walk || !touch;
    if (!walk || (!touch && !viewer.isLocked)) $('door-prompt').hidden = true;
  };
  window.addEventListener('touchstart', () => { if (!touch) { touch = true; update(); } }, { passive: true });
  $('btn-enter-walk').addEventListener('click', () => viewer.requestPointerLock());
  $('door-prompt').addEventListener('click', () => viewer.interact());
  return {
    update, reset,
    door(info) {
      const on = info && store.state.cameraMode3D === 'walk' && (touch || viewer.isLocked);
      $('door-prompt').hidden = !on;
      $('door-prompt').disabled = Boolean(info?.fixed);
      if (!on) return;
      const lamp = typeof info.on === 'boolean'; // lamps show a switch: green on, red off
      $('door-prompt').replaceChildren(`${info.text}${lamp ? (info.on ? ' on' : ' off') : ''}${touch || info.fixed ? '' : ' (E)'}`, ...(lamp ? [h('span', { class: `switch${info.on ? ' on' : ''}`, 'aria-hidden': 'true' })] : []));
    },
  };
}
