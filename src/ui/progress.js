/** One place that shows how far everything is: loading, building, light, reading and saving. Bottom right, one row a task. */
import { h } from './dom.js';

const tasks = new Set();
const panel = h('section', { id: 'progress', 'aria-label': 'Progress', hidden: true });
document.body.append(panel);
let timer = 0;

const row = () => {
  const [word, share, fill] = [h('span'), h('span', { class: 'share' }), h('i')];
  const bar = h('div', { class: 'job-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill);
  return { el: h('div', { class: 'progress-row' }, word, share, bar), word, share, fill, bar };
};

function paint(t) {
  const known = t.p !== null;
  const p = known ? Math.round(t.p * 100) : 0;
  for (const r of t.rows) {
    if (r.word.textContent !== t.text) r.word.textContent = t.text;
    r.bar.setAttribute('aria-label', t.text);
    r.bar.classList.toggle('unknown', !known);
    r.share.textContent = known ? `${p}%` : '';
    if (known) { r.bar.setAttribute('aria-valuenow', p); r.fill.style.transform = `scaleX(${t.p})`; } else { r.bar.removeAttribute('aria-valuenow'); r.fill.style.transform = ''; }
  }
}

function tick() {
  let timed = false;
  for (const t of tasks) if (t.secs) {
    timed = true;
    t.p = Math.max(t.p, t.from + (t.upTo - t.from) * (1 - Math.exp(-1.5 * Math.max((performance.now() - t.since) / t.secs / 1000, t.seen))));
    paint(t);
  }
  if (!timed) { clearInterval(timer); timer = 0; }
}

/** Starts a row. Without `step` or `set`, it shows that work goes on but not how much is left. */
export function track(text) {
  const own = row();
  const t = { text, p: null, rows: [own], secs: 0, seen: 0 };
  tasks.add(t);
  panel.append(own.el);
  panel.hidden = false;
  paint(t);
  return {
    /** A stage whose length is only known roughly: creeps up to `upTo` over about `secs` seconds. `seen` (0..1) can push it on. */
    step(words, upTo, secs) { Object.assign(t, { text: words, from: t.p || 0, p: t.p || 0, upTo, secs, since: performance.now(), seen: 0 }); if (!timer) timer = setInterval(tick, 300); paint(t); },
    seen(v) { t.seen = v; },
    set(p, words = t.text) { Object.assign(t, { p, text: words, secs: 0 }); paint(t); },
    /** The same bar inside a dialog, which lies over the page. */
    copy() { const r = row(); t.rows.push(r); paint(t); return r.el; },
    done() { tasks.delete(t); own.el.remove(); panel.hidden = !tasks.size; },
  };
}

/** Lets the bar reach the screen before work that holds the page up. */
export const shown = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 120); });

/** Runs `work` with a bar. */
export async function during(text, work) {
  const t = track(text);
  try { await shown(); return await work(t); } finally { t.done(); }
}
