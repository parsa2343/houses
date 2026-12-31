/**
 * Drag a card from the library into the plan or the 3D view. The real piece appears, at its true size,
 * as soon as the pointer is over the view. Mouse: just drag. Touch: hold for a moment, then drag, so lists still scroll.
 */
import { $, h } from './dom.js';

const HOLD = 280;

export function initDragIn({ enter, move, leave, drop, started }) {
  let d = null;
  let quiet = 0;

  const begin = (e) => {
    d.on = true;
    d.ghost = h('div', { class: 'drag-ghost' }, d.picture ? h('img', { src: d.picture(), alt: '' }) : '');
    document.body.append(d.ghost);
    document.body.classList.add('dragging-in');
    navigator.vibrate?.(10);
    started?.();
    track(e);
  };
  const track = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const inside = Boolean(el && $('stage').contains(el));
    d.ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    if (inside && !d.item) d.item = enter(d.make(), d.place, e);
    else if (!inside && d.item) { leave(d.item); d.item = null; }
    if (d.item) move(d.item, e);
    d.ghost.hidden = Boolean(d.item);
  };
  const end = (e, ok) => {
    if (!d) return;
    clearTimeout(d.timer);
    if (d.on) {
      quiet = performance.now();
      d.ghost.remove();
      document.body.classList.remove('dragging-in');
      if (d.item) { if (ok) drop(d.item); else leave(d.item); }
    }
    d = null;
  };

  window.addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    const far = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (!d.on) {
      if (e.pointerType === 'touch') { if (far > 10) end(e, false); return; }
      if (far > 6) begin(e);
      return;
    }
    track(e);
  });
  window.addEventListener('pointerup', (e) => { if (d && e.pointerId === d.id) end(e, true); });
  window.addEventListener('pointercancel', (e) => { if (d && e.pointerId === d.id) end(e, false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d?.on) { e.stopPropagation(); end(e, false); } }, true);
  // Once a piece is held, the finger moves it and no longer scrolls the page
  document.addEventListener('touchmove', (e) => { if (d?.on) e.preventDefault(); }, { passive: false });
  // The click that follows a drag is not a click
  window.addEventListener('click', (e) => { if (performance.now() - quiet < 80) { e.stopPropagation(); e.preventDefault(); } }, true);

  /** Makes an element a source: `make` returns the piece, `picture` an image address. */
  return (el, make, place, picture) => {
    el.addEventListener('dragstart', (e) => e.preventDefault());
    el.addEventListener('contextmenu', (e) => { if (d) e.preventDefault(); });
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('a')) return;
      if (d) end(e, false);
      d = { id: e.pointerId, x: e.clientX, y: e.clientY, make, place, picture };
      if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
      if (e.pointerType === 'touch') { el.releasePointerCapture?.(e.pointerId); d.timer = setTimeout(() => d && begin({ clientX: d.x, clientY: d.y }), HOLD); }
    });
    return el;
  };
}
