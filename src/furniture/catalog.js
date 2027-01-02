/**
 * Parametric furniture catalogue. Every model is a function of its real size and options, so a
 * wider sofa gains cushion width, not fatter legs. See parts.js for the part format.
 */

import * as fx from './fixtures.js';
import { PLANTS, POTS, plant } from './plants.js';
import { box, cyl, tube } from './parts.js';
import { stairs } from './stairs.js';

const lerp = (a, b, t) => a + (b - a) * t;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const rnd = (seed) => { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const S = (kind, color, label) => ({ kind, color, label });
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

const OAK = '#b98d5e';
const WALNUT = '#6f4a32';
const BLACK = '#232325';
const WHITE = '#f3f1ec';
const BRASS = '#b8935a';
const STEEL = '#c3c6c9';

// ---------------------------------------------------------------- shared pieces

function legs(style, w, d, h, { inset = 0.07, m = 'legs', z0 = -d / 2, x0 = 0 } = {}) {
  if (h < 0.01) return [];
  if (style === 'plinth') return [box(m, x0 - w / 2 + 0.05, x0 + w / 2 - 0.05, 0, h, z0 + 0.05, z0 + d - 0.05)];
  if (style === 'sled') {
    return [-1, 1].map((s) => {
      const x = x0 + s * (w / 2 - inset);
      return tube(m, [[x, h, z0 + inset], [x, 0.01, z0 + inset], [x, 0.01, z0 + d - inset], [x, h, z0 + d - inset]], 0.01, { straight: true });
    });
  }
  return CORNERS.map(([sx, sz]) => {
    const x = x0 + sx * (w / 2 - inset);
    const z = z0 + d / 2 + sz * (d / 2 - inset);
    if (style === 'block') return box(m, x - 0.03, x + 0.03, 0, h, z - 0.03, z + 0.03);
    if (style === 'metal') return cyl(m, x, z, 0, h, 0.024);
    if (style === 'round') return cyl(m, x, z, 0, h, 0.05);
    const k = Math.min(0.05, h * 0.16); // splayed taper
    return { s: 'cyl', m, p: [x + (sx * k) / 2, h / 2, z + (sz * k) / 2], d: [0.042, h, 0.042], taper: 0.55, rot: [(-sz * k * 57.3) / h, 0, (sx * k * 57.3) / h] };
  });
}

/** Framed door or drawer front with an optional handle, facing +z at depth z. */
function front(x0, x1, y0, y1, z, { handle = 'bar', vertical = false, m = 'front', style = 'slab', hx = null } = {}) {
  const g = 0.0018;
  const out = [box(m, x0 + g, x1 - g, y0 + g, y1 - g, z - 0.018, z, { r: 0.0015 })];
  if (style === 'shaker') {
    const f = Math.min(0.055, (x1 - x0) * 0.2, (y1 - y0) * 0.28);
    out[0] = box(m, x0 + g + 0.01, x1 - g - 0.01, y0 + g + 0.01, y1 - g - 0.01, z - 0.018, z - 0.008);
    out.push(
      box(m, x0 + g, x0 + f, y0 + g, y1 - g, z - 0.018, z), box(m, x1 - f, x1 - g, y0 + g, y1 - g, z - 0.018, z),
      box(m, x0 + f, x1 - f, y0 + g, y0 + f, z - 0.018, z), box(m, x0 + f, x1 - f, y1 - f, y1 - g, z - 0.018, z),
    );
  }
  const cx = hx ?? (x0 + x1) / 2;
  const cy = vertical ? (y0 + y1) / 2 : Math.min(y1 - 0.04, (y0 + y1) / 2 + 0.0);
  if (handle === 'bar') {
    const L = Math.min(0.16, (vertical ? y1 - y0 : x1 - x0) * 0.5);
    out.push(vertical
      ? box('handle', cx - 0.005, cx + 0.005, cy - L / 2, cy + L / 2, z + 0.014, z + 0.024)
      : box('handle', cx - L / 2, cx + L / 2, cy - 0.005, cy + 0.005, z + 0.014, z + 0.024));
    for (const k of [-0.38, 0.38]) {
      out.push(vertical
        ? box('handle', cx - 0.004, cx + 0.004, cy + L * k - 0.004, cy + L * k + 0.004, z, z + 0.015)
        : box('handle', cx + L * k - 0.004, cx + L * k + 0.004, cy - 0.004, cy + 0.004, z, z + 0.015));
    }
  } else if (handle === 'knob') out.push({ s: 'sph', m: 'handle', p: [cx, cy, z + 0.012], d: [0.026, 0.026, 0.024] });
  return out;
}

const carcass = (w, d, y0, y1, { t = 0.018, m = 'main', back = true, front: zf = d / 2 } = {}) => [
  box(m, -w / 2, -w / 2 + t, y0, y1, -d / 2, zf, { r: 0.0015 }),
  box(m, w / 2 - t, w / 2, y0, y1, -d / 2, zf, { r: 0.0015 }),
  box(m, -w / 2 + t, w / 2 - t, y0, y0 + t, -d / 2, zf, { r: 0.0015 }),
  box(m, -w / 2 + t, w / 2 - t, y1 - t, y1, -d / 2, zf, { r: 0.0015 }),
  ...(back ? [box(m, -w / 2 + t, w / 2 - t, y0 + t, y1 - t, -d / 2, -d / 2 + 0.006)] : []),
];

// ---------------------------------------------------------------- sofas and chairs

function sofa(w, d, h, o) {
  const lh = o.legs === 'plinth' ? 0.04 : Math.min(0.15, h * 0.17);
  const seat = Math.min(0.45, h * 0.54);
  const base = lh + (seat - lh) * 0.42;
  const aw = { track: 0.14, rolled: 0.2, wood: 0.075, slope: 0.11, pillow: 0.24, none: 0 }[o.arms] * Math.min(1, w / 1.4);
  const armTop = o.arms === 'rolled' ? h * 0.74 : o.arms === 'pillow' ? h * 0.72 : Math.min(h * 0.78, seat + 0.2);
  const bd = 0.15;
  const n = Number(o.seats);
  const in0 = -w / 2 + aw;
  const inW = w - aw * 2;
  const P = [];
  if (o.arms === 'wood') {
    // A show-wood frame: slim posts, a flat rest over them, rails under loose cushions that lean back
    const iw = w - 0.11;
    const sh = Math.min(seat, 0.42);
    const ay = Math.min(h * 0.73, sh + 0.19);
    for (const s of [-1, 1]) {
      const x = s * (w / 2 - 0.032);
      P.push(tube('legs', [[x, 0.012, d / 2 - 0.05], [x, sh * 0.6, d / 2 - 0.075], [x, ay - 0.014, d / 2 - 0.1]], 0.0165), tube('legs', [[x, 0.012, -d / 2 + 0.03], [x, sh * 0.7, -d / 2 + 0.14], [x, ay - 0.014, -d / 2 + 0.16]], 0.0165));
      P.push(box('legs', s * (w / 2 - 0.064), s * (w / 2), ay - 0.024, ay, -d / 2 + 0.1, d / 2 - 0.01, { r: 0.011 }), box('legs', x - 0.011, x + 0.011, sh - 0.19, sh - 0.135, -d / 2 + 0.12, d / 2 - 0.08, { r: 0.005 }));
    }
    P.push(box('legs', -iw / 2, iw / 2, sh - 0.185, sh - 0.14, d / 2 - 0.1, d / 2 - 0.078, { r: 0.005 }), box('legs', -iw / 2, iw / 2, sh - 0.2, sh - 0.155, -d / 2 + 0.13, -d / 2 + 0.152, { r: 0.005 }));
    const H = h - sh + 0.09;
    const back = (z, t) => ({ p: [0, sh - 0.07 + H / 2, z], d: [iw - 0.01, H, t], rot: [-13, 0, 0] });
    for (const i of range(n)) {
      const cx = -iw / 2 + (iw / n) * (i + 0.5);
      P.push(box('main', cx - iw / n / 2 + 0.004, cx + iw / n / 2 - 0.004, sh - 0.14, sh, -d / 2 + 0.2, d / 2 - 0.02, { r: 0.04, puff: 0.16 }));
      const b = back(-d / 2 + 0.165, 0.125);
      P.push({ s: 'box', m: 'main', ...b, p: [cx, b.p[1], b.p[2]], d: [iw / n - 0.01, H, 0.125], r: 0.045, puff: 0.14 });
    }
    return P;
  }
  P.push(box('main', in0 - 0.01, -in0 + 0.01, lh, base, -d / 2 + 0.03, d / 2 - 0.02, { r: 0.012 }));
  const backTop = o.back === 'cushion' ? h - 0.09 : h;
  P.push(box('main', in0 - (o.arms === 'none' ? 0 : 0.01), -in0 + (o.arms === 'none' ? 0 : 0.01), lh, backTop, -d / 2, -d / 2 + bd, { r: 0.045 }));
  for (const s of [-1, 1]) {
    if (!aw) break;
    const a = s * (w / 2 - aw);
    const b = s * (w / 2);
    const [x0, x1] = [Math.min(a, b), Math.max(a, b)];
    if (o.arms === 'wood') {
      // An open frame: a post at the front and back, and a flat rest across them
      const x = (x0 + x1) / 2;
      const y = Math.min(h * 0.74, seat + 0.17);
      P.push(box('legs', x - 0.017, x + 0.017, 0, y - 0.02, d / 2 - 0.1, d / 2 - 0.06, { r: 0.008 }), box('legs', x - 0.017, x + 0.017, 0, y - 0.02, -d / 2 + 0.09, -d / 2 + 0.13, { r: 0.008 }));
      P.push(box('legs', x - 0.032, x + 0.032, y - 0.024, y, -d / 2 + 0.03, d / 2 - 0.02, { r: 0.01 }), box('legs', x - 0.013, x + 0.013, lh + 0.04, lh + 0.1, -d / 2 + 0.1, d / 2 - 0.08, { r: 0.006 }));
    } else if (o.arms === 'rolled') {
      P.push(box('main', x0 + 0.025, x1 - 0.025, lh, armTop - 0.09, -d / 2, d / 2 - 0.015, { r: 0.02 }));
      P.push({ s: 'cyl', m: 'main', p: [(x0 + x1) / 2, armTop - 0.09, 0], d: [aw, d, 0.18], rot: [90, 0, 0], r: 0.02 });
    } else if (o.arms === 'slope') {
      const y = armTop;
      P.push({ s: 'ext', m: 'main', plane: 'zy', p: [(x0 + x1) / 2, 0, 0], t: aw, r: 0.02, pts: [[-d / 2, lh], [d / 2 - 0.01, lh], [d / 2, y - 0.07], [d / 2 - 0.06, y - 0.03], [-d / 2 + 0.2, Math.min(h * 0.92, y + 0.1)], [-d / 2, h * 0.94]] });
    } else P.push(box('main', x0, x1, lh, armTop, -d / 2, d / 2, { r: o.arms === 'pillow' ? 0.08 : 0.03, puff: o.arms === 'pillow' ? 0.3 : 0 }));
  }
  const cw = inW / n;
  const zb = -d / 2 + bd;
  const backT = o.back === 'cushion' ? 0.17 : 0;
  for (const i of range(n)) {
    const x0 = in0 + cw * i + 0.004;
    const x1 = x0 + cw - 0.008;
    P.push(box('main', x0, x1, base, seat, zb + 0.005, d / 2, { r: 0.035, puff: 0.22 }));
    if (backT) {
      const H = h - seat + 0.02;
      P.push({ s: 'box', m: 'main', p: [(x0 + x1) / 2, seat + H / 2 - 0.02, zb + backT / 2 + 0.025], d: [x1 - x0 - 0.01, H, backT], r: 0.055, puff: 0.12, rot: [-7, 0, 0] });
    }
  }
  if (o.back === 'tufted') {
    const cols = Math.max(4, Math.round(inW / 0.17));
    for (const r of range(3)) {
      for (const c of range(cols + (r % 2 ? 0 : 1))) {
        const x = lerp(in0 + 0.06, -in0 - 0.06, (c + (r % 2 ? 0.5 : 0)) / cols);
        P.push({ s: 'sph', m: 'main', p: [x, lerp(seat + 0.08, h - 0.07, r / 2), zb + 0.004], d: [0.03, 0.03, 0.018] });
      }
    }
    for (const c of range(cols)) {
      const x = lerp(in0 + 0.02, -in0 - 0.02, (c + 0.5) / cols);
      P.push(box('main', x - inW / cols / 2 + 0.002, x + inW / cols / 2 - 0.002, seat - 0.02, h - 0.02, zb - 0.05, zb + 0.022, { r: 0.034 }));
    }
  }
  if (o.pillows === 'yes') {
    const e = Math.min(0.44, h - seat + 0.06);
    for (const s of [-1, 1]) P.push({ s: 'box', m: s < 0 ? 'accent' : 'accent2', p: [s * (inW / 2 - e / 2 - 0.02), seat + e / 2 - 0.02, zb + backT + 0.12], d: [e, e, 0.13], r: 0.06, puff: 0.2, rot: [-18, -s * 14, 0] });
  }
  P.push(...legs(o.legs, w, d, lh));
  return P;
}

function sectional(w, d, h, o) {
  const main = Math.min(0.98, d * 0.62);
  const cw = Math.min(1.05, w * 0.4);
  const P = sofa(w, main, h, { ...o, seats: o.seats }).map((p) => shift(p, 0, 0, -(d - main) / 2));
  const lh = o.legs === 'plinth' ? 0.04 : Math.min(0.15, h * 0.17);
  const seat = Math.min(0.45, h * 0.54);
  const base = lh + (seat - lh) * 0.42;
  const x0 = -w / 2;
  const zs = -d / 2 + main - 0.03;
  P.push(box('main', x0, x0 + cw, lh, base, zs, d / 2 - 0.01, { r: 0.012 }));
  P.push(box('main', x0 + 0.002, x0 + cw, base, seat, zs, d / 2, { r: 0.035, puff: 0.18 }));
  P.push(...legs(o.legs, cw, 0.3, lh, { x0: x0 + cw / 2, z0: d / 2 - 0.3 }));
  return o.side === 'right' ? P.map(mirror) : P;
}

const shift = (p, x, y, z) => ({ ...p, p: [(p.p?.[0] || 0) + x, (p.p?.[1] || 0) + y, (p.p?.[2] || 0) + z] });
function mirror(p) {
  const q = { ...p, p: [-(p.p?.[0] || 0), p.p?.[1] || 0, p.p?.[2] || 0] };
  if (p.rot) q.rot = [p.rot[0], -p.rot[1], -p.rot[2]];
  if (p.s === 'tube') q.pts = p.pts.map(([x, y, z]) => [-x, y, z]);
  if (p.s === 'ext' && p.plane !== 'zy') q.pts = p.pts.map(([x, y]) => [-x, y]);
  return q;
}

function curvedSofa(w, d, h) {
  const arc = (r0, r1, n = 22, a = 1.0) => {
    const R = w / 2 / Math.sin(a);
    const cz = -d / 2 + R * 1.0;
    const pt = (r, t) => [Math.sin(t) * (R - r), cz - Math.cos(t) * (R - r)];
    const out = [];
    for (const i of range(n + 1)) out.push(pt(r0, lerp(-a, a, i / n)));
    for (const i of range(n + 1)) out.push(pt(r1, lerp(a, -a, i / n)));
    return out;
  };
  const deep = Math.min(d * 0.68, 0.95);
  return [
    { s: 'ext', m: 'legs', plane: 'xz', p: [0, 0.02, 0], t: 0.04, pts: arc(0.08, deep - 0.08) },
    { s: 'ext', m: 'main', plane: 'xz', p: [0, 0.23, 0], t: 0.38, r: 0.07, pts: arc(0.05, deep) },
    { s: 'ext', m: 'main', plane: 'xz', p: [0, (h + 0.05) / 2, 0], t: h - 0.05, r: 0.08, pts: arc(0, 0.26) },
  ];
}

function loungeChair(w, d, h) {
  // Moulded-ply shells with leather cushions on a five-star base
  const P = [];
  const shell = (cx, cy, cz, W, L, rx) => {
    P.push({ s: 'box', m: 'shell', p: [cx, cy, cz], d: [W, 0.03, L], r: 0.014, rot: [rx, 0, 0] });
    const a = (rx * Math.PI) / 180;
    P.push({ s: 'box', m: 'main', p: [cx, cy + Math.cos(a) * 0.06, cz + Math.sin(a) * 0.06], d: [W - 0.06, 0.1, L - 0.05], r: 0.045, puff: 0.3, rot: [rx, 0, 0] });
  };
  const sw = w - 0.16;
  shell(0, 0.33, 0.13, sw, d * 0.68, -10);
  shell(0, 0.33 + (h - 0.33) * 0.36, -d * 0.29, sw, (h - 0.33) * 0.5, 66);
  shell(0, 0.33 + (h - 0.33) * 0.8, -d * 0.42, sw, (h - 0.33) * 0.36, 70);
  for (const s of [-1, 1]) {
    P.push(box('main', s > 0 ? w / 2 - 0.1 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.1, 0.5, 0.56, -d * 0.22, d * 0.2, { r: 0.028 }));
    P.push(box('shell', s > 0 ? w / 2 - 0.09 : -w / 2 + 0.02, s > 0 ? w / 2 - 0.02 : -w / 2 + 0.09, 0.34, 0.5, -d * 0.2, -d * 0.05, { r: 0.01 }));
  }
  P.push(cyl('base', 0, 0, 0.05, 0.31, 0.05));
  for (const i of range(5)) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    P.push(tube('base', [[0, 0.075, 0], [Math.cos(a) * 0.3, 0.017, Math.sin(a) * 0.3]], 0.017));
  }
  return P;
}

