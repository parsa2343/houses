import { h } from './dom.js';

/** Pictures [{ n, img }] with their numbers in the corner, several on one sheet when there are more than Claude takes at once. */
export function numberedSheets(chosen, most) {
  const per = Math.ceil(chosen.length / most);
  const cols = per > 4 ? 3 : per > 1 ? 2 : 1;
  const out = [];
  for (let i = 0; i < chosen.length; i += per) {
    const set = chosen.slice(i, i + per);
    const rows = Math.ceil(set.length / cols);
    const one = per === 1 && set[0].img;
    const k = one ? Math.min(1, 1400 / Math.max(one.width, one.height)) : 1;
    const [cw, ch] = one ? [one.width * k, one.height * k] : [1500 / cols, 1125 / cols];
    const c = h('canvas', { width: Math.round(cw * cols), height: Math.round(ch * rows) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    set.forEach(({ img, n }, j) => {
      const s = Math.min(cw / img.width, ch / img.height);
      const [x, y] = [(j % cols) * cw, Math.floor(j / cols) * ch];
      g.drawImage(img, x + (cw - img.width * s) / 2, y + (ch - img.height * s) / 2, img.width * s, img.height * s);
      g.fillStyle = '#14573f'; g.fillRect(x, y, n > 99 ? 58 : 44, 34);
      g.fillStyle = '#fff'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), x + (n > 99 ? 29 : 22), y + 18);
    });
    out.push(new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88)));
  }
  return Promise.all(out);
}
