/** Tiny DOM helpers shared by the panels. */
export const $ = (id) => document.getElementById(id);

/** h('button', {class:'btn', onclick}, 'Text', child) */
export function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') n[k] = v;
    else if (k === 'style') n.style.cssText = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return n;
}

export const select = (values, value, onchange, props = {}) =>
  h('select', { ...props, onchange: (e) => onchange(e.target.value) }, Object.entries(values).map(([k, label]) => h('option', { value: k, selected: k === String(value) }, label)));

export const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control);

let timer = 0;
export function toast(msg, ms = isNarrow() && msg.length < 70 ? 2200 : 3600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('long', msg.length > 70);
  t.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { t.hidden = true; }, ms);
}

export const readFile = (file, how = 'DataURL') => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r[`readAs${how}`](file);
});

export const loadImage = (src) => new Promise((res, rej) => {
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = () => rej(new Error('That picture could not be read.'));
  i.src = src;
});

export const isNarrow = () => window.matchMedia('(max-width: 899px)').matches;