function shellChair(w, d, h, o) {
  const seat = h * 0.55;
  const P = [];
  // Seat and back as one shell built from overlapping curved slats
  const prof = [[d * 0.46, seat - 0.02], [d * 0.3, seat - 0.005], [0, seat - 0.03], [-d * 0.22, seat - 0.005], [-d * 0.34, seat + 0.08], [-d * 0.42, seat + (h - seat) * 0.55], [-d * 0.48, h]];
  const in_ = prof.map(([z, y], i) => (i < 3 ? [z, y - 0.016] : i === 3 ? [z - 0.012, y - 0.014] : [z - 0.016, y])).reverse();
  const cw = w * 0.94;
  P.push({ s: 'ext', m: 'main', plane: 'zy', p: [0, 0, 0], t: cw * 0.86, r: 0.006, smooth: true, pts: [...prof, ...in_] });
  for (const s of [-1, 1]) P.push(tube('main', [[s * cw * 0.42, seat - 0.005, d * 0.42], [s * cw * 0.47, seat + 0.03, d * 0.1], [s * cw * 0.5, seat + 0.1, -d * 0.2], [s * cw * 0.46, h - 0.1, -d * 0.44], [s * cw * 0.36, h - 0.01, -d * 0.47]], 0.012));
  if (o.base === 'dowel') {
    for (const [sx, sz] of CORNERS) P.push(tube('legs', [[sx * w * 0.2, seat - 0.05, sz * d * 0.16], [sx * w * 0.45, 0.0, sz * d * 0.45]], 0.014));
    P.push(tube('frame', [[-w * 0.3, seat * 0.55, -d * 0.26], [w * 0.3, seat * 0.55, d * 0.26]], 0.004), tube('frame', [[w * 0.3, seat * 0.55, -d * 0.26], [-w * 0.3, seat * 0.55, d * 0.26]], 0.004));
  } else {
    P.push(cyl('frame', 0, 0, 0.03, seat - 0.04, 0.045), { s: 'cyl', m: 'frame', p: [0, 0.015, 0], d: [w * 0.85, 0.03, w * 0.85], r: 0.01 });
  }
  return P;
}

function woodChair(w, d, h, o) {
  const seat = Math.min(0.46, h * 0.57);
  const P = [];
  const L = 0.034;
  for (const s of [-1, 1]) {
    P.push({ s: 'cyl', m: 'main', p: [s * (w / 2 - 0.03), seat / 2, d / 2 - 0.035], d: [L, seat, L], taper: 0.7 });
    P.push(tube('main', [[s * (w / 2 - 0.035), 0.01, -d / 2 + 0.02], [s * (w / 2 - 0.035), seat, -d / 2 + 0.05], [s * (w / 2 - 0.045), h - 0.02, -d / 2 + 0.018]], L / 2));
    P.push(box('main', s * (w / 2 - 0.04) - 0.01, s * (w / 2 - 0.04) + 0.01, seat - 0.07, seat - 0.025, -d / 2 + 0.04, d / 2 - 0.04));
  }
  P.push(box('main', -w / 2 + 0.04, w / 2 - 0.04, seat - 0.07, seat - 0.025, d / 2 - 0.045, d / 2 - 0.025));
  if (o.seat === 'cord') {
    P.push(box('seat', -w / 2 + 0.015, w / 2 - 0.015, seat - 0.03, seat, -d / 2 + 0.05, d / 2 - 0.01, { r: 0.012 }));
  } else if (o.seat === 'padded') {
    P.push(box('seat', -w / 2 + 0.01, w / 2 - 0.01, seat - 0.035, seat + 0.03, -d / 2 + 0.05, d / 2, { r: 0.022, puff: 0.3 }));
  } else P.push(box('main', -w / 2 + 0.01, w / 2 - 0.01, seat - 0.028, seat, -d / 2 + 0.045, d / 2, { r: 0.01 }));
  const zb = -d / 2 + 0.03;
  if (o.back === 'wishbone') {
    const y = h * 0.93;
    P.push(tube('main', [[-w / 2 + 0.02, y - 0.05, d * 0.12], [-w / 2 + 0.015, y - 0.015, -d * 0.2], [-w * 0.28, y, -d / 2 + 0.03], [0, y + 0.01, -d / 2 + 0.018], [w * 0.28, y, -d / 2 + 0.03], [w / 2 - 0.015, y - 0.015, -d * 0.2], [w / 2 - 0.02, y - 0.05, d * 0.12]], 0.017));
    P.push(tube('main', [[0, seat, zb + 0.02], [0, lerp(seat, y, 0.4), zb], [-w * 0.13, y, zb - 0.005]], 0.011), tube('main', [[0, lerp(seat, y, 0.4), zb], [w * 0.13, y, zb - 0.005]], 0.011));
  } else if (o.back === 'spindle') {
    P.push(box('main', -w / 2 + 0.02, w / 2 - 0.02, h - 0.07, h, zb - 0.026, zb + 0.004, { r: 0.012 }));
    for (const i of range(5)) { const x = lerp(-w / 2 + 0.1, w / 2 - 0.1, i / 4); P.push(tube('main', [[x, seat - 0.01, zb + 0.02], [x, h - 0.05, zb - 0.01]], 0.007)); }
  } else {
    for (const [a, b] of [[0.52, 0.68], [0.8, 1]]) P.push(box('main', -w / 2 + 0.03, w / 2 - 0.03, lerp(seat, h, a), lerp(seat, h, b), zb - 0.02, zb, { r: 0.008 }));
  }
  return P;
}

function upholsteredChair(w, d, h, o) {
  const seat = Math.min(0.49, h * 0.58);
  const lh = seat - 0.12;
  return [
    ...legs(o.legs, w * 0.92, d * 0.9, lh, { inset: 0.045, z0: -d / 2 + 0.03 }),
    box('main', -w / 2, w / 2, lh, seat, -d / 2 + 0.05, d / 2, { r: 0.04, puff: 0.25 }),
    { s: 'box', m: 'main', p: [0, (seat + h) / 2 - 0.02, -d / 2 + 0.065], d: [w * 0.96, h - seat + 0.06, 0.085], r: 0.04, puff: 0.12, rot: [-6, 0, 0] },
  ];
}

function stool(w, d, h, o) {
  const P = [];
  const back = o.back === 'low' ? Math.min(0.24, h * 0.26) : 0;
  const seat = h - back;
  P.push({ s: 'box', m: 'main', p: [0, seat - 0.035, 0], d: [w * 0.92, 0.07, d * 0.9], r: 0.03, puff: 0.25 });
  if (o.back === 'strap') return frameSeat(w, d, h, h - 0.24);
  if (back) P.push({ s: 'ext', m: 'main', plane: 'xz', p: [0, h - 0.1, 0], t: 0.2, r: 0.015, pts: arcBand(w / 2, d / 2, 0.035) });
  for (const [sx, sz] of CORNERS) P.push(tube('legs', [[sx * w * 0.34, seat - 0.06, sz * d * 0.32], [sx * (w / 2 - 0.013), 0.01, sz * (d / 2 - 0.013)]], 0.012));
  const k = 0.72;
  const x = lerp(w * 0.34, w / 2, k);
  const z = lerp(d * 0.32, d / 2, k);
  P.push(tube('legs', [[-x, seat * 0.29, -z], [x, seat * 0.29, -z], [x, seat * 0.29, z], [-x, seat * 0.29, z]], 0.008, { closed: true, straight: true }));
  return P;
}
/** A thin round steel frame with a leather seat and a strap of the same across the back. */
function frameSeat(w, d, h, seat) {
  const [x, z, r] = [w / 2 - 0.011, d / 2 - 0.011, 0.01];
  const P = [{ s: 'box', m: 'main', p: [0, seat - 0.02, 0.01], d: [w * 0.94, 0.04, d * 0.86], r: 0.018, puff: 0.15 }, { s: 'ext', m: 'main', plane: 'xz', p: [0, h - 0.065, 0], t: 0.13, r: 0.012, pts: arcBand(w / 2 - 0.02, d / 2 - 0.004, 0.022, Math.PI * 1.14, Math.PI * 1.86) }];
  for (const s of [-1, 1]) P.push(tube('legs', [[s * w * 0.4, seat - 0.045, z * 0.8], [s * x, r, z]], r), tube('legs', [[s * x, r, -z], [s * w * 0.42, seat - 0.03, -z * 0.84], [s * w * 0.4, h - 0.02, -z * 0.76]], r), tube('legs', [[s * w * 0.41, seat - 0.046, z * 0.8], [s * w * 0.41, seat - 0.046, -z * 0.84]], r * 0.8));
  const y = seat > 0.55 ? seat * 0.3 : 0.16;
  P.push(tube('legs', [[-w * 0.46, y, -z * 0.94], [w * 0.46, y, -z * 0.94]], r * 0.8), tube('legs', [[-w * 0.46, y, z * 0.94], [w * 0.46, y, z * 0.94]], r * 0.8), ...[-1, 1].map((s) => tube('legs', [[s * w * 0.46, y, -z * 0.94], [s * w * 0.46, y, z * 0.94]], r * 0.8)));
  return P;
}
/** Curved band around the back half of an ellipse, for wrap backs. */
function arcBand(rx, rz, t, a0 = Math.PI * 1.02, a1 = Math.PI * 1.98) {
  const f = (r) => (i) => { const a = lerp(a0, a1, i / 18); return [Math.cos(a) * (rx - r), Math.sin(a) * (rz - r)]; };
  return [...range(19).map(f(0)), ...range(19).reverse().map(f(t))];
}

function officeChair(w, d, h) {
  const seat = 0.48;
  const P = [cyl('base', 0, 0, 0.1, seat - 0.06, 0.055), cyl('base', 0, 0, 0.08, 0.2, 0.075)];
  for (const i of range(5)) {
    const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
    const r = Math.min(w, d) / 2 - 0.03;
    P.push(tube('base', [[0, 0.12, 0], [Math.cos(a) * r, 0.075, Math.sin(a) * r]], 0.019));
    P.push({ s: 'cyl', m: 'wheels', p: [Math.cos(a) * r, 0.028, Math.sin(a) * r], d: [0.056, 0.045, 0.056], rot: [0, (-a * 180) / Math.PI, 90] });
  }
  const sw = w * 0.76;
  P.push(box('main', -sw / 2, sw / 2, seat - 0.05, seat + 0.03, -d * 0.32, d * 0.38, { r: 0.035, puff: 0.3 }));
  P.push({ s: 'box', m: 'main', p: [0, (seat + h) / 2 + 0.05, -d * 0.36], d: [sw * 0.94, h - seat - 0.1, 0.05], r: 0.024, puff: 0.2, rot: [-8, 0, 0] });
  P.push(tube('base', [[0, seat - 0.05, -d * 0.1], [0, seat - 0.03, -d * 0.4], [0, seat + 0.25, -d * 0.4]], 0.018));
  for (const s of [-1, 1]) {
    P.push(tube('base', [[s * sw * 0.4, seat - 0.03, 0], [s * (w / 2 - 0.04), seat, 0], [s * (w / 2 - 0.04), seat + 0.2, -0.02]], 0.013));
    P.push(box('wheels', s * (w / 2 - 0.04) - 0.04, s * (w / 2 - 0.04) + 0.04, seat + 0.2, seat + 0.23, -0.16, 0.1, { r: 0.012 }));
  }
  return P;
}

const pouf = (w, d, h) => [{ s: 'cyl', m: 'main', p: [0, h / 2, 0], d: [w, h, d], r: Math.min(h * 0.3, 0.1) }];
const ottoman = (w, d, h, o) => {
  const lh = o.legs === 'plinth' ? 0.03 : h * 0.28;
  return [...legs(o.legs, w, d, lh, { inset: 0.05 }), box('main', -w / 2, w / 2, lh, h, -d / 2, d / 2, { r: 0.04, puff: 0.18 })];
};
function bench(w, d, h, o) {
  const pad = o.pad === 'yes' ? 0.06 : 0;
  const P = [box('main', -w / 2, w / 2, h - pad - 0.03, h - pad, -d / 2, d / 2, { r: 0.004 }), ...legs(o.legs, w, d, h - pad - 0.03, { inset: 0.075 })];
  if (pad) P.push(box('seat', -w / 2 + 0.004, w / 2 - 0.004, h - pad, h, -d / 2 + 0.004, d / 2 - 0.004, { r: 0.022, puff: 0.2 }));
  return P;
}

// ---------------------------------------------------------------- tables

function tableTop(shape, w, d, y0, y1) {
  if (shape === 'round') return { s: 'cyl', m: 'top', p: [0, (y0 + y1) / 2, 0], d: [w, y1 - y0, d], r: 0.006 };
  if (shape === 'pill') {
    // A full oval, a little squarer than an ellipse
    const pts = range(56).map((i) => { const a = (i / 56) * Math.PI * 2; const [c, s] = [Math.cos(a), Math.sin(a)]; return [(w / 2) * Math.sign(c) * Math.abs(c) ** 0.84, (d / 2) * Math.sign(s) * Math.abs(s) ** 0.84]; });
    return { s: 'ext', m: 'top', plane: 'xz', p: [0, (y0 + y1) / 2, 0], t: y1 - y0, r: 0.007, smooth: true, pts };
  }
  return box('top', -w / 2, w / 2, y0, y1, -d / 2, d / 2, { r: 0.004 });
}

function table(w, d, h, o) {
  const t = o.top === 'thick' ? 0.05 : 0.028;
  const P = [tableTop(o.shape || 'rect', w, d, h - t, h)];
  const y = h - t;
  const round = o.shape === 'round' || o.shape === 'pill';
  // Under a round or oval top the legs stand in from the corners, so that it covers them
  const iw = round ? w * (o.shape === 'pill' ? 0.8 : 0.78) : w;
  const id = round ? d * (o.shape === 'pill' ? 0.8 : 0.78) : d;
  if (o.base === 'pedestal') {
    P.push({ s: 'lathe', m: 'legs', p: [0, 0, 0], pts: [[0, 0], [Math.min(w, d) * 0.31, 0], [Math.min(w, d) * 0.3, 0.012], [Math.min(w, d) * 0.16, 0.035], [0.05, 0.12], [0.035, y * 0.5], [0.05, y * 0.86], [0.13, y], [0, y]] });
  } else if (o.base === 'trestle') {
    for (const s of [-1, 1]) {
      const x = s * (w * 0.32);
      P.push(tube('legs', [[x, y - 0.02, -0.05], [x, 0.03, -d * 0.38]], 0.026), tube('legs', [[x, y - 0.02, 0.05], [x, 0.03, d * 0.38]], 0.026), box('legs', x - 0.03, x + 0.03, y - 0.05, y, -d * 0.36, d * 0.36));
    }
    P.push(box('legs', -w * 0.32, w * 0.32, y * 0.5 - 0.03, y * 0.5 + 0.03, -0.018, 0.018));
  } else if (o.base === 'slab') {
    for (const s of [-1, 1]) P.push(box('legs', s * w * 0.3 - 0.04, s * w * 0.3 + 0.04, 0, y, -d * 0.36, d * 0.36, { r: 0.006 }));
  } else if (o.base === 'drum') {
    P.push({ s: 'cyl', m: 'legs', p: [0, y / 2, 0], d: [w * 0.62, y, d * 0.62], r: 0.01 });
  } else {
    P.push(...legs(o.base, iw, id, y, { inset: 0.06 }));
    if (!round && h > 0.6 && o.base !== 'metal' && o.base !== 'sled') {
      for (const s of [-1, 1]) {
        P.push(box('legs', -w / 2 + 0.09, w / 2 - 0.09, y - 0.07, y, s * (d / 2 - 0.07) - 0.01, s * (d / 2 - 0.07) + 0.01));
        P.push(box('legs', s * (w / 2 - 0.07) - 0.01, s * (w / 2 - 0.07) + 0.01, y - 0.07, y, -d / 2 + 0.09, d / 2 - 0.09));
      }
    }
  }
  if (o.shelf === 'yes') P.push(box('top', -iw / 2 + 0.05, iw / 2 - 0.05, h * 0.28, h * 0.28 + 0.018, -id / 2 + 0.05, id / 2 - 0.05));
  return P;
}

function desk(w, d, h, o) {
  const P = [box('top', -w / 2, w / 2, h - 0.026, h, -d / 2, d / 2, { r: 0.003 })];
  const y = h - 0.026;
  const uw = Math.min(0.42, w * 0.32);
  if (o.drawers === 'pedestal') {
    const c = [...carcass(uw, d - 0.04, 0, y), ...range(3).flatMap((i) => front(-uw / 2 + 0.004, uw / 2 - 0.004, lerp(0.01, y, i / 3), lerp(0.01, y, (i + 1) / 3), (d - 0.04) / 2 + 0.018))].map((p) => ({ ...p, m: p.m === 'main' ? 'front' : p.m }));
    P.push(...c.map((p) => shift(p, w / 2 - uw / 2 - 0.01, 0, 0)));
    for (const z of [-1, 1]) P.push(cyl('legs', -w / 2 + 0.06, z * (d / 2 - 0.06), 0, y, 0.035));
  } else {
    P.push(...legs(o.base, w, d, y, { inset: 0.06 }));
    if (o.drawers === 'slim') {
      const n = Math.max(1, Math.round(w / 0.6));
      const iw = w - 0.2;
      P.push(box('front', -iw / 2, iw / 2, y - 0.1, y, -d / 2 + 0.06, d / 2 - 0.05));
      for (const i of range(n)) P.push(...front(-iw / 2 + (iw / n) * i, -iw / 2 + (iw / n) * (i + 1), y - 0.1, y, d / 2 - 0.032, { handle: 'knob' }));
    }
  }
  return P;
}

// ---------------------------------------------------------------- beds

