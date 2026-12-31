/** Turning a piece by the degree: a handle beside it in the view, a slider and single-degree buttons. */
import { $, h } from './dom.js';

export const degrees = (f) => ((Math.round(((f.rotation || 0) * 180) / Math.PI) % 360) + 360) % 360;
export const exact = (f) => Math.round((((((f.rotation || 0) * 180) / Math.PI) % 360) + 360) % 360 * 10) / 10;

/**
 * `turn(item, deg)` shows an angle while it changes; `begin()` marks an undo step; `done()` settles it.
 * Every control for one piece shares these, so a whole drag is one undo.
 */
export function turnControls(item, { turn, begin, done }) {
  let busy = false;
  const slider = h('input', {
    type: 'range', class: 'turn-range', min: 0, max: 359, step: 1, value: degrees(item), 'aria-label': 'Rotation in degrees',
    oninput: (e) => { if (!busy) { busy = true; begin(); } turn(item, Number(e.target.value)); },
    onchange: () => { busy = false; done(); },
  });
  const step = (d) => h('button', {
    type: 'button', class: 'btn small step', 'aria-label': `Turn ${Math.abs(d)} degree ${d < 0 ? 'left' : 'right'}`,
    onpointerdown: (e) => {
      if (e.button) return;
      // Hold to keep turning
      begin();
      const go = () => turn(item, degrees(item) + d);
      go();
      let t = setTimeout(function again() { go(); t = setTimeout(again, 45); }, 380);
      const stop = () => { clearTimeout(t); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop); done(); };
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
    },
    oncontextmenu: (e) => e.preventDefault(),
    onclick: (e) => { if (e.detail === 0) { begin(); turn(item, degrees(item) + d); done(); } }, // keyboard
  }, d < 0 ? '−1°' : '+1°');
  return h('div', { class: 'turn-row' }, step(-1), slider, step(1));
}

/** The round handle in front of the selected piece. `angleAt(e, item)` gives the angle the pointer asks for, in degrees. */
export function initTurnHandle({ selected, angleAt, turn, begin, done }) {
  const el = $('turn-handle');
  el.addEventListener('pointerdown', (e) => {
    const item = selected();
    if (!item || e.button) return;
    e.preventDefault();
    e.stopPropagation();
    el.setPointerCapture(e.pointerId);
    const from = angleAt(e, item);
    const start = degrees(item);
    let on = false;
    const move = (m) => {
      const a = angleAt(m, item);
      if (a === null || from === null) return;
      if (!on) { on = true; begin(); el.classList.add('on'); }
      let deg = Math.round(start + a - from);
      if (m.shiftKey) deg = Math.round(deg / 15) * 15;
      turn(item, deg);
    };
    const up = () => {
      for (const [k, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) el.removeEventListener(k, f);
      el.classList.remove('on');
      if (on) done();
    };
    for (const [k, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) el.addEventListener(k, f);
  });
}
