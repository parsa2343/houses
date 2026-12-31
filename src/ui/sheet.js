/** The panel on phones: a sheet with a grip. Drag it taller or shorter, or down to close; tap the grip to switch size. */
import { $, isNarrow } from './dom.js';

export function initSheet({ close }) {
  const panel = $('panel');
  const bar = $('sheet-bar');
  const size = (tall) => { panel.classList.toggle('tall', tall); $('sheet-grip').setAttribute('aria-expanded', String(tall)); };
  let d = null;
  bar.addEventListener('pointerdown', (e) => {
    if (!isNarrow() || e.target.closest('[data-close]')) return;
    d = { y: e.clientY, h: panel.getBoundingClientRect().height, moved: false };
    bar.setPointerCapture(e.pointerId);
  });
  bar.addEventListener('pointermove', (e) => {
    if (!d) return;
    if (Math.abs(e.clientY - d.y) > 5) d.moved = true;
    if (d.moved) panel.style.height = `${Math.max(90, Math.min(innerHeight * 0.92, d.h + d.y - e.clientY))}px`;
  });
  const up = (e) => {
    if (!d) return;
    const { moved } = d;
    d = null;
    const share = panel.getBoundingClientRect().height / innerHeight;
    panel.style.height = '';
    if (!moved || e.type === 'pointercancel') { if (!moved) size(!panel.classList.contains('tall')); return; }
    if (share < 0.32) close(); else size(share > 0.7);
  };
  bar.addEventListener('pointerup', up);
  bar.addEventListener('pointercancel', up);
  $('sheet-grip').addEventListener('click', (e) => { if (e.detail === 0) size(!panel.classList.contains('tall')); }); // keyboard
  return { size };
}