function bed(w, d, h, o) {
  const mt = 0.25;
  const plat = o.base === 'storage' ? 0.34 : 0.28;
  const hb = o.head === 'none' ? 0 : o.head === 'channel' ? 0.1 : 0.06;
  const zf = d / 2;
  const zh = -d / 2 + hb;
  const top = plat - 0.06 + mt;
  const P = [];
  if (o.head === 'channel') {
    const n = Math.max(5, Math.round(w / 0.16));
    P.push(box('frame', -w / 2, w / 2, 0.02, h - 0.01, -d / 2, -d / 2 + 0.05, { r: 0.02 }));
    for (const i of range(n)) P.push(box('frame', lerp(-w / 2, w / 2, i / n) + 0.001, lerp(-w / 2, w / 2, (i + 1) / n) - 0.001, 0.1, h, -d / 2 + 0.02, zh, { r: 0.035 }));
  } else if (o.head === 'panel') P.push(box('frame', -w / 2, w / 2, 0, h, -d / 2, zh, { r: 0.006 }));
  else if (o.head === 'slatted') {
    P.push(box('frame', -w / 2, w / 2, h - 0.08, h, -d / 2 + 0.01, zh - 0.01, { r: 0.01 }));
    for (const s of [-1, 1]) P.push(box('frame', s * (w / 2) - (s > 0 ? 0.06 : 0), s * (w / 2) + (s > 0 ? 0 : 0.06), 0, h, -d / 2, zh, { r: 0.008 }));
    const n = Math.round(w / 0.12);
    for (const i of range(n)) { const x = lerp(-w / 2 + 0.1, w / 2 - 0.1, i / (n - 1)); P.push(box('frame', x - 0.016, x + 0.016, plat - 0.1, h - 0.07, -d / 2 + 0.02, zh - 0.02)); }
  }
  if (o.base === 'storage') {
    P.push(box('frame', -w / 2, w / 2, 0, plat, zh, zf, { r: 0.006 }));
    for (const s of [-1, 1]) for (const i of [0, 1]) {
      const z0 = lerp(zh + 0.12, zf - 0.04, i / 2);
      const z1 = lerp(zh + 0.12, zf - 0.04, (i + 1) / 2) - 0.02;
      const x = s * (w / 2 - 0.008);
      P.push(box('frame', x - 0.009, x + 0.009, 0.05, plat - 0.05, z0, z1));
    }
  } else {
    P.push(box('frame', -w / 2, w / 2, plat - 0.17, plat, zf - 0.035, zf, { r: 0.006 }));
    for (const s of [-1, 1]) P.push(box('frame', s > 0 ? w / 2 - 0.035 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.035, plat - 0.17, plat, zh, zf, { r: 0.006 }));
    P.push(box('frame', -w / 2 + 0.03, w / 2 - 0.03, plat - 0.09, plat - 0.06, zh, zf - 0.03));
    P.push(...legs('block', w, d - hb, plat - 0.17, { m: 'frame', inset: 0.05, z0: zh }));
  }
  const mw = w - 0.08;
  const mz0 = zh + 0.01;
  const mz1 = zf - 0.045;
  P.push(box('mattress', -mw / 2, mw / 2, plat - 0.06, top, mz0, mz1, { r: 0.05 }));
  // Duvet drapes over the sides, folded back near the pillows
  const dz = lerp(mz0, mz1, 0.34);
  P.push(box('duvet', -mw / 2 - 0.022, mw / 2 + 0.022, top - 0.17, top + 0.055, dz, mz1 + 0.025, { r: 0.05, puff: 0.16 }));
  P.push(box('sheet', -mw / 2 - 0.018, mw / 2 + 0.018, top - 0.12, top + 0.075, dz - 0.05, dz + 0.24, { r: 0.034, puff: 0.12 }));
  if (o.throw === 'yes') P.push(box('accent', -mw / 2 - 0.028, mw / 2 + 0.028, top - 0.19, top + 0.066, lerp(mz0, mz1, 0.74), lerp(mz0, mz1, 0.92), { r: 0.04, puff: 0.12 }));
  const n = w > 1.2 ? 2 : 1;
  const pw = Math.min(0.72, mw / n - 0.04);
  for (const i of range(n)) {
    const x = n === 1 ? 0 : (i ? 1 : -1) * (mw / 4);
    P.push({ s: 'box', m: 'sheet', p: [x, top + 0.12, mz0 + 0.19], d: [pw, 0.17, 0.46], r: 0.075, puff: 0.5, rot: [24, 0, 0] });
    P.push({ s: 'box', m: 'duvet', p: [x, top + 0.13, mz0 + 0.33], d: [pw * 0.94, 0.15, 0.42], r: 0.07, puff: 0.5, rot: [32, 0, 0] });
  }
  return P;
}

function bunk(w, d, h) {
  const P = [];
  // Long side along x
  for (const [sx, sz] of CORNERS) P.push(box('frame', sx * (w / 2 - 0.035) - 0.035, sx * (w / 2 - 0.035) + 0.035, 0, h, sz * (d / 2 - 0.035) - 0.035, sz * (d / 2 - 0.035) + 0.035, { r: 0.006 }));
  for (const y of [0.32, h * 0.66]) {
    for (const s of [-1, 1]) {
      P.push(box('frame', -w / 2 + 0.07, w / 2 - 0.07, y - 0.12, y, s * (d / 2 - 0.035) - 0.012, s * (d / 2 - 0.035) + 0.012));
      P.push(box('frame', s * (w / 2 - 0.035) - 0.012, s * (w / 2 - 0.035) + 0.012, y - 0.12, y + 0.2, -d / 2 + 0.07, d / 2 - 0.07));
    }
    P.push(box('mattress', -w / 2 + 0.05, w / 2 - 0.05, y - 0.05, y + 0.1, -d / 2 + 0.05, d / 2 - 0.05, { r: 0.04 }));
    P.push(box('duvet', -w / 2 + 0.6, w / 2 - 0.05, y + 0.04, y + 0.15, -d / 2 + 0.045, d / 2 - 0.045, { r: 0.04, puff: 0.2 }));
    P.push(box('sheet', -w / 2 + 0.1, -w / 2 + 0.45, y + 0.09, y + 0.21, -d * 0.32, d * 0.32, { r: 0.055, puff: 0.5 }));
  }
  for (const y of [0.16, 0.28]) for (const s of [-1, 1]) if (s < 0 || y > 0.2) P.push(box('frame', s < 0 ? -w / 2 + 0.07 : -w / 2 + 0.07, s < 0 ? w / 2 - 0.07 : w / 2 - 0.55, h * 0.66 + y - 0.02, h * 0.66 + y + 0.04, s * (d / 2 - 0.035) - 0.01, s * (d / 2 - 0.035) + 0.01));
  for (const x of [w / 2 - 0.5, w / 2 - 0.12]) P.push(box('frame', x - 0.018, x + 0.018, 0, h * 0.66 + 0.3, d / 2 - 0.025, d / 2));
  for (const i of range(5)) P.push(box('frame', w / 2 - 0.5, w / 2 - 0.12, 0.22 + i * 0.26, 0.25 + i * 0.26, d / 2 - 0.03, d / 2 - 0.004));
  return P;
}

function crib(w, d, h) {
  const P = [box('mattress', -w / 2 + 0.04, w / 2 - 0.04, h * 0.36, h * 0.48, -d / 2 + 0.04, d / 2 - 0.04, { r: 0.03 })];
  for (const [sx, sz] of CORNERS) P.push(box('frame', sx * (w / 2 - 0.02) - 0.02, sx * (w / 2 - 0.02) + 0.02, 0, h, sz * (d / 2 - 0.02) - 0.02, sz * (d / 2 - 0.02) + 0.02, { r: 0.006 }));
  for (const s of [-1, 1]) for (const [y0, y1] of [[h * 0.26, h * 0.32], [h - 0.05, h - 0.005]]) {
    P.push(box('frame', -w / 2 + 0.04, w / 2 - 0.04, y0, y1, s * (d / 2 - 0.02) - 0.012, s * (d / 2 - 0.02) + 0.012));
    P.push(box('frame', s * (w / 2 - 0.02) - 0.012, s * (w / 2 - 0.02) + 0.012, y0, y1, -d / 2 + 0.04, d / 2 - 0.04));
  }
  const n = Math.round(w / 0.085);
  for (const s of [-1, 1]) for (const i of range(n - 1)) P.push(cyl('frame', lerp(-w / 2 + 0.03, w / 2 - 0.03, (i + 1) / n), s * (d / 2 - 0.02), h * 0.3, h - 0.03, 0.013));
  const m = Math.round(d / 0.085);
  for (const s of [-1, 1]) for (const i of range(m - 1)) P.push(cyl('frame', s * (w / 2 - 0.02), lerp(-d / 2 + 0.03, d / 2 - 0.03, (i + 1) / m), h * 0.3, h - 0.03, 0.013));
  return P;
}

// ---------------------------------------------------------------- storage

function drawersUnit(w, d, h, o) {
  const lh = o.legs === 'plinth' ? 0.05 : o.legs === 'none' ? 0 : Math.min(0.16, h * 0.2);
  const zf = d / 2 - 0.026;
  const P = [...carcass(w, d, lh, h, { front: zf - 0.0 }), ...legs(o.legs === 'none' ? 'plinth' : o.legs, w, d, lh, { inset: 0.05 })];
  const rows = Number(o.rows);
  const cols = Number(o.cols);
  for (const r of range(rows)) for (const c of range(cols)) {
    P.push(...front(lerp(-w / 2 + 0.004, w / 2 - 0.004, c / cols), lerp(-w / 2 + 0.004, w / 2 - 0.004, (c + 1) / cols), lerp(lh + 0.004, h - 0.02, r / rows), lerp(lh + 0.004, h - 0.02, (r + 1) / rows), zf + 0.002, { handle: o.handle, style: o.front }));
  }
  return P;
}

function wardrobe(w, d, h, o) {
  const zf = d / 2 - 0.026;
  const n = Number(o.doors);
  const P = [box('main', -w / 2 + 0.02, w / 2 - 0.02, 0, 0.06, -d / 2, zf - 0.03), ...carcass(w, d, 0.06, h, { front: zf })];
  const y0 = o.lower === 'drawers' ? 0.5 : 0.064;
  const x = (i, k) => lerp(-w / 2 + 0.003, w / 2 - 0.003, i / k);
  for (const i of range(n)) {
    const right = i % 2 === 0 && i < n - 1; // pairs open from the middle
    const [a, b] = [x(i, n), x(i + 1, n)];
    P.push(...front(a, b, y0, h - 0.004, zf + 0.002, { handle: o.handle, vertical: true, style: o.front, hx: right ? b - 0.035 : a + 0.035, m: o.mirror === 'yes' && i === Math.floor(n / 2) ? 'mirror' : 'front' }));
  }
  if (y0 > 0.1) for (const r of range(2)) for (const c of range(Math.ceil(n / 2))) P.push(...front(x(c, Math.ceil(n / 2)), x(c + 1, Math.ceil(n / 2)), lerp(0.064, y0, r / 2), lerp(0.064, y0, (r + 1) / 2), zf + 0.002, { handle: o.handle, style: o.front }));
  return P;
}

function books(x0, x1, y, z1, maxH, seed) {
  const r = rnd(seed);
  const P = [];
  let x = x0;
  while (x < x1) {
    const t = 0.014 + r() * 0.028;
    if (x + t > x1) break;
    const H = Math.min(maxH, 0.17 + r() * 0.11);
    const D = 0.13 + r() * 0.05;
    P.push(box(['book1', 'book2', 'book3', 'book4'][Math.floor(r() * 4)], x, x + t - 0.0015, y, y + H, z1 - D, z1, { r: 0.0012 }));
    x += t;
    if (r() > 0.93) x += 0.05;
  }
  return P;
}
const BOOKS = { book1: S('painted', '#7b8f86', 'Books 1'), book2: S('painted', '#c7a77c', 'Books 2'), book3: S('painted', '#e4ddcf', 'Books 3'), book4: S('painted', '#3f4a57', 'Books 4') };

function bookshelf(w, d, h, o) {
  const cols = Number(o.cols);
  const rows = Number(o.rows);
  const t = 0.02;
  const P = carcass(w, d, 0, h, { t, back: o.backing === 'yes' });
  for (const i of range(rows - 1)) { const y = lerp(0, h - t, (i + 1) / rows); P.push(box('main', -w / 2 + t, w / 2 - t, y, y + t, -d / 2 + 0.006, d / 2, { r: 0.001 })); }
  for (const i of range(cols - 1)) { const x = lerp(-w / 2, w / 2 - t, (i + 1) / cols); P.push(box('main', x, x + t, t, h - t, -d / 2 + 0.006, d / 2 - 0.001, { r: 0.001 })); }
  if (o.styling === 'books') {
    const cw = (w - t) / cols;
    const ch = (h - t) / rows;
    for (const r of range(rows)) for (const c of range(cols)) {
      const seed = 11 + r * 31 + c * 97;
      const x0 = -w / 2 + cw * c + t + 0.004;
      const y0 = (r ? lerp(0, h - t, r / rows) : 0) + t;
      if (seed % 5 === 1 && cw > 0.25) {
        P.push({ s: 'lathe', m: 'vase', p: [x0 + cw * 0.5, y0, 0], pts: [[0, 0], [0.045, 0], [0.07, 0.05], [0.06, 0.12], [0.025, 0.16], [0.03, 0.19]] });
      } else P.push(...books(x0, x0 + (cw - t) * (0.5 + ((seed * 7) % 50) / 110), y0, d / 2 - 0.03, ch - t - 0.03, seed));
    }
  }
  return P;
}

function mediaUnit(w, d, h, o) {
  const lh = o.legs === 'plinth' ? 0.05 : o.legs === 'none' ? 0 : Math.min(0.16, h * 0.32);
  const zf = d / 2 - 0.02;
  const P = [...carcass(w, d, lh, h, { front: o.front === 'open' ? d / 2 : zf }), ...legs(o.legs === 'none' ? 'plinth' : o.legs, w, d, lh, { inset: 0.07 })];
  const n = Math.max(2, Math.round(w / 0.5));
  const x = (i) => lerp(-w / 2 + 0.018, w / 2 - 0.018, i / n);
  for (const i of range(n)) {
    const open = o.front === 'open' || (o.front === 'mixed' && i > 0 && i < n - 1);
    if (i) P.push(box('main', x(i) - 0.009, x(i) + 0.009, lh + 0.018, h - 0.018, -d / 2 + 0.006, zf - 0.02));
    if (open) { P.push(box('main', x(i), x(i + 1), (lh + h) / 2 - 0.008, (lh + h) / 2 + 0.008, -d / 2 + 0.006, zf - 0.03)); continue; }
    if (o.front === 'slatted') {
      const k = Math.round((x(1) - x(0)) / 0.022);
      P.push(box('front', x(i) + 0.001, x(i + 1) - 0.001, lh + 0.02, h - 0.02, zf - 0.012, zf));
      for (const j of range(k)) { const a = lerp(x(i), x(i + 1), (j + 0.5) / k); P.push(box('front', a - 0.007, a + 0.007, lh + 0.02, h - 0.02, zf, d / 2, { r: 0.003 })); }
    } else P.push(...front(x(i), x(i + 1), lh + 0.02, h - 0.02, d / 2, { handle: 'none' }));
  }
  return P;
}

const wallShelf = (w, d, h) => [box('main', -w / 2, w / 2, 0, h, -d / 2, d / 2, { r: 0.002 })];

function nightstand(w, d, h, o) {
  return drawersUnit(w, d, h, { ...o, cols: 1 });
}

// ---------------------------------------------------------------- kitchen, bath, laundry

function baseCabinets(w, d, h, o) {
  const top = h - 0.03;
  const zf = d / 2 - 0.045;
  const n = Math.max(1, Math.round(w / 0.6));
  const x = (i) => lerp(-w / 2, w / 2, i / n);
  const P = [box('kick', -w / 2 + 0.01, w / 2 - 0.01, 0, 0.1, -d / 2, zf - 0.06), ...carcass(w, d, 0.1, top, { front: zf })];
  const sink = o.sink === 'yes' ? Math.floor(n / 2) : -1;
  if (sink < 0) P.push(box('top', -w / 2, w / 2, top, h, -d / 2, d / 2, { r: 0.003 }));
  else {
    const c = (x(sink) + x(sink + 1)) / 2;
    const sw = Math.min(0.5, x(1) - x(0) - 0.08) / 2;
    const [z0, z1] = [-d / 2 + 0.13, d / 2 - 0.1];
    P.push(box('top', -w / 2, c - sw, top, h, -d / 2, d / 2), box('top', c + sw, w / 2, top, h, -d / 2, d / 2), box('top', c - sw, c + sw, top, h, -d / 2, z0), box('top', c - sw, c + sw, top, h, z1, d / 2));
    P.push(box('steel', c - sw, c + sw, h - 0.21, h - 0.2, z0, z1));
    for (const s of [-1, 1]) P.push(box('steel', c + s * sw - 0.002, c + s * sw + 0.002, h - 0.21, h - 0.004, z0, z1), box('steel', c - sw, c + sw, h - 0.21, h - 0.004, (s < 0 ? z0 : z1) - 0.002, (s < 0 ? z0 : z1) + 0.002));
    P.push({ s: 'tube', m: 'steel', pts: [[c, h, z0 - 0.05], [c, h + 0.24, z0 - 0.05], [c, h + 0.33, z0 + 0.03], [c, h + 0.26, z0 + 0.12]], rad: 0.011, over: true });
  }
  for (const i of range(n)) {
    if ((i + (sink < 0 ? 0 : 1)) % 3 === 1 && i !== sink) for (const r of range(3)) P.push(...front(x(i), x(i + 1), lerp(0.1, top, [0, 0.4, 0.78][r]), lerp(0.1, top, [0.4, 0.78, 1][r]), zf + 0.019, { handle: o.handle, style: o.front }));
    else P.push(...front(x(i), x(i + 1), 0.1, top, zf + 0.019, { handle: o.handle, vertical: true, hx: i % 2 ? x(i) + 0.04 : x(i + 1) - 0.04, style: o.front }));
  }
  return P;
}

function upperCabinets(w, d, h, o) {
  const n = Math.max(1, Math.round(w / 0.45));
  const x = (i) => lerp(-w / 2, w / 2, i / n);
  const zf = d / 2 - 0.045;
  return [...carcass(w, d, 0, h, { front: zf }), ...range(n).flatMap((i) => front(x(i), x(i + 1), 0, h, zf + 0.019, { handle: o.handle, vertical: true, hx: i % 2 ? x(i) + 0.035 : x(i + 1) - 0.035, style: o.front }))];
}

