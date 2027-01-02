/**
 * Pieces being modelled in the background: a short queue and the panel at the bottom right that
 * shows it. `model(job, signal)` does the work and resolves to {draft, pic, note}; while it runs it
 * calls job.step(word, upTo, seconds) at each stage and sets job.seen (0..1) from the streamed answer.
 */
import { h, isNarrow, toast } from './dom.js';

const AT_ONCE = 3;
const RETRY_MS = 20000;
const ERRORS = {
  rate_limited: 'Claude is busy or your limit is reached. Try again in a while.', not_granted: 'This page was not allowed to use Claude.',
  invalid_json: 'Claude\'s answer was cut off. Try again, or describe a simpler piece.', cancelled: 'Stopped.',
  refused: 'Claude declined this one. Describe the piece differently.', session_expired: 'Sign in to Claude again, then try again.',
  image_rejected: 'One of the photos could not be used. Add the piece again with another photo.',
};
const messageOf = (e) => ERRORS[e?.code] || (e?.code ? '' : e?.message) || 'That did not work. Try again.';

export function initJobs({ model, place }) {
  const jobs = [];
  let open = !isNarrow();
  let timer = 0;

  const bar = (label) => {
    const fill = h('i');
    return { el: h('div', { class: 'job-bar', role: 'progressbar', 'aria-label': label }, fill), set: (p) => { fill.style.transform = `scaleX(${p})`; } };
  };
  const title = h('span');
  const word = h('span', { class: 'job-toggle' });
  const all = bar('All pieces');
  const list = h('ul', { id: 'jobs-list' });
  const head = h('button', { type: 'button', class: 'jobs-head', 'aria-controls': 'jobs-list', onclick: () => { open = !open; draw(); } }, title, word, all.el);
  const live = h('span', { class: 'sr', role: 'status' });
  const panel = h('section', { id: 'jobs', 'aria-label': 'Pieces being modelled', hidden: true }, head, list, live);
  document.body.append(panel);
  // Leaves room under the side panel's own list, so nothing there ends up behind this one
  new ResizeObserver(() => document.documentElement.style.setProperty('--jobs-h', `${panel.offsetHeight}px`)).observe(panel);

  const count = (...states) => jobs.filter((j) => states.includes(j.state)).length;

  function draw() {
    const [running, waiting, ready, failed] = ['running', 'waiting', 'ready', 'failed'].map((s) => count(s));
    panel.hidden = !jobs.length;
    panel.classList.toggle('open', open);
    list.hidden = !open;
    head.setAttribute('aria-expanded', String(open));
    word.textContent = open ? 'Hide' : 'Show';
    const done = [ready && `${ready} ready`, failed && `${failed} not done`].filter(Boolean).join(', ');
    title.textContent = running || waiting ? `${running ? `Modelling ${running} of ${jobs.length}` : 'Waiting to try again'}${done ? `, ${done}` : ''}` : done;
    all.el.hidden = open || !(running || waiting);
    paint();
  }

  function paint() {
    const now = Date.now();
    for (const j of jobs) {
      if (j.state === 'running') {
        const x = Math.max((now - j.since) / j.secs / 1000, j.seen);
        j.p = Math.max(j.p, j.from + (j.upTo - j.from) * (1 - Math.exp(-1.5 * x)));
      }
      j.bar.set(j.p);
    }
    const live = jobs.filter((j) => j.state !== 'failed');
    all.set(live.reduce((s, j) => s + j.p, 0) / (live.length || 1));
    const busy = count('running') > 0;
    if (busy && !timer) timer = setInterval(paint, 400);
    if (!busy) { clearInterval(timer); timer = 0; }
  }

  const button = (label, onclick, kind = '') => h('button', { type: 'button', class: `btn small ${kind}`, onclick }, label);
  const BUTTONS = {
    waiting: (j) => [button('Stop', () => stop(j))],
    running: (j) => [button('Stop', () => stop(j))],
    ready: (j) => [button('Place', () => put(j), 'primary'), button('Dismiss', () => dismiss(j))],
    failed: (j) => [button('Try again', () => { j.p = 0; j.retried = false; set(j, 'waiting', 'Waiting'); pump(); }), button('Dismiss', () => dismiss(j))],
  };

  /** Moves a job to a state and redraws its row; keyboard focus stays in the row when its button goes. */
  function set(j, state, text) {
    if (state !== j.state) {
      const had = j.actions.contains(document.activeElement);
      j.state = state;
      j.actions.replaceChildren(...BUTTONS[state](j));
      for (const b of j.actions.children) b.setAttribute('aria-label', `${b.textContent}: ${j.name}`);
      if (had) j.actions.firstChild.focus();
    }
    j.row.dataset.state = state;
    j.word.textContent = text;
    j.bar.el.setAttribute('aria-valuetext', text);
    j.bar.el.hidden = state === 'ready' || state === 'failed';
    if (state !== 'ready') live.textContent = `${j.name}: ${text}`; // the toast says when it is ready
    draw();
  }

  function put(j) {
    if (isNarrow()) { open = false; draw(); head.focus(); } // so the room can be seen
    place(j.draft, j);
  }

  function stop(j) {
    clearTimeout(j.timer);
    j.held = false;
    j.ctl?.abort();
    set(j, 'failed', ERRORS.cancelled);
    pump();
  }

  function dismiss(j) {
    jobs.splice(jobs.indexOf(j), 1);
    j.row.remove();
    draw();
    if (jobs.length) head.focus();
  }

  function pump() {
    for (const j of jobs) if (j.state === 'waiting' && !j.held && count('running') < AT_ONCE) run(j);
  }

  async function run(j) {
    const ctl = j.ctl = new AbortController();
    j.step = (text, upTo, secs) => {
      if (ctl.signal.aborted) return;
      Object.assign(j, { from: j.p, upTo: Math.max(j.p, upTo), secs, since: Date.now(), seen: 0 });
      set(j, 'running', text);
    };
    j.step(j.door ? 'Studying the door' : 'Studying the piece', 0.3, 60);
    try {
      const { draft, pic, note } = await model(j, ctl.signal);
      if (ctl.signal.aborted) return;
      Object.assign(j, { draft, name: draft.name, photos: [], p: 1 });
      j.label.textContent = j.name;
      j.pic.replaceChildren(h('img', { src: pic, alt: '' }));
      set(j, 'ready', note);
      toast(j.door ? `${j.name} is in your doors` : `${j.name} is ready to place`);
    } catch (e) {
      if (ctl.signal.aborted) return;
      ctl.abort();
      if (e?.code === 'rate_limited' && !j.retried) {
        j.retried = j.held = true;
        j.timer = setTimeout(() => { j.held = false; pump(); }, RETRY_MS);
        set(j, 'waiting', 'Waiting');
      } else if (e?.code === 'not_granted') {
        for (const k of jobs) if (k.state === 'running' || k.state === 'waiting') { clearTimeout(k.timer); k.held = false; k.ctl?.abort(); set(k, 'failed', ERRORS.not_granted); }
      } else set(j, 'failed', messageOf(e));
    }
    pump();
  }

  return {
    add({ name, text, photos, size, door }) {
      const j = { name, text, photos, size, door, p: 0, bar: bar(name), label: h('strong', {}, name), word: h('span', { class: 'job-word' }), actions: h('div', { class: 'actions' }), pic: h('span', { class: 'job-pic' }, photos[0] && h('img', { src: photos[0], alt: '' })) };
      j.row = h('li', { class: 'job' }, j.pic, h('div', { class: 'job-text' }, j.label, j.word, j.bar.el), j.actions);
      jobs.push(j);
      list.append(j.row);
      set(j, 'waiting', 'Waiting');
      pump();
      j.row.scrollIntoView({ block: 'nearest' });
    },
  };
}