function island(w, d, h, o) {
  const over = 0.25;
  const [bw, bd, dz] = [w - 0.06, d - over, over / 2 - 0.02];
  const n = Math.max(1, Math.round(bw / 0.6));
  const P = [];
  if (o.microwave === 'yes') {
    // Set into the first cabinet, above its drawer
    const [x0, x1, y0, y1, z] = [-bw / 2 + 0.01, -bw / 2 + bw / n - 0.01, h * 0.47, h * 0.47 + 0.38, dz + bd / 2 - 0.045 + 0.019];
    P.push(box('steel', x0, x1, y0, y1, z - 0.02, z + 0.006, { r: 0.002 }), box('dark', x0 + 0.05, x1 - 0.12, y0 + 0.06, y1 - 0.06, z, z + 0.01), box('dark', x1 - 0.1, x1 - 0.04, y0 + 0.06, y1 - 0.06, z, z + 0.009));
  }
  if (o.sink === 'yes') {
    const i = Math.floor(n / 2);
    const c = -bw / 2 + ((i + 0.5) * bw) / n;
    const s = Math.min(0.5, bw / n - 0.08) / 2;
    const [z0, z1] = [dz - bd / 2 + 0.13, dz + bd / 2 - 0.1];
    const top = (a, b, e, f) => box('top', a, b, h - 0.04, h, e, f, { r: 0 }); // pieces round the sink, without a line between them
    return [...P, ...baseCabinets(bw, bd, h - 0.01, { ...o, sink: 'yes' }).filter((p) => p.m !== 'top').map((p) => shift(p, 0, 0, dz)),
      box('main', -w / 2 + 0.03, w / 2 - 0.03, 0.02, h - 0.04, -d / 2 + over - 0.02, -d / 2 + over), top(-w / 2, c - s, -d / 2, d / 2), top(c + s, w / 2, -d / 2, d / 2), top(c - s, c + s, -d / 2, z0), top(c - s, c + s, z1, d / 2)];
  }
  return [...P,
    ...baseCabinets(bw, bd, h - 0.01, { ...o, sink: 'no' }).filter((p) => p.m !== 'top').map((p) => shift(p, 0, 0, dz)),
    box('main', -w / 2 + 0.03, w / 2 - 0.03, 0.02, h - 0.04, -d / 2 + over - 0.02, -d / 2 + over),
    box('top', -w / 2, w / 2, h - 0.04, h, -d / 2, d / 2, { r: 0.004 }),
  ];
}

function fridge(w, d, h, o) {
  const zf = d / 2 - 0.045;
  const P = [box('main', -w / 2, w / 2, 0.02, h, -d / 2, zf - 0.065, { r: 0.004 }), box('kick', -w / 2 + 0.01, w / 2 - 0.01, 0, 0.03, -d / 2 + 0.03, zf - 0.09)];
  const door = (x0, x1, y0, y1, hx, vert) => {
    P.push(box('main', x0 + 0.002, x1 - 0.002, y0 + 0.002, y1 - 0.002, zf - 0.06, zf, { r: 0.008 }));
    const m = (y0 + y1) / 2;
    const c = (x0 + x1) / 2;
    if (vert) P.push(tube('handle', [[hx, m - 0.24, zf], [hx, m - 0.24, zf + 0.035], [hx, m + 0.24, zf + 0.035], [hx, m + 0.24, zf]], 0.009, { straight: true }));
    else P.push(tube('handle', [[c - w * 0.32, y1 - 0.07, zf], [c - w * 0.32, y1 - 0.07, zf + 0.035], [c + w * 0.32, y1 - 0.07, zf + 0.035], [c + w * 0.32, y1 - 0.07, zf]], 0.009, { straight: true }));
  };
  if (o.doors === 'french') {
    door(-w / 2, 0, h * 0.39, h, -0.045, true);
    door(0, w / 2, h * 0.39, h, 0.045, true);
    door(-w / 2, w / 2, 0.04, h * 0.39, 0, false);
  } else {
    door(-w / 2, w / 2, h * 0.36, h, w / 2 - 0.06, true);
    door(-w / 2, w / 2, 0.04, h * 0.36, 0, false);
  }
  return P;
}

function range_(w, d, h) {
  const zf = d / 2 - 0.045;
  const P = [
    box('main', -w / 2, w / 2, 0.03, h - 0.012, -d / 2, zf - 0.03, { r: 0.003 }), box('top', -w / 2, w / 2, h - 0.012, h, -d / 2, zf, { r: 0.003 }),
    box('main', -w / 2 + 0.003, w / 2 - 0.003, h - 0.11, h - 0.014, zf - 0.03, zf, { r: 0.004 }), box('main', -w / 2 + 0.003, w / 2 - 0.003, 0.22, h - 0.115, zf - 0.03, zf, { r: 0.004 }),
    box('main', -w / 2 + 0.003, w / 2 - 0.003, 0.05, 0.215, zf - 0.03, zf, { r: 0.004 }), box('glass', -w * 0.33, w * 0.33, 0.33, h - 0.22, zf - 0.002, zf + 0.002, { r: 0.001 }),
    tube('handle', [[-w * 0.4, h - 0.15, zf], [-w * 0.4, h - 0.15, zf + 0.033], [w * 0.4, h - 0.15, zf + 0.033], [w * 0.4, h - 0.15, zf]], 0.01, { straight: true }),
    box('glass', -w / 2 + 0.03, w / 2 - 0.03, h - 0.001, h + 0.0005, -d / 2 + 0.03, zf - 0.03),
  ];
  for (const i of range(5)) P.push({ s: 'cyl', m: 'handle', p: [lerp(-w * 0.38, w * 0.38, i / 4), h - 0.062, zf + 0.012], d: [0.036, 0.024, 0.036], rot: [90, 0, 0] });
  for (const [sx, sz] of CORNERS) P.push({ s: 'tor', m: 'handle', p: [sx * w * 0.22, h + 0.0005, sz * d * 0.2 - 0.02], d: [0.18, 0.002, 0.18] });
  return P;
}

function washer(w, d, h) {
  const zf = d / 2 - 0.03;
  return [
    box('main', -w / 2, w / 2, 0.01, h, -d / 2, zf, { r: 0.01 }), box('dark', -w / 2 + 0.03, w / 2 - 0.03, 0, 0.012, -d / 2 + 0.03, zf - 0.03),
    { s: 'tor', m: 'handle', p: [0, h * 0.47, zf + 0.004], d: [w * 0.66, 0.05, w * 0.66], rot: [90, 0, 0] },
    { s: 'sph', m: 'dark', p: [0, h * 0.47, zf], d: [w * 0.56, w * 0.56, 0.05] },
    box('dark', w * 0.05, w * 0.4, h - 0.1, h - 0.05, zf, zf + 0.002), { s: 'cyl', m: 'handle', p: [-w * 0.08, h - 0.075, zf + 0.012], d: [0.055, 0.025, 0.055], rot: [90, 0, 0] },
    box('main', -w / 2 + 0.03, -w * 0.2, h - 0.115, h - 0.035, zf, zf + 0.004, { r: 0.001 }),
  ];
}

function toilet(w, d, h) {
  const sy = 0.4;
  const L = d - 0.2;
  const cz = d / 2 - L / 2;
  const oval = (a, b, z) => range(28).map((i) => { const t = (i / 28) * Math.PI * 2; return [Math.cos(t) * a, z + Math.sin(t) * b * (Math.sin(t) > 0 ? 1.08 : 0.92)]; });
  const bw = Math.min(w, 0.37) / 2;
  return [
    { s: 'ext', m: 'main', plane: 'xz', p: [0, 0.13, 0], t: 0.26, r: 0.02, pts: oval(bw * 0.68, L * 0.4, cz - 0.05) },
    { s: 'ext', m: 'main', plane: 'xz', p: [0, 0.31, 0], t: 0.14, r: 0.02, pts: oval(bw * 0.97, L * 0.47, cz), hole: oval(bw - 0.045, L * 0.47 - 0.045, cz) },
    { s: 'lathe', m: 'main', p: [0, 0.262, cz + 0.01], sz: (L * 0.47 - 0.03) / (bw - 0.03), pts: [[0, 0], [0.05, 0.002], [bw - 0.09, 0.03], [bw - 0.05, 0.08], [bw - 0.036, 0.115]] },
    { s: 'cyl', m: 'water', p: [0, 0.296, cz + 0.01], d: [(bw - 0.085) * 2, 0.003, (L * 0.47 - 0.085) * 2] },
    { s: 'ext', m: 'main', plane: 'xz', p: [0, 0.391, 0], t: 0.02, r: 0.008, pts: oval(bw, L * 0.48, cz), hole: oval(bw - 0.055, L * 0.48 - 0.055, cz) },
    { s: 'ext', m: 'lid', plane: 'xz', p: [0, sy + 0.0125, 0], t: 0.02, r: 0.009, pts: oval(bw, L * 0.48, cz) },
    box('main', -w / 2, w / 2, 0.36, h - 0.03, -d / 2, -d / 2 + 0.18, { r: 0.025 }), box('main', -w / 2 - 0.0, w / 2, h - 0.035, h - 0.004, -d / 2, -d / 2 + 0.19, { r: 0.012 }),
    { s: 'cyl', m: 'metal', p: [0, h - 0.002, -d / 2 + 0.095], d: [0.045, 0.006, 0.045] }, box('main', -w * 0.25, w * 0.25, 0.05, 0.37, -d / 2 + 0.03, 0, { r: 0.04 }),
  ];
}

function vanity(w, d, h, o) {
  const n = Math.max(1, Math.round(w / 0.55));
  const y0 = o.mount === 'floating' ? 0.32 : 0.0;
  const x = (i) => lerp(-w / 2 + 0.01, w / 2 - 0.01, i / n);
  const zf = d / 2 - 0.035;
  const P = [...carcass(w - 0.02, d - 0.03, y0, h - 0.12, { front: zf - 0.02 }).map((p) => shift(p, 0, 0, -0.015)), box('top', -w / 2, w / 2, h - 0.12, h - 0.09, -d / 2, d / 2, { r: 0.004 })];
  for (const i of range(n)) for (const r of [0, 1]) P.push(...front(x(i), x(i + 1), lerp(y0, h - 0.12, r / 2), lerp(y0, h - 0.12, (r + 1) / 2), zf, { handle: o.handle, style: o.front }));
  for (const s of w > 1.15 && o.basins !== 'one' ? [-1, 1] : [0]) {
    const c = (s * w) / 4;
    P.push({ s: 'lathe', m: 'basin', p: [c, h - 0.09, 0.02], sz: 0.78, pts: [[0, 0], [0.13, 0], [0.19, 0.05], [0.205, 0.09], [0.195, 0.09], [0.17, 0.045], [0.1, 0.012], [0, 0.01]] });
    P.push({ s: 'tube', m: 'handle', pts: [[c, h - 0.09, -d / 2 + 0.05], [c, h + 0.12, -d / 2 + 0.05], [c, h + 0.15, -d / 2 + 0.08], [c, h + 0.13, -d / 2 + 0.17]], rad: 0.011, over: true });
  }
  return P;
}

function bathtub(w, d, h, o) {
  if (o.style === 'freestanding') {
    const ring = (a, b) => range(40).map((i) => { const t = (i / 40) * Math.PI * 2; const p = 0.72; return [Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** p * a, Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** p * b]; });
    return [{ s: 'tub', m: 'main', outer: ring(w / 2, d / 2), h, p: [0, 0, 0], d: [w, h, d] }];
  }
  const t = 0.07;
  return [
    box('main', -w / 2, w / 2, 0, 0.1, -d / 2, d / 2), box('main', -w / 2, w / 2, 0, h, d / 2 - t, d / 2, { r: 0.02 }), box('main', -w / 2, w / 2, 0, h, -d / 2, -d / 2 + t, { r: 0.02 }),
    box('main', -w / 2, -w / 2 + t, 0, h, -d / 2, d / 2, { r: 0.02 }), box('main', w / 2 - t * 1.6, w / 2, 0, h, -d / 2, d / 2, { r: 0.02 }),
    { s: 'cyl', m: 'metal', p: [w / 2 - 0.25, 0.102, 0], d: [0.06, 0.006, 0.06] },
  ];
}

function shower(w, d, h) {
  return [
    box('main', -w / 2, w / 2, 0, 0.045, -d / 2, d / 2, { r: 0.01 }), box('glass', -w / 2, w / 2, 0.045, h, d / 2 - 0.01, d / 2, { r: 0.001 }), box('glass', w / 2 - 0.01, w / 2, 0.045, h, -d / 2, d / 2 - 0.012, { r: 0.001 }),
    box('metal', -w / 2, w / 2, h - 0.025, h, d / 2 - 0.018, d / 2), cyl('metal', 0, 0, 0.045, 0.049, 0.09),
    tube('metal', [[-w / 2 + 0.03, 1.0, 0], [-w / 2 + 0.03, h - 0.1, 0], [-w / 2 + 0.12, h - 0.04, 0], [-w / 2 + 0.32, h - 0.05, 0]], 0.01), { s: 'cyl', m: 'metal', p: [-w / 2 + 0.34, h - 0.07, 0], d: [0.24, 0.012, 0.24] },
    tube('metal', [[w * 0.12, h * 0.48, d / 2], [w * 0.12, h * 0.48, d / 2 + 0.0], [w * 0.12, h * 0.6, d / 2]], 0.006),
  ];
}

// ---------------------------------------------------------------- electronics, light, decor

const tv = (w, d, h, o) => {
  const stand = o.mount === 'stand' ? 0.07 : 0;
  const P = [box('main', -w / 2, w / 2, stand, h, -0.012, 0.012, { r: 0.004 }), box('screen', -w / 2 + 0.007, w / 2 - 0.007, stand + 0.012, h - 0.007, 0.011, 0.0135, { r: 0.0005 }), box('main', -w * 0.3, w * 0.3, stand + h * 0.08, h * 0.6, stand ? -0.05 : -(d - 0.0135), -0.01, { r: 0.01 })];
  if (stand) for (const s of [-1, 1]) P.push(tube('main', [[s * w * 0.36, stand + 0.02, 0], [s * w * 0.36, 0.006, d / 2 - 0.006]], 0.006), tube('main', [[s * w * 0.36, stand + 0.02, 0], [s * w * 0.36, 0.006, -d / 2 + 0.006]], 0.006));
  return P;
};
const shadePts = (r0, r1, H) => [[r0, 0], [r1, H], [r1 - 0.003, H], [r0 - 0.003, 0]];

function floorLamp(w, d, h, o) {
  if (o.style === 'arc') {
    const x = w / 2 - 0.16;
    return [{ s: 'cyl', m: 'base', p: [-w / 2 + 0.16, 0.03, 0], d: [0.32, 0.06, Math.min(0.32, d)], r: 0.008 }, tube('metal', [[-w / 2 + 0.16, 0.05, 0], [-w / 2 + 0.17, h * 0.55, 0], [-w * 0.26, h * 0.88, 0], [0, h - 0.01, 0], [w * 0.24, h * 0.93, 0], [x, h * 0.8, 0]], 0.011),
      { s: 'sph', m: 'metal', half: true, p: [x, h * 0.72, 0], d: [0.32, 0.15, Math.min(0.32, d)] }, { s: 'sph', m: 'bulb', p: [x, h * 0.73, 0], d: [0.11, 0.11, 0.11] }];
  }
  const sh = o.style === 'tripod' ? 0.28 : 0.24;
  const r = w / 2;
  const P = [{ s: 'lathe', m: 'shade', p: [0, h - sh, 0], sz: d / w, smooth: false, pts: shadePts(r * (o.style === 'tripod' ? 1 : 0.98), r * 0.8, sh) }, { s: 'sph', m: 'bulb', p: [0, h - sh * 0.5, 0], d: [0.08, 0.1, 0.08] }];
  if (o.style === 'tripod') for (const i of range(3)) { const a = (i / 3) * Math.PI * 2 + 0.5; P.push(tube('legs', [[Math.cos(a) * 0.03, h - sh + 0.03, Math.sin(a) * 0.03], [Math.cos(a) * r * 0.93, 0.01, Math.sin(a) * r * 0.93]], 0.012)); }
  else P.push(cyl('metal', 0, 0, 0.02, h - sh * 0.4, 0.018), { s: 'cyl', m: 'metal', p: [0, 0.011, 0], d: [Math.min(0.28, w), 0.022, Math.min(0.28, d)], r: 0.006 });
  return P;
}
/** A wall that stops at hand height, with a board on top; with `glass`, a cupboard with frosted doors in its front. */
const halfWall = (w, d, h, o, glass) => {
  const cap = 0.035;
  const P = [box('top', -w / 2, w / 2, h - cap, h, -d / 2, d / 2, { r: 0.006 })];
  [w, d] = [w - 0.03, d - 0.03];
  if (!glass) return [...P, box('main', -w / 2, w / 2, 0, h - cap, -d / 2, d / 2), box('top', -w / 2 - 0.006, w / 2 + 0.006, 0, 0.09, -d / 2 - 0.006, d / 2 + 0.006)];
  const n = Math.max(1, Math.round(w / 0.55));
  P.push(...carcass(w, d, 0, h - cap, { front: d / 2 - 0.022 }));
  for (const i of [1, 2]) P.push(box('main', -w / 2 + 0.02, w / 2 - 0.02, (h * i) / 3, (h * i) / 3 + 0.02, -d / 2 + 0.01, d / 2 - 0.04));
  for (let i = 0; i < n; i++) {
    const [a, b, z, e] = [-w / 2 + (w * i) / n + 0.003, -w / 2 + (w * (i + 1)) / n - 0.003, d / 2, 0.055];
    const [y0, y1] = [0.05, h - cap - 0.015];
    P.push(box('main', a, a + e, y0, y1, z - 0.02, z), box('main', b - e, b, y0, y1, z - 0.02, z), box('main', a, b, y0, y0 + e, z - 0.02, z), box('main', a, b, y1 - e, y1, z - 0.02, z), box('pane', a + e, b - e, y0 + e, y1 - e, z - 0.013, z - 0.008));
  }
  P.push(box('main', -w / 2, w / 2, 0, 0.05, d / 2 - 0.03, d / 2 - 0.012));
  return P;
};
const evCharger = (w, d, h) => [
  box('main', -w * 0.32, w * 0.32, h * 0.62, h, -d / 2, d / 2 - 0.005, { r: 0.03 }), box('light', -0.02, 0.02, h * 0.9, h * 0.91, d / 2 - 0.006, d / 2),
  ...[0, 1, 2].map((i) => tube('dark', Array.from({ length: 17 }, (_, k) => { const a = (k / 16) * 6.283; return [Math.cos(a) * (w / 2 - 0.012 - i * 0.012), h * 0.33 + Math.sin(a) * (h * 0.33 - 0.012 - i * 0.014), -d / 2 + 0.03 + i * 0.024]; }), 0.012)),
];
const pipeRun = (w, d, h) => [tube('main', [[-w / 2, h / 2, 0], [0, h / 2, 0], [w / 2, h / 2, 0]], Math.min(d, h) / 2), ...[-0.35, 0, 0.35].map((t) => box('metal', t * w - 0.012, t * w + 0.012, 0, h, -d / 2, d / 2))];
const waterHeater = (w, d, h) => [
  cyl('main', 0, 0, 0.05, h - 0.12, w, { dz: d, r: 0.03 }), cyl('dark', 0, 0, 0, 0.05, w * 0.9, { dz: d * 0.9 }), cyl('dark', 0, 0, h - 0.12, h - 0.1, w * 0.96, { dz: d * 0.96 }),
  cyl('pipe', -w * 0.22, 0, h - 0.1, h, 0.03), cyl('pipe', w * 0.22, 0, h - 0.1, h, 0.03), box('dark', -0.06, 0.06, h * 0.25, h * 0.36, d / 2 - 0.02, d / 2),
];
const sconce = (w, d, h) => [
  box('metal', -w * 0.3, w * 0.3, h * 0.2, h * 0.8, -d / 2, -d / 2 + 0.015, { r: 0.003 }), box('metal', -w / 2, w / 2, 0.004, h - 0.004, -d / 2 + 0.015, d / 2, { r: 0.004 }),
  box('bulb', -w / 2 + 0.012, w / 2 - 0.012, h - 0.004, h, -d / 2 + 0.025, d / 2 - 0.012), box('bulb', -w / 2 + 0.012, w / 2 - 0.012, 0, 0.004, -d / 2 + 0.025, d / 2 - 0.012),
];
const tableLamp = (w, d, h, o) => (o?.style === 'dome' ? [
  // A mushroom: a glowing half round on a thick stem
  { s: 'lathe', m: 'base', p: [0, 0, 0], pts: [[0, 0], [w * 0.2, 0], [w * 0.21, 0.01], [w * 0.17, 0.03], [w * 0.15, h * 0.3], [w * 0.15, h * 0.56], [0, h * 0.57]] },
  { s: 'lathe', m: 'shade', p: [0, h * 0.56, 0], sz: d / w, pts: [[w * 0.47, 0], [w * 0.5, h * 0.02], [w * 0.47, h * 0.17], [w * 0.36, h * 0.32], [w * 0.2, h * 0.41], [0.0001, h * 0.44]] }, { s: 'sph', m: 'bulb', p: [0, h * 0.68, 0], d: [0.05, 0.06, 0.05] },
] : [
  { s: 'lathe', m: 'base', p: [0, 0, 0], pts: [[0, 0], [w * 0.2, 0], [w * 0.27, h * 0.08], [w * 0.29, h * 0.2], [w * 0.2, h * 0.38], [w * 0.07, h * 0.47], [w * 0.06, h * 0.52], [0, h * 0.52]] },
  { s: 'lathe', m: 'shade', p: [0, h * 0.54, 0], sz: d / w, smooth: false, pts: shadePts(w / 2, w * 0.37, h * 0.46) }, { s: 'sph', m: 'bulb', p: [0, h * 0.7, 0], d: [0.06, 0.08, 0.06] },
]);
const pendant = (w, d, h, o) => {
  const H = o.style === 'globe' ? w : w * 0.55;
  const P = [cyl('metal', 0, 0, H * 0.95, h, 0.006), cyl('metal', 0, 0, h - 0.02, h, 0.1)];
  if (o.style === 'sputnik') {
    // Thin rods at different heights and angles, a bulb in a brass holder at each end
    P.pop(); P.pop();
    const [y, R] = [h * 0.16, w / 2 - 0.05];
    P.push(cyl('metal', 0, 0, y, h, 0.007), cyl('metal', 0, 0, h - 0.03, h, 0.065), cyl('metal', 0, 0, y - 0.03, y + 0.2, 0.017));
    [[0.2, 0.02, 0.05], [1.25, 0.09, -0.04], [2.3, 0.16, 0.03]].forEach(([a, up, tilt]) => {
      const [cx, cz] = [Math.cos(a), Math.sin(a) * (d / w)];
      const at = (k) => [cx * R * k, y + up + tilt * k, cz * R * k];
      P.push(tube('metal', [at(-0.9), at(0.9)], 0.005, { straight: true }));
      for (const e of [-1, 1]) P.push(tube('metal', [at(e * 0.74), at(e * 0.93)], 0.014, { straight: true }), { s: 'sph', m: 'bulb', p: at(e), d: [0.085, 0.085, 0.085] });
    });
  } else if (o.style === 'globe') P.push({ s: 'sph', m: 'bulb', p: [0, H / 2, 0], d: [w, H, d] });
  else if (o.style === 'dome') P.push({ s: 'lathe', m: 'shade', p: [0, 0, 0], sz: d / w, pts: [[w / 2, 0], [w * 0.47, H * 0.35], [w * 0.33, H * 0.72], [w * 0.1, H * 0.95], [0, H], [0, H - 0.004], [w * 0.1, H * 0.93], [w * 0.32, H * 0.7], [w * 0.46, H * 0.34], [w / 2 - 0.004, 0]] }, { s: 'sph', m: 'bulb', p: [0, H * 0.4, 0], d: [0.09, 0.09, 0.09] });
  else { for (const i of range(9)) { const t = i / 8; const r = (w / 2) * Math.sin(Math.PI * (0.16 + 0.68 * t)) ; P.push({ s: 'tor', m: 'shade', p: [0, H * t, 0], d: [r * 2, 0.006, r * 2 * (d / w)] }); } for (const i of range(16)) { const a = (i / 16) * Math.PI * 2; P.push(tube('shade', range(7).map((k) => { const t = k / 6; const r = (w / 2 - 0.004) * Math.sin(Math.PI * (0.16 + 0.68 * t)); return [Math.cos(a) * r, H * t, Math.sin(a) * r]; }), 0.0025)); } P.push({ s: 'sph', m: 'bulb', p: [0, H * 0.5, 0], d: [0.1, 0.1, 0.1] }); }
  return P;
};

const rug = (w, d, h, o) => {
  if (o.shape === 'round') return [{ s: 'cyl', m: 'main', p: [0, h / 2, 0], d: [w, h, d], r: h * 0.3 }, ...(o.border === 'yes' ? [{ s: 'cyl', m: 'border', p: [0, h / 2 - 0.0008, 0], d: [w, h - 0.0016, d] }] : [])].map((p, i) => (i || o.border !== 'yes' ? p : { ...p, d: [w - 0.12, h, d - 0.12] }));
  if (o.border === 'yes') return [box('border', -w / 2, w / 2, 0, h - 0.001, -d / 2, d / 2, { r: 0.002 }), box('main', -w / 2 + 0.08, w / 2 - 0.08, 0, h, -d / 2 + 0.08, d / 2 - 0.08, { r: 0.002 })];
  return [box('main', -w / 2, w / 2, 0, h, -d / 2, d / 2, { r: Math.min(0.004, h * 0.4) })];
};

const mirrorPiece = (w, d, h, o) => {
  if (o.shape === 'round') return [{ s: 'cyl', m: 'frame', p: [0, h / 2, -0.001], d: [w, d - 0.002, h], rot: [90, 0, 0], r: 0.004 }, { s: 'cyl', m: 'mirror', p: [0, h / 2, d / 2 - 0.004], d: [w - 0.03, 0.008, h - 0.03], rot: [90, 0, 0] }];
  if (o.shape === 'arch') {
    const arch = (r, y0) => [[-r, y0], [r, y0], ...range(17).map((i) => { const a = (i / 16) * Math.PI; return [Math.cos(a) * r, h - w / 2 + Math.sin(a) * r]; })];
    return [{ s: 'ext', m: 'frame', plane: 'xy', p: [0, 0, -0.001], t: d - 0.002, r: 0.002, pts: arch(w / 2, 0) }, { s: 'ext', m: 'mirror', plane: 'xy', p: [0, 0, d / 2 - 0.002], t: 0.004, r: 0, pts: arch(w / 2 - 0.02, 0.02) }];
  }
  return [box('frame', -w / 2, w / 2, 0, h, -d / 2, d / 2 - 0.001, { r: 0.003 }), box('mirror', -w / 2 + 0.02, w / 2 - 0.02, 0.02, h - 0.02, d / 2 - 0.004, d / 2, { r: 0.0005 })];
};
/** Tiles on a wall: rows of small mixed strips, large tiles, or one slab. */
function tilePanel(w, d, h, o) {
  const P = [box('grout', -w / 2, w / 2, 0, h, -d / 2, d / 2 - 0.002)];
  if (o.tiles === 'slab') return [box('tile1', -w / 2, w / 2, 0, h, -d / 2, d / 2, { r: 0.002 })];
  let [tw, th] = o.tiles === 'large' ? [0.6, 0.3] : [0.11, 0.032];
  const grow = Math.sqrt(Math.max(1, (w * h) / (tw * th) / 260)); // large walls get larger tiles, not thousands
  tw *= grow; th *= grow;
  const rows = Math.max(1, Math.round(h / th));
  const cols = Math.max(1, Math.round(w / tw));
  const g = 0.0015;
  for (const i of range(rows)) {
    const off = i % 2 ? 0.5 : 0;
    for (const j of range(cols + (off ? 1 : 0))) {
      const [a, b] = [Math.max(0, j - off), Math.min(cols, j + 1 - off)];
      const m = o.tiles === 'large' ? 'tile1' : `tile${1 + ((i * 7 + j * 5 + ((i * j) % 3)) % 4)}`;
      P.push(box(m, -w / 2 + (w * a) / cols + g, -w / 2 + (w * b) / cols - g, (h * i) / rows + g, (h * (i + 1)) / rows - g, d / 2 - 0.004, d / 2));
    }
  }
  return P;
}
/** Cut greenery in a vase: thin twigs that branch, small leaves in pairs and a few blossoms. */
function vase(w, d, h, o) {
  const tall = o?.style === 'bottle';
  const r = (i) => { const v = Math.sin(i * 91.7 + 1.3) * 43758.5; return v - Math.floor(v); };
  const [ph, pr] = tall ? [h * 0.5, Math.min(w, d) * 0.24] : [h * 0.46, Math.min(w, d) * 0.36];
  const neck = tall ? pr * 0.4 : pr * 0.42;
  const P = [{ s: 'lathe', m: 'pot', p: [0, 0, 0], pts: tall
    ? [[0, 0], [pr * 0.62, 0], [pr * 0.9, ph * 0.12], [pr, ph * 0.32], [pr * 0.86, ph * 0.55], [pr * 0.5, ph * 0.76], [neck, ph * 0.9], [pr * 0.5, ph], [pr * 0.42, ph], [pr * 0.34, ph * 0.9], [0, ph * 0.86]]
    : [[0, 0], [pr * 0.6, 0], [pr * 0.95, ph * 0.3], [pr, ph * 0.5], [pr * 0.8, ph * 0.78], [pr * 0.42, ph * 0.93], [pr * 0.5, ph], [pr * 0.4, ph], [pr * 0.34, ph * 0.9], [0, ph * 0.88]] }];
  const size = Math.min(1, (h - ph) / 0.25);
  const sprig = (root, end, n, seed) => {
    const bend = [(root[0] + end[0]) / 2 - (end[0] - root[0]) * 0.18, (root[1] + end[1]) / 2 + (end[1] - root[1]) * 0.1, (root[2] + end[2]) / 2 - (end[2] - root[2]) * 0.18];
    const at = (t) => [0, 1, 2].map((k) => root[k] * (1 - t) ** 2 + 2 * bend[k] * t * (1 - t) + end[k] * t * t);
    P.push(tube('stem', range(5).map((k) => at(k / 4)), 0.0012));
    const out = Math.atan2(end[2] - root[2], end[0] - root[0]);
    for (const j of range(n)) {
      const t = 0.25 + (0.73 * j) / (n - 1);
      const q = at(t);
      for (const side of [-1, 1]) {
        const a = out + side * (0.9 + r(seed + j * 3) * 0.5) + j * 1.1;
        const l = (0.026 + r(seed + j * 7 + side) * 0.014) * (1.1 - 0.35 * t) * size;
        P.push({ s: 'leaf', m: 'leaf', p: q, to: [q[0] + Math.cos(a) * l * 0.86, q[1] + l * (0.25 + 0.5 * r(seed + j)), q[2] + Math.sin(a) * l * 0.86], w: l * 0.46, up: [0, 1, 0], shape: 'oval', arch: 0.08, fold: 0.2, tone: Math.floor(r(seed + j * 11 + side) * 4) });
      }
    }
    return at;
  };
  for (const i of range(15)) {
    const a = i < 4 ? (i * Math.PI) / 2 + 0.12 : i * 2.39996; // four reach out to the full width
    const k = i < 4 ? 1 : 0.15 + 0.7 * r(i);
    const end = [Math.cos(a) * (w / 2 - 0.02) * k, h - 0.015 - (h - ph) * 0.5 * k * k - (i > 4 ? r(i + 30) * 0.05 * size : 0), Math.sin(a) * (d / 2 - 0.02) * k];
    const at = sprig([Math.cos(a) * neck * 0.4, ph * 0.9, Math.sin(a) * neck * 0.4], end, 8, i * 13);
    for (const s of [-1, 1]) {
      const root = at(0.5 + 0.12 * s);
      const b = a + s * 0.9;
      const l = (h - ph) * 0.26;
      const lim = (v, m) => Math.max(-m, Math.min(m, v));
      sprig(root, [lim(root[0] + Math.cos(b) * l * 0.7, w / 2 - 0.02), Math.min(h - 0.02, root[1] + l * 0.7), lim(root[2] + Math.sin(b) * l * 0.7, d / 2 - 0.02)], 4, i * 29 + s);
    }
    if (i % 2) for (const q of range(3)) { const p = at(0.86 + q * 0.06); P.push({ s: 'sph', m: 'bloom', p: [p[0] + (r(i + q) - 0.5) * 0.012, p[1] + 0.006, p[2] + (r(i * 3 + q) - 0.5) * 0.012], d: [0.009 * size, 0.008 * size, 0.009 * size] }); }
  }
  return P;
}
/** Two books lying on each other, and a bowl beside them. */
function booksAndBowl(w, d, h, o) {
  const bw = o.bowl === 'yes' ? w * 0.56 : w;
  const x1 = -w / 2 + bw;
  const book = (m, a, b, y0, y1, z) => [box(m, a, b, y0, y0 + 0.003, -z, z), box(m, a, b, y1 - 0.003, y1, -z, z), box(m, a, a + 0.003, y0, y1, -z, z), box('paper', a + 0.003, b - 0.003, y0 + 0.003, y1 - 0.003, -z + 0.004, z - 0.004)];
  const t = o.bowl === 'yes' ? Math.min(0.03, h * 0.36) : h / 2;
  const P = [...book('book2', -w / 2, x1, 0, t, d / 2), ...book('book1', -w / 2 + bw * 0.07, x1 - bw * 0.05, t, t * 2, d / 2 - 0.014)];
  if (o.bowl === 'yes') { const r = (w - bw) / 2 - 0.004; P.push({ s: 'lathe', m: 'bowl', p: [w / 2 - r, 0, 0], pts: [[0, 0], [r * 0.45, 0], [r * 0.5, h * 0.08], [r * 0.82, h * 0.42], [r, h * 0.94], [r * 0.97, h], [r * 0.92, h * 0.95], [r * 0.74, h * 0.48], [r * 0.4, h * 0.2], [0, h * 0.17]] }); }
  return P;
}
/** Flat shapes in place of the painted picture. */
function shapes(w, h, mat, z, design) {
  const [W, H] = [w - mat * 2, h - mat * 2];
  const ext = (m, pts, k) => ({ s: 'ext', m, plane: 'xy', p: [0, h / 2, z + k * 0.0006], t: 0.0008, r: 0, smooth: true, pts });
  const clip = (v, l) => Math.max(-l / 2, Math.min(l / 2, v));
  const blob = (cx, cy, rx, ry, wave = 0, a0 = 0, a1 = Math.PI * 2) => range(a1 - a0 > 6 ? 40 : 25).map((i) => { const a = a0 + ((a1 - a0) * i) / (a1 - a0 > 6 ? 40 : 24); const k = 1 + wave * Math.sin(a * 3 + 1); return [clip((cx + Math.cos(a) * rx * k) * W, W), clip((cy + Math.sin(a) * ry * k) * H, H)]; });
  const hill = (y0, dip, lift) => [[-W / 2, -H / 2], [W / 2, -H / 2], ...range(21).map((i) => { const t = 1 - i / 20; return [(t - 0.5) * W, clip((y0 + Math.sin(t * Math.PI * 1.3 + dip) * lift) * H, H)]; })];
  const back = box('paper', -W / 2, W / 2, mat, h - mat, z - 0.001, z);
  if (design === 'hills') return [back, ext('tone1', hill(0.12, 0.4, 0.2), 1), ext('tone2', hill(-0.14, 2.4, 0.14), 2), ext('tone3', hill(-0.3, 0.2, 0.1), 3)];
  if (design === 'arches') return [back, ext('tone1', blob(0, 0.16, 0.3, 0.26 * Math.min(1, W / H) + 0.04), 1), ext('tone2', blob(0.06, -0.06, 0.4, 0.3, 0, Math.PI, Math.PI * 2), 2), ext('tone3', blob(-0.08, -0.26, 0.34, 0.16, 0, Math.PI, Math.PI * 2), 3)];
  return [back, ext('tone1', blob(-0.1, 0.2, 0.32, 0.22, 0.14), 1), ext('tone2', blob(0.14, -0.2, 0.3, 0.24, 0.12), 2), ext('tone3', blob(0.16, 0.1, 0.13, 0.1, 0.1), 3)];
}
const picture = (w, d, h, o) => {
  const f = Math.min(0.022, w * 0.06);
  const mat = Math.min(0.08, w * 0.14);
  return [box('frame', -w / 2, w / 2, 0, f, -d / 2, d / 2), box('frame', -w / 2, w / 2, h - f, h, -d / 2, d / 2), box('frame', -w / 2, -w / 2 + f, 0, h, -d / 2, d / 2), box('frame', w / 2 - f, w / 2, 0, h, -d / 2, d / 2),
    box('mount', -w / 2 + f / 2, w / 2 - f / 2, f / 2, h - f / 2, -d / 2, d / 2 - 0.012), ...(['shapes', 'hills', 'arches'].includes(o?.design) ? shapes(w, h, mat, d / 2 - 0.0105, o.design) : [box('art', -w / 2 + mat, w / 2 - mat, mat, h - mat, d / 2 - 0.013, d / 2 - 0.0105)])];
};
function curtains(w, d, h) {
  const P = [{ s: 'cyl', m: 'metal', p: [0, h - 0.015, 0], d: [0.024, w, 0.024], rot: [0, 0, 90] }];
  const pw = w * 0.2;
  const n = Math.max(4, Math.round(pw / 0.055));
  for (const s of [-1, 1]) for (const i of range(n)) {
    const x = s * (w / 2 - 0.03 - ((i + 0.5) / n) * pw);
    P.push({ s: 'cyl', m: 'main', p: [x, (h - 0.03) / 2 + 0.005, (i % 2 ? 1 : -1) * d * 0.13], d: [(pw / n) * 1.5, h - 0.04, d * 0.74], r: 0.004 });
  }
  return P;
}
function piano(w, d, h) {
  const kb = 0.72;
  const P = [box('main', -w / 2, w / 2, 0.06, h - 0.02, -d / 2, -d / 2 + d * 0.55, { r: 0.004 }), box('main', -w / 2, w / 2, h - 0.02, h, -d / 2, -d / 2 + d * 0.58, { r: 0.004 }), box('main', -w / 2, w / 2, kb - 0.12, kb - 0.03, -d / 2, d / 2, { r: 0.006 }), box('main', -w / 2, w / 2, 0, 0.06, -d / 2, d * 0.15)];
  for (const s of [-1, 1]) P.push(box('main', s > 0 ? w / 2 - 0.06 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.06, kb - 0.12, kb + 0.05, 0, d / 2, { r: 0.006 }), box('main', s > 0 ? w / 2 - 0.05 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.05, 0, kb - 0.1, d / 2 - 0.1, d / 2 - 0.03));
  const kw = (w - 0.13) / 52;
  for (const i of range(52)) {
    const x = -w / 2 + 0.065 + kw * i;
    P.push(box('keys', x + 0.0005, x + kw - 0.0005, kb - 0.03, kb, d * 0.08, d / 2 - 0.02, { r: 0.001 }));
    if (![2, 6].includes((i + 5) % 7) && i < 51) P.push(box('black', x + kw - 0.006, x + kw + 0.006, kb - 0.01, kb + 0.012, d * 0.08, d * 0.26, { r: 0.001 }));
  }
  P.push(box('main', -w * 0.24, w * 0.24, kb + 0.12, kb + 0.34, d * 0.05, d * 0.065, { r: 0.002 }));
  for (const x of [-0.06, 0, 0.06]) P.push(box('brass', x - 0.012, x + 0.012, 0.045, 0.055, d * 0.05, d * 0.25, { r: 0.003 }));
  return P;
}
function radiator(w, d, h) {
  const n = Math.round(w / 0.05);
  return [...range(n).map((i) => box('main', lerp(-w / 2, w / 2, i / n) + 0.004, lerp(-w / 2, w / 2, (i + 1) / n) - 0.004, 0.08, h, -d / 2, d / 2, { r: 0.015 })), box('main', -w / 2 + 0.01, w / 2 - 0.01, 0.1, 0.13, -d * 0.3, d * 0.3), box('main', -w / 2 + 0.01, w / 2 - 0.01, h - 0.05, h - 0.02, -d * 0.3, d * 0.3), box('main', -w / 2 + 0.05, -w / 2 + 0.09, 0, 0.1, -d * 0.4, d * 0.4), box('main', w / 2 - 0.09, w / 2 - 0.05, 0, 0.1, -d * 0.4, d * 0.4)];
}
function dogBed(w, d, h) {
  return [{ s: 'cyl', m: 'seat', p: [0, h * 0.25, 0], d: [w * 0.8, h * 0.5, d * 0.8], r: 0.03 }, { s: 'tor', m: 'main', p: [0, h / 2, 0], d: [w, h, d] }];
}
const treadmill = (w, d, h) => [
  box('main', -w / 2, w / 2, 0.02, 0.16, -d / 2 + 0.02, d / 2, { r: 0.02 }), box('dark', -w / 2 + 0.09, w / 2 - 0.09, 0.158, 0.166, -d / 2 + 0.25, d / 2 - 0.03), box('main', -w / 2 + 0.02, w / 2 - 0.02, 0.1, 0.26, -d / 2, -d / 2 + 0.3, { r: 0.05 }),
  ...[-1, 1].flatMap((s) => [tube('metal', [[s * (w / 2 - 0.05), 0.1, -d / 2 + 0.12], [s * (w / 2 - 0.05), h - 0.12, -d / 2 + 0.28]], 0.024), tube('metal', [[s * (w / 2 - 0.05), h - 0.3, -d / 2 + 0.26], [s * (w / 2 - 0.05), h - 0.32, -d / 2 + 0.68]], 0.018)]),
  { s: 'box', m: 'dark', p: [0, h - 0.12, -d / 2 + 0.28], d: [w - 0.04, 0.24, 0.05], r: 0.015, rot: [-22, 0, 0] },
];

// ---------------------------------------------------------------- catalogue

const LEGS = { label: 'Legs', values: { tapered: 'Tapered', block: 'Block', metal: 'Slim metal', sled: 'Sled', plinth: 'Plinth' } };
const LEGS0 = { label: 'Base', values: { ...LEGS.values, none: 'To the floor' } };
const count = (label, a, b) => ({ label, values: Object.fromEntries(range(b - a + 1).map((i) => [String(a + i), String(a + i)])) });
const YES = (label) => ({ label, values: { yes: 'Yes', no: 'No' } });
const HANDLE = { label: 'Handles', values: { bar: 'Bar', knob: 'Knob', none: 'None' } };
const FRONT = { label: 'Fronts', values: { slab: 'Flat', shaker: 'Shaker' } };
const cabinetSlots = (m, f = m) => ({ main: S('painted', m, 'Body'), front: S('painted', f, 'Fronts'), handle: S('metal', BLACK, 'Handles') });

const SOFA_OPTS = {
  arms: { label: 'Arms', values: { track: 'Track', slope: 'Sloped', rolled: 'Rolled', wood: 'Open wood', pillow: 'Pillow', none: 'Armless' } },
  back: { label: 'Back', values: { cushion: 'Loose cushions', tight: 'Tight', tufted: 'Tufted' } },
  seats: count('Seat cushions', 1, 5), legs: LEGS, pillows: YES('Throw pillows'),
};
const sofaSlots = (kind, c, a = '#a8583c') => ({ main: S(kind, c, 'Upholstery'), accent: S('linen', a, 'Pillow on the left'), accent2: S('linen', a, 'Pillow on the right'), legs: S('wood', WALNUT, 'Legs') });

/** cat: behaviour group. place: 'wall' | 'centre'. dims in centimetres [w, d, h]. */
const M = (id, group, name, dims, fn, slots, { cat = 'solid', options = {}, set = {}, place = 'wall', elev = 0, sizes = null } = {}) => ({
  id, group, name, width: dims[0] / 100, depth: dims[1] / 100, height: dims[2] / 100, fn, slots, category: cat, options, set, place, elevation: elev / 100, sizes,
});

const BED_SIZES = { 'Twin (39 × 75 in)': [107, 203], 'Full (54 × 75 in)': [145, 203], 'Queen (60 × 80 in)': [160, 215], 'King (76 × 80 in)': [201, 215], '140 × 200 cm': [148, 212], '160 × 200 cm': [168, 212], '180 × 200 cm': [188, 212] };
const TV_SIZES = Object.fromEntries([43, 50, 55, 65, 75, 85].map((i) => [`${i} in screen`, [+(i * 2.54 * 0.8716 + 1).toFixed(1), null, +(i * 2.54 * 0.4903 + 1.5).toFixed(1)]]));

const FIRE = (color) => ({ main: S('painted', color, 'Mantel'), hearth: S('marble', '#e9e7e3', 'Hearth'), frame: S('metal', '#1d1e20', 'Surround'), dark: S('plastic', '#0e0f10', 'Vents'), logs: S('bark', '#3d2e25', 'Logs'), flame: S('fire', '#ff9a3c', 'Flames'), ember: S('ember', '#ff7a2c', 'Coals'), lining: S('lining', '#a08c72', 'Inside'), glass: S('glass', '#20242a', 'Glass') });

export const CATALOG = [
  M('sofa', 'Sofas', 'Track-arm sofa', [218, 94, 84], sofa, sofaSlots('linen', '#b7ada0'), { options: SOFA_OPTS, set: { arms: 'track', back: 'cushion', seats: '3', legs: 'tapered', pillows: 'yes' } }),
  M('sofa-mid', 'Sofas', 'Mid-century sofa', [205, 85, 80], sofa, sofaSlots('velvet', '#4d6a63', '#c8a15f'), { options: SOFA_OPTS, set: { arms: 'slope', back: 'cushion', seats: '2', legs: 'tapered', pillows: 'no' } }),
  M('chesterfield', 'Sofas', 'Chesterfield', [226, 96, 77], sofa, sofaSlots('leather', '#6e3b22', '#d8c9ae'), { options: SOFA_OPTS, set: { arms: 'rolled', back: 'tufted', seats: '3', legs: 'block', pillows: 'no' } }),
  M('sofa-curved', 'Sofas', 'Curved bouclé sofa', [240, 118, 74], curvedSofa, { main: S('boucle', '#e9e3d8', 'Upholstery'), legs: S('wood', WALNUT, 'Plinth') }),
  M('loveseat', 'Sofas', 'Loveseat', [152, 88, 82], sofa, sofaSlots('linen', '#8f9a9c'), { options: SOFA_OPTS, set: { arms: 'track', back: 'cushion', seats: '2', legs: 'metal', pillows: 'no' } }),
  M('sectional', 'Sofas', 'Chaise sectional', [270, 165, 84], sectional, sofaSlots('linen', '#8d8980', '#d9cbb3'), { options: { ...SOFA_OPTS, side: { label: 'Chaise side', values: { left: 'Left', right: 'Right' } } }, set: { arms: 'track', back: 'cushion', seats: '3', legs: 'block', pillows: 'yes', side: 'left' } }),

  M('armchair', 'Chairs', 'Armchair', [82, 86, 82], sofa, sofaSlots('boucle', '#ddd3c2'), { options: SOFA_OPTS, set: { arms: 'slope', back: 'cushion', seats: '1', legs: 'tapered', pillows: 'no' } }),
  M('lounge', 'Chairs', 'Moulded lounge chair', [84, 85, 84], loungeChair, { main: S('leather', '#1f1d1c', 'Cushions'), shell: S('wood', '#6b3f28', 'Shell'), base: S('metal', '#8d9092', 'Base') }, { place: 'centre' }),
  M('shell-chair', 'Chairs', 'Moulded shell chair', [47, 53, 83], shellChair, { main: S('plastic', '#f1efe9', 'Shell'), legs: S('wood', '#c79d6d', 'Legs'), frame: S('metal', '#2a2a2c', 'Wires') }, { cat: 'seat', place: 'centre', options: { base: { label: 'Base', values: { dowel: 'Dowel legs', pedestal: 'Pedestal' } } }, set: { base: 'dowel' } }),
  M('wishbone', 'Chairs', 'Wishbone chair', [55, 51, 76], woodChair, { main: S('wood', '#c39a69', 'Frame'), seat: S('rattan', '#d9c08f', 'Seat') }, { cat: 'seat', place: 'centre', options: { seat: { label: 'Seat', values: { cord: 'Paper cord', padded: 'Padded', wood: 'Wood' } }, back: { label: 'Back', values: { wishbone: 'Wishbone', spindle: 'Spindle', slat: 'Slat' } } }, set: { seat: 'cord', back: 'wishbone' } }),
  M('dining-chair', 'Chairs', 'Upholstered dining chair', [50, 58, 86], upholsteredChair, { main: S('linen', '#a39a8c', 'Upholstery'), legs: S('wood', '#3b2a20', 'Legs') }, { cat: 'seat', place: 'centre', options: { legs: { label: 'Legs', values: { tapered: 'Tapered', metal: 'Slim metal', block: 'Block' } } }, set: { legs: 'tapered' } }),
  M('metal-chair', 'Chairs', 'Steel and leather chair', [47, 50, 78], (w, d, h) => frameSeat(w, d, h, Math.min(0.47, h * 0.62)), { main: S('leather', '#a5673f', 'Seat and back'), legs: S('metal', BLACK, 'Frame') }, { cat: 'seat', place: 'centre' }),
  M('stool', 'Chairs', 'Counter stool', [44, 46, 88], stool, { main: S('leather', '#a5673f', 'Seat'), legs: S('metal', BLACK, 'Frame') }, { cat: 'seat', place: 'centre', options: { back: { label: 'Back', values: { low: 'Low back', strap: 'Steel frame, leather strap', none: 'Backless' } } }, set: { back: 'low' } }),
  M('office-chair', 'Chairs', 'Office chair', [66, 66, 104], officeChair, { main: S('cotton', '#3a3d42', 'Upholstery'), base: S('metal', '#a9acaf', 'Base'), wheels: S('plastic', '#1d1e20', 'Wheels and arms') }, { cat: 'seat', place: 'centre' }),
  M('ottoman', 'Chairs', 'Ottoman', [70, 55, 42], ottoman, { main: S('linen', '#b7ada0', 'Upholstery'), legs: S('wood', WALNUT, 'Legs') }, { place: 'centre', options: { legs: LEGS }, set: { legs: 'tapered' } }),
  M('pouf', 'Chairs', 'Pouf', [50, 50, 38], pouf, { main: S('boucle', '#cdbba2', 'Cover') }, { place: 'centre' }),
  M('bench', 'Chairs', 'Bench', [130, 38, 46], bench, { main: S('wood', OAK, 'Seat'), legs: S('wood', OAK, 'Legs'), seat: S('linen', '#d8d0c2', 'Pad') }, { cat: 'seat', options: { legs: LEGS, pad: YES('Seat pad') }, set: { legs: 'tapered', pad: 'no' } }),

  M('dining-table', 'Tables', 'Dining table', [200, 95, 75], table, { top: S('wood', OAK, 'Top'), legs: S('wood', OAK, 'Base') }, { cat: 'table', place: 'centre', options: { shape: { label: 'Top shape', values: { rect: 'Rectangle', pill: 'Oval', round: 'Round' } }, base: { label: 'Base', values: { block: 'Block legs', tapered: 'Tapered legs', metal: 'Metal legs', trestle: 'Trestle', slab: 'Slab', pedestal: 'Pedestal' } }, top: { label: 'Top', values: { thin: 'Thin', thick: 'Thick' } } }, set: { shape: 'rect', base: 'block', top: 'thick' } }),
  M('round-table', 'Tables', 'Round pedestal table', [120, 120, 74], table, { top: S('marble', '#f1efec', 'Top'), legs: S('gloss', WHITE, 'Base') }, { cat: 'table', place: 'centre', options: { shape: { label: 'Top shape', values: { round: 'Round', pill: 'Oval', rect: 'Rectangle' } }, base: { label: 'Base', values: { pedestal: 'Pedestal', tapered: 'Tapered legs', metal: 'Metal legs', drum: 'Drum' } } }, set: { shape: 'round', base: 'pedestal' } }),
  M('coffee-table', 'Tables', 'Coffee table', [120, 60, 40], table, { top: S('wood', WALNUT, 'Top'), legs: S('wood', WALNUT, 'Base') }, { place: 'centre', options: { shape: { label: 'Top shape', values: { rect: 'Rectangle', pill: 'Oval', round: 'Round' } }, base: { label: 'Base', values: { tapered: 'Tapered legs', metal: 'Metal legs', sled: 'Sled', slab: 'Slab', drum: 'Drum', pedestal: 'Pedestal' } }, shelf: YES('Lower shelf') }, set: { shape: 'pill', base: 'slab', shelf: 'no' } }),
  M('side-table', 'Tables', 'Side table', [45, 45, 52], table, { top: S('stone', '#cbbfae', 'Top'), legs: S('metal', BLACK, 'Base') }, { place: 'centre', options: { shape: { label: 'Top shape', values: { round: 'Round', rect: 'Square' } }, base: { label: 'Base', values: { metal: 'Metal legs', tapered: 'Tapered legs', pedestal: 'Pedestal', drum: 'Drum' } } }, set: { shape: 'round', base: 'metal' } }),
  M('console', 'Tables', 'Console table', [120, 35, 78], table, { top: S('wood', OAK, 'Top'), legs: S('metal', BLACK, 'Base') }, { options: { base: { label: 'Base', values: { metal: 'Metal legs', sled: 'Sled', tapered: 'Tapered legs', slab: 'Slab' } }, shelf: YES('Lower shelf') }, set: { base: 'metal', shelf: 'yes' } }),
  M('desk', 'Tables', 'Desk', [140, 70, 75], desk, { top: S('wood', OAK, 'Top'), front: S('painted', WHITE, 'Drawers'), legs: S('metal', BLACK, 'Legs'), handle: S('metal', BLACK, 'Handles') }, { cat: 'table', options: { base: { label: 'Legs', values: { metal: 'Slim metal', tapered: 'Tapered', block: 'Block', sled: 'Sled' } }, drawers: { label: 'Drawers', values: { slim: 'Slim row', pedestal: 'Side pedestal', none: 'None' } } }, set: { base: 'tapered', drawers: 'slim' } }),

  M('bed', 'Beds', 'Upholstered bed', [160, 215, 110], bed, { frame: S('linen', '#a99f91', 'Frame'), mattress: S('cotton', '#f5f3ee', 'Mattress'), sheet: S('cotton', '#f7f5f0', 'Sheets'), duvet: S('linen', '#dfd8cb', 'Duvet'), accent: S('linen', '#8b6b52', 'Throw') }, { options: { head: { label: 'Headboard', values: { channel: 'Channel', panel: 'Panel', slatted: 'Slatted', none: 'None' } }, base: { label: 'Base', values: { legs: 'On legs', storage: 'Storage drawers' } }, throw: YES('Throw') }, set: { head: 'channel', base: 'legs', throw: 'yes' }, sizes: BED_SIZES }),
  M('bed-wood', 'Beds', 'Wooden bed', [160, 212, 95], bed, { frame: S('wood', OAK, 'Frame'), mattress: S('cotton', '#f5f3ee', 'Mattress'), sheet: S('cotton', '#f7f5f0', 'Sheets'), duvet: S('linen', '#8f9d9a', 'Duvet'), accent: S('linen', '#d8c9ae', 'Throw') }, { options: { head: { label: 'Headboard', values: { slatted: 'Slatted', panel: 'Panel', none: 'None' } }, base: { label: 'Base', values: { legs: 'On legs', storage: 'Storage drawers' } }, throw: YES('Throw') }, set: { head: 'slatted', base: 'legs', throw: 'no' }, sizes: BED_SIZES }),
  M('bunk', 'Beds', 'Bunk bed', [207, 98, 165], bunk, { frame: S('wood', '#d1ad80', 'Frame'), mattress: S('cotton', '#f5f3ee', 'Mattress'), sheet: S('cotton', '#ffffff', 'Pillow'), duvet: S('cotton', '#6e8aa3', 'Duvet') }),
  M('crib', 'Beds', 'Crib', [124, 67, 85], crib, { frame: S('painted', WHITE, 'Frame'), mattress: S('cotton', '#f7f5f0', 'Mattress') }),
  M('nightstand', 'Beds', 'Nightstand', [48, 40, 55], nightstand, { main: S('wood', OAK, 'Body'), front: S('wood', OAK, 'Fronts'), legs: S('wood', OAK, 'Legs'), handle: S('metal', BRASS, 'Handles') }, { options: { rows: count('Drawers', 1, 3), legs: LEGS0, handle: HANDLE, front: FRONT }, set: { rows: '2', legs: 'tapered', handle: 'knob', front: 'slab' } }),

  M('dresser', 'Storage', 'Dresser', [150, 48, 80], drawersUnit, { main: S('wood', OAK, 'Body'), front: S('wood', OAK, 'Fronts'), legs: S('wood', OAK, 'Legs'), handle: S('metal', BLACK, 'Handles') }, { options: { rows: count('Rows', 1, 6), cols: count('Columns', 1, 4), legs: LEGS0, handle: HANDLE, front: FRONT }, set: { rows: '3', cols: '2', legs: 'tapered', handle: 'bar', front: 'slab' } }),
  M('wardrobe', 'Storage', 'Wardrobe', [150, 60, 210], wardrobe, { ...cabinetSlots('#ece8e0'), mirror: S('mirror', '#e8edf0', 'Mirror') }, { options: { doors: count('Doors', 1, 6), lower: { label: 'Lower part', values: { doors: 'Full-height doors', drawers: 'Drawers' } }, handle: HANDLE, front: FRONT, mirror: YES('Mirror door') }, set: { doors: '3', lower: 'doors', handle: 'bar', front: 'slab', mirror: 'no' } }),
  M('bookshelf', 'Storage', 'Bookshelf', [80, 30, 200], bookshelf, { main: S('wood', OAK, 'Shelves'), vase: S('ceramic', '#d9d3c8', 'Vase'), ...BOOKS }, { options: { rows: count('Rows', 1, 8), cols: count('Columns', 1, 6), backing: YES('Back panel'), styling: { label: 'Contents', values: { books: 'Books', empty: 'Empty' } } }, set: { rows: '6', cols: '1', backing: 'yes', styling: 'books' } }),
  M('cube-shelf', 'Storage', 'Cube shelf', [147, 39, 147], bookshelf, { main: S('painted', WHITE, 'Shelves'), vase: S('ceramic', '#b9785a', 'Vase'), ...BOOKS }, { options: { rows: count('Rows', 1, 8), cols: count('Columns', 1, 6), backing: YES('Back panel'), styling: { label: 'Contents', values: { books: 'Books', empty: 'Empty' } } }, set: { rows: '4', cols: '4', backing: 'no', styling: 'books' } }),
  M('tv-stand', 'Storage', 'Media console', [180, 42, 50], mediaUnit, { main: S('wood', WALNUT, 'Body'), front: S('wood', WALNUT, 'Fronts'), legs: S('metal', BLACK, 'Legs') }, { options: { front: { label: 'Fronts', values: { slatted: 'Slatted', slab: 'Flat', mixed: 'Doors and shelves', open: 'Open shelves' } }, legs: LEGS0 }, set: { front: 'slatted', legs: 'metal' } }),
  M('sideboard', 'Storage', 'Sideboard', [170, 45, 78], mediaUnit, { main: S('wood', OAK, 'Body'), front: S('rattan', '#d8bd90', 'Fronts'), legs: S('wood', OAK, 'Legs') }, { options: { front: { label: 'Fronts', values: { slab: 'Flat', slatted: 'Slatted', mixed: 'Doors and shelves', open: 'Open shelves' } }, legs: LEGS0 }, set: { front: 'slab', legs: 'tapered' } }),
  M('wall-shelf', 'Storage', 'Wall shelf', [90, 24, 4], wallShelf, { main: S('wood', OAK, 'Shelf') }, { cat: 'wall', elev: 140 }),

  M('base-cabinet', 'Kitchen', 'Base cabinets', [240, 63, 91], baseCabinets, { ...cabinetSlots('#dcdcd3'), top: S('stone', '#e9e6e0', 'Counter'), kick: S('painted', '#3a3a3a', 'Toe kick'), steel: S('metal', STEEL, 'Sink and tap') }, { options: { sink: YES('Sink'), handle: HANDLE, front: FRONT }, set: { sink: 'yes', handle: 'bar', front: 'shaker' } }),
  M('upper-cabinet', 'Kitchen', 'Wall cabinets', [180, 35, 76], upperCabinets, cabinetSlots('#dcdcd3'), { cat: 'wall', elev: 140, options: { handle: HANDLE, front: FRONT }, set: { handle: 'bar', front: 'shaker' } }),
  M('island', 'Kitchen', 'Kitchen island', [180, 95, 92], island, { ...cabinetSlots('#4b5a56'), top: S('marble', '#f0eeea', 'Counter'), kick: S('painted', '#2d2d2d', 'Toe kick'), steel: S('metal', '#b9bcbe', 'Sink, tap and microwave'), dark: S('gloss', '#111214', 'Microwave door') }, { place: 'centre', options: { sink: YES('Sink'), microwave: YES('Built-in microwave'), handle: HANDLE, front: FRONT }, set: { sink: 'no', microwave: 'no', handle: 'bar', front: 'shaker' } }),
  M('fridge', 'Kitchen', 'Refrigerator', [91, 74, 178], fridge, { main: S('metal', '#b9bcbe', 'Body'), handle: S('metal', '#8f9395', 'Handles'), kick: S('plastic', '#222222', 'Grille') }, { options: { doors: { label: 'Doors', values: { french: 'French door', single: 'Single door' } } }, set: { doors: 'french' } }),
  M('range', 'Kitchen', 'Range', [76, 68, 92], range_, { main: S('metal', '#b9bcbe', 'Body'), top: S('gloss', '#1c1d1f', 'Cooktop'), glass: S('gloss', '#101113', 'Glass'), handle: S('metal', '#8f9395', 'Handles') }),
  M('washer', 'Kitchen', 'Washing machine', [60, 62, 85], washer, { main: S('gloss', '#f4f4f2', 'Body'), dark: S('gloss', '#24272b', 'Door glass'), handle: S('metal', '#a9adb0', 'Trim') }),

  M('side-fridge', 'Kitchen', 'Side-by-side refrigerator', [91, 80, 178], fx.sideFridge, { main: S('metal', '#b9bcbe', 'Body'), handle: S('metal', '#8f9395', 'Handles'), kick: S('gloss', '#1b1c1e', 'Dispenser and grille'), screen: S('screen', '#0c1a24', 'Display') }),
  M('retro-fridge', 'Kitchen', 'Retro refrigerator', [60, 70, 172], fx.retroFridge, { main: S('gloss', '#a9c9bd', 'Body'), handle: S('metal', STEEL, 'Handles') }),
  M('wine-fridge', 'Kitchen', 'Wine fridge', [60, 58, 87], fx.wineFridge, { main: S('plastic', '#1a1b1d', 'Body'), handle: S('metal', '#b9bcbe', 'Door frame'), glass: S('glass', '#cfd8d8', 'Glass'), shelf: S('wood', OAK, 'Shelves'), bottle: S('gloss', '#23331f', 'Bottles') }),
  M('freezer', 'Kitchen', 'Chest freezer', [95, 60, 85], fx.freezer, { main: S('gloss', '#f4f4f2', 'Body'), dark: S('plastic', '#2b2c2e', 'Base'), handle: S('plastic', '#c4c6c8', 'Handle') }),
  M('pro-range', 'Kitchen', 'Gas range, 6 burners', [91, 70, 92], fx.proRange, { main: S('metal', '#c0c3c5', 'Body'), dark: S('metal', '#202124', 'Grates'), glass: S('gloss', '#101113', 'Glass'), handle: S('metal', '#8f9395', 'Handles and knobs'), metal: S('metal', BRASS, 'Burners') }),
  M('wall-oven', 'Kitchen', 'Wall oven', [76, 62, 132], fx.wallOven, { main: S('metal', '#b9bcbe', 'Door'), dark: S('gloss', '#17181a', 'Body'), glass: S('gloss', '#0f1012', 'Glass'), handle: S('metal', '#8f9395', 'Handles'), screen: S('screen', '#10202c', 'Display') }, { options: { ovens: { label: 'Ovens', values: { double: 'Two', single: 'One' } } }, set: { ovens: 'double' } }),
  M('cooktop', 'Kitchen', 'Cooktop', [76, 52, 1.2], fx.cooktop, { top: S('gloss', '#121315', 'Glass'), metal: S('metal', '#8f9395', 'Rings'), dark: S('metal', '#1c1d1f', 'Grates') }, { cat: 'small', elev: 91, options: { type: { label: 'Type', values: { induction: 'Induction', gas: 'Gas' } } }, set: { type: 'induction' } }),
  M('hood', 'Kitchen', 'Range hood', [76, 50, 90], fx.hood, { main: S('metal', '#b9bcbe', 'Body'), dark: S('metal', '#5d6164', 'Filter') }, { cat: 'wall', elev: 158, options: { style: { label: 'Style', values: { chimney: 'Chimney', under: 'Under cabinet' } } }, set: { style: 'chimney' } }),
  M('microwave', 'Kitchen', 'Microwave', [52, 38, 30], fx.microwave, { main: S('metal', '#b9bcbe', 'Body'), dark: S('gloss', '#111214', 'Door'), handle: S('metal', '#8f9395', 'Handle and keys'), screen: S('screen', '#10202c', 'Display') }, { cat: 'small', elev: 91 }),
  M('otr-microwave', 'Kitchen', 'Over-the-range microwave', [76, 41, 43], fx.microwave, { main: S('metal', '#b9bcbe', 'Body'), dark: S('gloss', '#111214', 'Door'), handle: S('metal', '#8f9395', 'Handle and keys'), screen: S('screen', '#10202c', 'Display') }, { cat: 'wall', elev: 140, set: { mount: 'over' } }),
  M('dishwasher', 'Kitchen', 'Dishwasher', [60, 62, 86], fx.dishwasher, { main: S('metal', '#b9bcbe', 'Front'), dark: S('plastic', '#1d1e20', 'Body'), handle: S('metal', '#8f9395', 'Handle') }, { options: { controls: { label: 'Controls', values: { hidden: 'Hidden', front: 'On the front' } } }, set: { controls: 'hidden' } }),
  M('coffee-machine', 'Kitchen', 'Espresso machine', [32, 40, 41], fx.coffeeMachine, { main: S('metal', '#c4c7c9', 'Body'), dark: S('plastic', '#1b1c1e', 'Base and handle'), metal: S('metal', '#9a9ea1', 'Fittings'), cup: S('ceramic', '#fafaf8', 'Cup') }, { cat: 'small', elev: 91 }),
  M('kettle', 'Kitchen', 'Kettle', [22, 16, 24], fx.kettle, { main: S('metal', '#c4c7c9', 'Body'), dark: S('plastic', '#1b1c1e', 'Handle and base') }, { cat: 'small', elev: 91 }),
  M('toaster', 'Kitchen', 'Toaster', [28, 18, 19], fx.toaster, { main: S('gloss', '#d8d2c4', 'Body'), dark: S('plastic', '#1b1c1e', 'Slots') }, { cat: 'small', elev: 91 }),
  M('mixer', 'Kitchen', 'Stand mixer', [22, 36, 36], fx.mixer, { main: S('gloss', '#a5342f', 'Body'), metal: S('metal', '#c9cccd', 'Bowl') }, { cat: 'small', elev: 91 }),
  M('dryer', 'Kitchen', 'Dryer', [60, 62, 85], fx.laundry, { main: S('gloss', '#f4f4f2', 'Body'), dark: S('gloss', '#24272b', 'Door glass'), handle: S('metal', '#a9adb0', 'Trim') }),
  M('laundry-tower', 'Kitchen', 'Stacked washer and dryer', [69, 78, 190], fx.laundry, { main: S('gloss', '#f4f4f2', 'Body'), dark: S('gloss', '#24272b', 'Door glass'), handle: S('metal', '#a9adb0', 'Trim') }, { set: { stack: 'yes' } }),
  M('ev-charger', 'Decor', 'Car charger', [30, 14, 85], evCharger, { main: S('plastic', '#2b2d2f', 'Body'), dark: S('plastic', '#17181a', 'Cable'), light: S('light', '#7fe0a0', 'Lamp') }, { cat: 'wall', elev: 70 }),
  M('pipe', 'Decor', 'Pipe run', [200, 8, 8], pipeRun, { main: S('plastic', '#1d1e20', 'Pipe'), metal: S('metal', '#8f9294', 'Clips') }, { cat: 'wall', elev: 215 }),
  M('water-heater', 'Kitchen', 'Water heater', [52, 52, 150], waterHeater, { main: S('painted', '#e6e7e6', 'Tank'), dark: S('plastic', '#3a3d40', 'Base and controls'), pipe: S('metal', '#b0764a', 'Pipes') }),
  M('laundry-sink', 'Kitchen', 'Laundry sink', [61, 58, 86], fx.laundrySink, { main: S('plastic', '#f3f3f0', 'Basin'), metal: S('metal', STEEL, 'Legs and tap') }),

  M('toilet', 'Bath', 'Toilet', [38, 68, 78], toilet, { main: S('ceramic', '#fafaf8', 'Ceramic'), metal: S('metal', STEEL, 'Button'), lid: S('ceramic', '#fafaf8', 'Lid'), water: S('glass', '#c4dde2', 'Water') }),
  M('vanity', 'Bath', 'Vanity', [90, 50, 88], vanity, { main: S('wood', OAK, 'Body'), front: S('wood', OAK, 'Fronts'), top: S('stone', '#eeebe5', 'Counter'), basin: S('ceramic', '#fbfbf9', 'Basin'), handle: S('metal', BLACK, 'Tap and handles') }, { options: { mount: { label: 'Mount', values: { floating: 'Floating', floor: 'Floor' } }, handle: HANDLE, front: FRONT, basins: { label: 'Basins', values: { auto: 'Two on wide ones', one: 'One' } } }, set: { basins: 'auto', mount: 'floating', handle: 'bar', front: 'slab' } }),
  M('bathtub', 'Bath', 'Bathtub', [168, 78, 58], bathtub, { main: S('ceramic', '#fbfbf9', 'Tub'), metal: S('metal', STEEL, 'Drain') }, { options: { style: { label: 'Style', values: { freestanding: 'Freestanding', alcove: 'Alcove' } } }, set: { style: 'freestanding' } }),
  M('shower', 'Bath', 'Glass shower', [90, 90, 205], shower, { main: S('ceramic', '#f3f2ee', 'Tray'), glass: S('glass', '#dfeeee', 'Glass'), metal: S('metal', '#2b2c2e', 'Fittings') }),

  M('skirted-toilet', 'Bath', 'Skirted toilet', [38, 71, 76], fx.skirtedToilet, { main: S('ceramic', '#fafaf8', 'Ceramic'), metal: S('metal', STEEL, 'Button'), lid: S('ceramic', '#fafaf8', 'Lid'), water: S('glass', '#c4dde2', 'Water') }),
  M('wall-toilet', 'Bath', 'Wall-hung toilet', [37, 54, 112], fx.wallToilet, { main: S('ceramic', '#fafaf8', 'Ceramic'), metal: S('metal', STEEL, 'Flush plate'), lid: S('ceramic', '#fafaf8', 'Lid'), water: S('glass', '#c4dde2', 'Water') }),
  M('bidet', 'Bath', 'Bidet', [37, 56, 40], fx.bidet, { main: S('ceramic', '#fafaf8', 'Ceramic'), metal: S('metal', STEEL, 'Tap') }),
  M('walk-in-shower', 'Bath', 'Walk-in shower', [150, 90, 210], fx.showerRoom, { main: S('ceramic', '#f3f2ee', 'Tray'), tile: S('ceramic', '#e6e2d9', 'Wall panels'), glass: S('glass', '#dfeeee', 'Glass'), metal: S('metal', '#2b2c2e', 'Fittings') }, { options: { style: { label: 'Front', values: { walkin: 'Open with one pane', sliding: 'Sliding door', corner: 'Corner, two glass sides' } }, bench: YES('Bench'), walls: YES('Wall panels') }, set: { style: 'walkin', bench: 'no', walls: 'yes' } }),
  M('sliding-shower', 'Bath', 'Alcove shower, sliding door', [152, 81, 205], fx.showerRoom, { main: S('ceramic', '#f3f2ee', 'Tray'), tile: S('ceramic', '#e6e2d9', 'Wall panels'), glass: S('glass', '#dfeeee', 'Glass'), metal: S('metal', '#2b2c2e', 'Fittings') }, { options: { bench: YES('Bench'), walls: YES('Wall panels') }, set: { style: 'sliding', bench: 'no', walls: 'yes' } }),
  M('corner-shower', 'Bath', 'Corner shower', [100, 100, 205], fx.showerRoom, { main: S('ceramic', '#f3f2ee', 'Tray'), tile: S('ceramic', '#e6e2d9', 'Wall panels'), glass: S('glass', '#dfeeee', 'Glass'), metal: S('metal', '#2b2c2e', 'Fittings') }, { options: { bench: YES('Bench'), walls: YES('Wall panels') }, set: { style: 'corner', bench: 'no', walls: 'yes' } }),
  M('tub-shower', 'Bath', 'Tub and shower', [152, 78, 215], fx.tubShower, { main: S('ceramic', '#fbfbf9', 'Tub'), tile: S('ceramic', '#e8e5de', 'Wall panels'), glass: S('glass', '#dfeeee', 'Glass'), metal: S('metal', STEEL, 'Fittings'), cloth: S('linen', '#ece7dc', 'Curtain') }, { options: { screen: { label: 'Front', values: { glass: 'Glass doors', curtain: 'Curtain', none: 'Open' } } }, set: { screen: 'glass' } }),
  M('claw-tub', 'Bath', 'Claw-foot tub', [168, 76, 60], fx.clawTub, { main: S('ceramic', '#fbfbf9', 'Tub'), metal: S('metal', BRASS, 'Feet and taps') }, { place: 'centre' }),
  M('jet-tub', 'Bath', 'Built-in jet tub', [182, 106, 58], fx.jetTub, { main: S('ceramic', '#fbfbf9', 'Tub'), front: S('ceramic', '#dcd7cc', 'Surround'), metal: S('metal', STEEL, 'Jets and taps') }, { options: { shape: { label: 'Shape', values: { rect: 'Straight', corner: 'Across a corner' } }, ledge: { label: 'Ledge', values: { tub: 'Like the tub', tiled: 'Like the surround' } } }, set: { shape: 'rect', ledge: 'tub' } }),
  M('pedestal-sink', 'Bath', 'Pedestal sink', [58, 47, 86], fx.pedestalSink, { main: S('ceramic', '#fbfbf9', 'Ceramic'), metal: S('metal', STEEL, 'Tap') }),
  M('wall-sink', 'Bath', 'Wall-mounted sink', [50, 36, 86], fx.wallSink, { main: S('ceramic', '#fbfbf9', 'Ceramic'), metal: S('metal', BLACK, 'Tap and trap') }),
  M('medicine-cabinet', 'Bath', 'Mirror cabinet', [60, 13, 70], fx.medicineCabinet, { main: S('painted', '#f3f2ee', 'Cabinet'), mirror: S('mirror', '#e8edf0', 'Mirror') }, { cat: 'wall', elev: 120 }),
  M('towel-rail', 'Bath', 'Heated towel rail', [50, 11, 110], fx.towelRail, { main: S('metal', STEEL, 'Rail'), cloth: S('cotton', '#dfe6e2', 'Towel') }, { cat: 'wall', elev: 70 }),

  M('tv', 'Lights and screens', 'Television', [123, 25, 78], tv, { main: S('plastic', '#17181a', 'Body'), screen: S('screen', '#0c0e12', 'Screen') }, { cat: 'wall', elev: 50, options: { mount: { label: 'Mount', values: { stand: 'On feet', wall: 'Wall' } } }, set: { mount: 'stand' }, sizes: TV_SIZES }),
  M('tv-large', 'Lights and screens', 'Large television', [167, 30, 104], fx.tvSet, { main: S('plastic', '#141517', 'Body'), screen: S('screen', '#0c0e12', 'Screen'), metal: S('metal', '#3b3d40', 'Foot') }, { cat: 'small', elev: 50 }),
  M('frame-tv', 'Lights and screens', 'Picture-frame TV', [146, 4, 83], fx.tvSet, { back: S('plastic', '#17181a', 'Back'), art: S('art', '#7c8f86', 'Picture'), frame: S('wood', OAK, 'Frame') }, { cat: 'wall', elev: 95, set: { look: 'frame' } }),
  M('easel-tv', 'Lights and screens', 'TV on an easel', [123, 60, 145], fx.tvSet, { main: S('plastic', '#141517', 'Body'), screen: S('screen', '#0c0e12', 'Screen'), legs: S('wood', OAK, 'Easel') }, { set: { look: 'easel' } }),
  M('projector-screen', 'Lights and screens', 'Projector screen', [240, 10, 165], fx.projectorScreen, { main: S('painted', '#f7f7f5', 'Screen'), dark: S('plastic', '#17181a', 'Border'), case: S('painted', '#f1f0ec', 'Case') }, { cat: 'wall', elev: 65 }),
  M('projector', 'Lights and screens', 'Projector', [34, 28, 12], fx.projector, { main: S('plastic', '#f0f0ee', 'Body'), dark: S('plastic', '#1b1c1e', 'Lens ring'), glass: S('gloss', '#26364a', 'Lens') }, { cat: 'small', elev: 45 }),
  M('soundbar', 'Lights and screens', 'Soundbar', [110, 11, 7], fx.soundbar, { main: S('plastic', '#1b1c1e', 'Body'), grille: S('linen', '#2a2b2e', 'Grille'), screen: S('screen', '#10202c', 'Display') }, { cat: 'small', elev: 50 }),
  M('speaker', 'Lights and screens', 'Floor speaker', [22, 30, 100], fx.speaker, { main: S('wood', WALNUT, 'Cabinet'), dark: S('plastic', '#17181a', 'Drivers'), metal: S('metal', '#8f9395', 'Rings') }),
  M('floor-lamp', 'Lights and screens', 'Floor lamp', [42, 42, 155], floorLamp, { shade: S('light', '#f6e9cf', 'Shade'), bulb: S('light', '#ffe2b0', 'Bulb'), metal: S('metal', BRASS, 'Metal'), base: S('marble', '#efece7', 'Base'), legs: S('wood', OAK, 'Legs') }, { options: { style: { label: 'Style', values: { classic: 'Classic', tripod: 'Tripod', arc: 'Arc' } } }, set: { style: 'classic' } }),
  M('arc-lamp', 'Lights and screens', 'Arc lamp', [150, 34, 200], floorLamp, { shade: S('light', '#f6e9cf', 'Shade'), bulb: S('light', '#ffe2b0', 'Bulb'), metal: S('metal', BRASS, 'Metal'), base: S('marble', '#efece7', 'Base'), legs: S('wood', OAK, 'Legs') }, { set: { style: 'arc' } }),
  M('table-lamp', 'Lights and screens', 'Table lamp', [34, 34, 52], tableLamp, { shade: S('light', '#f6e9cf', 'Shade'), bulb: S('light', '#ffe2b0', 'Bulb'), base: S('ceramic', '#8d9a8f', 'Base') }, { cat: 'small', elev: 55, options: { style: { label: 'Style', values: { shade: 'Fabric shade', dome: 'Mushroom' } } }, set: { style: 'shade' } }),
  M('wall-sconce', 'Lights and screens', 'Wall light, up and down', [20, 9, 11], sconce, { metal: S('metal', BLACK, 'Body'), bulb: S('light', '#ffe9c8', 'Light') }, { cat: 'wall', elev: 165 }),
  M('pendant', 'Lights and screens', 'Pendant light', [50, 50, 90], pendant, { shade: S('rattan', '#c9a670', 'Shade'), bulb: S('light', '#fff0d2', 'Bulb'), metal: S('metal', BLACK, 'Cord') }, { cat: 'ceiling', place: 'centre', options: { style: { label: 'Style', values: { woven: 'Woven', dome: 'Dome', globe: 'Globe', sputnik: 'Rods with bulbs' } } }, set: { style: 'woven' } }),

  M('half-wall', 'Stairs', 'Half wall', [120, 12, 105], (w, d, h, o) => halfWall(w, d, h, o, false), { main: S('painted', WHITE, 'Wall'), top: S('painted', WHITE, 'Top board') }),
  M('half-wall-cabinet', 'Stairs', 'Half wall with glass cabinet', [110, 32, 102], (w, d, h, o) => halfWall(w, d, h, o, true), { main: S('painted', WHITE, 'Body'), top: S('painted', WHITE, 'Top board'), pane: S('gloss', '#c9d0cd', 'Frosted glass') }),
  M('stairs', 'Stairs', 'Staircase', [95, 390, 310], stairs, { tread: S('wood', OAK, 'Steps'), riser: S('painted', WHITE, 'Risers'), post: S('metal', BLACK, 'Balusters'), rail: S('wood', OAK, 'Handrail'), under: S('painted', WHITE, 'Underneath') }, { cat: 'stairs', options: { shape: { label: 'Shape', values: { straight: 'Straight', l: 'Quarter turn', u: 'Half turn' } }, under: { label: 'Underneath', values: { open: 'Open steps', closed: 'Boarded slope' } }, corner: { label: 'In the corner', values: { flat: 'Landing', winder: 'Wedge steps' } }, turn: { label: 'Turns to the', values: { left: 'Left', right: 'Right' } }, rail: { label: 'Handrail', values: { left: 'Left side', right: 'Right side', both: 'Both sides', wall: 'On the wall', none: 'None' } } }, set: { shape: 'straight', turn: 'left', rail: 'left' } }),

  M('rug', 'Decor', 'Area rug', [240, 170, 1.2], rug, { main: S('rug', '#cfc3ae', 'Pile'), border: S('rug', '#8a7a66', 'Border') }, { cat: 'rug', place: 'centre', options: { border: YES('Border'), shape: { label: 'Shape', values: { rect: 'Rectangle', round: 'Round' } } }, set: { border: 'yes', shape: 'rect' } }),
  M('plant', 'Decor', 'Potted plant', [75, 75, 160], plant, { leaf: S('leaf', '#4c6b41', 'Leaves'), stem: S('foliage', '#6f8a4c', 'Leaf stalks'), trunk: S('bark', '#7a6248', 'Stem'), pot: S('ceramic', '#d8d2c6', 'Pot'), basket: S('rattan', '#b08d5c', 'Basket'), soil: S('soil', '#4a392c', 'Soil') }, { options: { kind: { label: 'Plant', values: PLANTS }, pot: { label: 'Pot', values: POTS } }, set: { kind: 'fiddle', pot: 'straight' } }),
  M('mirror', 'Decor', 'Mirror', [70, 3, 170], mirrorPiece, { frame: S('metal', BLACK, 'Frame'), mirror: S('mirror', '#e8edf0', 'Mirror') }, { cat: 'wall', elev: 5, options: { shape: { label: 'Shape', values: { arch: 'Arched', rect: 'Rectangle', round: 'Round' } } }, set: { shape: 'arch' } }),
  M('picture', 'Decor', 'Framed art', [70, 3, 100], picture, { frame: S('wood', OAK, 'Frame'), mount: S('painted', '#faf8f3', 'Mount'), art: S('art', '#c46a4a', 'Art'), paper: S('painted', '#efe7d9', 'Paper'), tone1: S('painted', '#8c8a64', 'First shape'), tone2: S('painted', '#c9a06c', 'Second shape'), tone3: S('painted', '#a9683f', 'Third shape') }, { cat: 'wall', elev: 110, options: { design: { label: 'Design', values: { sun: 'Sun and sea', shapes: 'Soft shapes', hills: 'Hills', arches: 'Half rounds' } } }, set: { design: 'sun' } }),
  M('tile-panel', 'Decor', 'Tiled wall panel', [120, 1.2, 50], tilePanel, { tile1: S('stone', '#4a3d35', 'Tiles'), tile2: S('gloss', '#d9cbb4', 'Second tile'), tile3: S('gloss', '#8c6b4c', 'Third tile'), tile4: S('gloss', '#b9c0bf', 'Fourth tile'), grout: S('painted', '#8f8a82', 'Grout') }, { cat: 'wall', elev: 90, options: { tiles: { label: 'Tiles', values: { mosaic: 'Mixed strips', large: 'Large tiles', slab: 'One slab' } } }, set: { tiles: 'mosaic' } }),
  M('vase', 'Decor', 'Branches in a vase', [34, 34, 46], vase, { pot: S('ceramic', '#b89c84', 'Vase'), stem: S('bark', '#6d5a3c', 'Stems'), leaf: S('leaf', '#77733f', 'Leaves'), bloom: S('painted', '#e9dfae', 'Blossom') }, { cat: 'small', elev: 75, options: { style: { label: 'Vase', values: { round: 'Round', bottle: 'Tall' } } }, set: { style: 'round' } }),
  M('books', 'Decor', 'Books and a bowl', [34, 24, 9], booksAndBowl, { book1: S('cotton', '#e6e1d6', 'Top book'), book2: S('cotton', '#a9a79c', 'Lower book'), paper: S('painted', '#f4f1e8', 'Pages'), bowl: S('ceramic', '#8d8679', 'Bowl') }, { cat: 'small', elev: 42, options: { bowl: YES('Bowl') }, set: { bowl: 'yes' } }),
  M('curtains', 'Decor', 'Curtains', [220, 14, 240], curtains, { main: S('linen', '#e8e1d5', 'Fabric'), metal: S('metal', BLACK, 'Rod') }, { cat: 'wall' }),
  M('piano', 'Decor', 'Upright piano', [148, 58, 121], piano, { main: S('gloss', '#17171a', 'Case'), keys: S('gloss', '#f8f6ef', 'White keys'), black: S('gloss', '#121212', 'Black keys'), brass: S('metal', BRASS, 'Pedals') }),
  M('fireplace', 'Decor', 'Fireplace with mantel', [150, 42, 122], fx.fireplace, FIRE('#f4f3ef'), { set: { warmth: 1900 } }),
  M('corner-fireplace', 'Decor', 'Corner fireplace', [128, 128, 122], fx.cornerFireplace, FIRE('#f4f3ef'), { options: { surround: { label: 'Round the fire', values: { plain: 'Like the mantel', stone: 'Dark stone' } } }, set: { warmth: 1900, surround: 'plain' } }),
  M('heat-pump', 'Decor', 'Wall heat pump', [84, 22, 29], fx.heatPump, { main: S('plastic', '#f5f5f3', 'Body'), dark: S('plastic', '#3a3c3e', 'Vents') }, { cat: 'wall', elev: 208 }),
  M('radiator', 'Decor', 'Radiator', [100, 11, 60], radiator, { main: S('painted', '#f4f3ef', 'Body') }),
  M('treadmill', 'Decor', 'Treadmill', [84, 178, 140], treadmill, { main: S('plastic', '#34373b', 'Body'), dark: S('plastic', '#17181a', 'Belt'), metal: S('metal', '#8f9395', 'Frame') }, { place: 'centre' }),
  M('dog-bed', 'Decor', 'Pet bed', [80, 65, 18], dogBed, { main: S('boucle', '#b9a88f', 'Bolster'), seat: S('cotton', '#efe9dd', 'Cushion') }),
];

export const MODELS = new Map(CATALOG.map((m) => [m.id, m]));

/** Old projects stored a bare category; map them to today's models. */
export const LEGACY = {
  sofa: 'sofa', sectional: 'sectional', bed: 'bed', table: 'dining-table', 'round-table': 'round-table', desk: 'desk',
  'coffee-table': 'coffee-table', chair: 'armchair', 'tv-stand': 'tv-stand', bookshelf: 'bookshelf', rug: 'rug',
};

/** A new catalogue item ready for the store (position is set by the caller). */
export function newItem(id, over = {}) {
  const m = MODELS.get(id);
  if (!m) throw new Error(`Unknown model ${id}`);
  return {
    name: m.name, model: id, category: m.category, width: m.width, depth: m.depth, height: m.height, elevation: m.elevation,
    ...over, options: { ...m.set, ...over.options }, slots: over.slots || {},
  };
}

/** Material slots in effect for an item: model defaults overlaid with the user's choices. */
export function itemSlots(item) {
  const base = item.spec?.slots || MODELS.get(item.model)?.slots || { main: S('painted', item.color || '#8b8378', 'Main') };
  const out = {};
  for (const [k, v] of Object.entries(base)) out[k] = { ...v, ...(item.slots?.[k] || {}) };
  if (base.accent2 && item.slots?.accent && !item.slots.accent2) out.accent2 = { ...out.accent2, ...item.slots.accent }; // one colour given: both pillows
  return out;
}

const cache = new Map();
/** The part list for an item, at its size. */
export function itemParts(item) {
  if (item.spec) return item.spec.parts;
  const m = MODELS.get(item.model);
  if (!m) return [box('main', -item.width / 2, item.width / 2, 0, item.height, -item.depth / 2, item.depth / 2)];
  const o = { ...m.set, ...item.options };
  const key = `${m.id}|${item.width}|${item.depth}|${item.height}|${JSON.stringify(o)}`;
  let parts = cache.get(key);
  if (!parts) {
    parts = m.fn(item.width, item.depth, item.height, o);
    if (cache.size > 300) cache.clear();
    cache.set(key, parts);
  }
  return parts;
}

/** Slots that the current parts really use, so the inspector hides the rest. */
export const usedSlots = (item) => new Set(itemParts(item).map((p) => p.m));

/** Sizes that must follow an option: dropping a headboard lowers the bed, a round top is as deep as wide. */
export function sizeForOption(item, key, value) {
  const m = MODELS.get(item.model);
  if (key === 'head') return { height: value === 'none' ? 0.73 : Math.max(item.height, m.height) };
  if (key === 'back' && item.model === 'stool') return { height: value === 'none' ? 0.66 : m.height };
  if (key === 'shape' && value === 'round') return item.model === 'mirror' ? { height: item.width } : { depth: item.width };
  if (key === 'shape' && item.model === 'mirror') return { height: m.height };
  if (key === 'shape' && item.width === item.depth && !(m.width === m.depth)) return { depth: m.depth };
  if (key === 'style' && item.model === 'floor-lamp') return value === 'arc' ? { width: 1.5, depth: 0.34, height: 2 } : { width: m.width, depth: m.depth, height: m.height };
  if (key === 'mount' && item.model === 'tv') return { depth: value === 'wall' ? 0.065 : m.depth };
  if (key === 'kind' && value === 'snake') return { width: 0.45, depth: 0.45, height: 0.95 };
  if (key === 'kind') return { width: m.width, depth: m.depth, height: m.height };
  if (key === 'base' && value === 'pedestal' && item.model === 'coffee-table') return {};
  return {};
}
