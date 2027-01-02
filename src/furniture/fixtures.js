/** Bathroom, laundry and kitchen pieces and televisions, as part lists (see parts.js). Origin on the floor, back at -d/2. */
import { box, cyl, tube } from './parts.js';

/** Marks what stands above a piece's stated height, such as a tap over its counter. */
const over = (...parts) => parts.map((p) => ({ ...p, over: true }));
const range = (n) => Array.from({ length: n }, (_, i) => i);
const oval = (a, b, z, front = 1.08, n = 32) => range(n).map((i) => { const t = (i / n) * Math.PI * 2; return [Math.cos(t) * a, z + Math.sin(t) * b * (Math.sin(t) > 0 ? front : 2 - front)]; });
const knob = (m, x, y, z, dia, t = 0.024) => ({ s: 'cyl', m, p: [x, y, z + t / 2], d: [dia, t, dia], rot: [90, 0, 0] });
/** A bar handle standing off a front, lying or upright. */
const grip = (m, x0, y0, x1, y1, z, rad = 0.008, off = 0.034) => tube(m, [[x0, y0, z], [x0, y0, z + off], [x1, y1, z + off], [x1, y1, z]], rad, { straight: true });
const arm = (m, x, y, z) => [tube(m, [[x, y, z], [x, y + 0.03, z + 0.12], [x, y - 0.02, z + 0.3]], 0.01), { s: 'cyl', m, p: [x, y - 0.035, z + 0.3], d: [0.22, 0.012, 0.22] }];

// ---------------------------------------------------------------- toilets and bidet

function bowl(w, L, cz, sy) {
  const bw = Math.min(w, 0.37) / 2;
  return [
    { s: 'ext', m: 'main', plane: 'xz', p: [0, sy - 0.09, 0], t: 0.14, r: 0.02, pts: oval(bw * 0.97, L * 0.47, cz), hole: oval(bw - 0.045, L * 0.47 - 0.045, cz) },
    { s: 'lathe', m: 'main', p: [0, sy - 0.138, cz + 0.01], sz: (L * 0.47 - 0.03) / (bw - 0.03), pts: [[0, 0], [0.05, 0.002], [bw - 0.09, 0.03], [bw - 0.05, 0.08], [bw - 0.036, 0.115]] },
    { s: 'cyl', m: 'water', p: [0, sy - 0.104, cz + 0.01], d: [(bw - 0.085) * 2, 0.003, (L * 0.47 - 0.085) * 2] },
    { s: 'ext', m: 'main', plane: 'xz', p: [0, sy - 0.009, 0], t: 0.02, r: 0.008, pts: oval(bw, L * 0.48, cz), hole: oval(bw - 0.055, L * 0.48 - 0.055, cz) },
    { s: 'ext', m: 'lid', plane: 'xz', p: [0, sy + 0.0125, 0], t: 0.018, r: 0.009, pts: oval(bw, L * 0.48, cz) },
  ];
}

export function wallToilet(w, d, h) {
  const cz = 0;
  const bw = Math.min(w, 0.37) / 2;
  return [...bowl(w, d * 0.98, cz, 0.41),
    { s: 'loft', m: 'main', axis: 'y', smooth: true, secs: [[0.11, 0, -d * 0.2, bw * 1.1, d * 0.5, 0.06], [0.2, 0, -d * 0.1, bw * 1.6, d * 0.72, 0.1], [0.27, 0, -0.01, bw * 1.88, d * 0.88, 0.15]] },
    box('metal', -0.12, 0.12, h - 0.17, h, -d / 2, -d / 2 + 0.012, { r: 0.004 }), box('main', -0.045, -0.003, h - 0.13, h - 0.04, -d / 2 + 0.01, -d / 2 + 0.016, { r: 0.003 }), box('main', 0.003, 0.09, h - 0.13, h - 0.04, -d / 2 + 0.01, -d / 2 + 0.016, { r: 0.003 })];
}

export function skirtedToilet(w, d, h) {
  const L = d - 0.17;
  const cz = d / 2 - L / 2;
  const bw = Math.min(w, 0.38) / 2;
  return [...bowl(w, L, cz, 0.42),
    { s: 'loft', m: 'main', axis: 'y', smooth: true, secs: [[0, 0, cz - 0.04, bw * 1.5, L * 0.84, 0.1], [0.12, 0, cz - 0.03, bw * 1.52, L * 0.84, 0.12], [0.3, 0, cz - 0.01, bw * 1.88, L * 0.92, 0.16]] },
    box('main', -bw * 0.75, bw * 0.75, 0, 0.4, -d / 2 + 0.01, 0, { r: 0.03 }), box('main', -w / 2, w / 2, 0.38, h - 0.02, -d / 2, -d / 2 + 0.17, { r: 0.045 }), box('main', -w / 2 - 0.002, w / 2 + 0.002, h - 0.024, h - 0.003, -d / 2, -d / 2 + 0.175, { r: 0.01 }),
    cyl('metal', 0, -d / 2 + 0.085, h - 0.004, h, 0.05)];
}

export function bidet(w, d, h) {
  const bw = Math.min(w, 0.37) / 2;
  return [
    { s: 'loft', m: 'main', axis: 'y', smooth: true, secs: [[0, 0, -0.05, bw * 1.3, d * 0.72, 0.1], [h * 0.45, 0, -0.04, bw * 1.35, d * 0.76, 0.11], [h * 0.75, 0, -0.01, bw * 1.85, d * 0.94, 0.16]] },
    { s: 'ext', m: 'main', plane: 'xz', p: [0, h - 0.055, 0], t: 0.11, r: 0.014, pts: oval(bw, d * 0.48, 0), hole: oval(bw - 0.05, d * 0.33, 0.06) },
    { s: 'cyl', m: 'main', p: [0, h - 0.1, 0.06], d: [bw * 1.6, 0.012, d * 0.62] }, cyl('metal', 0, 0.06, h - 0.094, h - 0.09, 0.045),
    ...over(tube('metal', [[0, h, -d / 2 + 0.1], [0, h + 0.09, -d / 2 + 0.1], [0, h + 0.1, -d / 2 + 0.18]], 0.012), cyl('metal', 0, -d / 2 + 0.1, h + 0.085, h + 0.11, 0.03))];
}

// ---------------------------------------------------------------- showers and tubs

/** A tray with walls behind and beside it, glass in front. style: walkin, sliding, corner, wetroom */
export function showerRoom(w, d, h, o) {
  const [hx, hz] = [w / 2, d / 2];
  const P = [box('main', -hx, hx, 0, 0.04, -hz, hz, { r: 0.008 }), box('metal', -0.3, 0.3, 0.04, 0.043, -hz + 0.07, -hz + 0.13)];
  if (o.walls !== 'no') P.push(box('tile', -hx, hx, 0.04, h, -hz, -hz + 0.012), box('tile', -hx, -hx + 0.012, 0.04, h, -hz + 0.012, hz));
  const g = 0.008;
  if (o.style === 'sliding') {
    P.push(box('metal', -hx, hx, h - 0.05, h - 0.01, hz - 0.045, hz - 0.005, { r: 0.004 }), box('metal', -hx, hx, 0.04, 0.055, hz - 0.045, hz - 0.005),
      box('glass', -hx, 0.04, 0.055, h - 0.05, hz - 0.016, hz - 0.016 + g), box('glass', -0.04, hx - 0.01, 0.055, h - 0.05, hz - 0.036, hz - 0.036 + g), grip('metal', 0.05, h * 0.43, 0.05, h * 0.62, hz - 0.028, 0.008, 0.045));
  } else if (o.style === 'corner') {
    P.push(box('glass', -hx, -hx + w * 0.42, 0.04, h, hz - 0.02, hz - 0.02 + g), box('glass', hx - 0.02, hx - 0.02 + g, 0.04, h, -hz, hz - 0.02), box('glass', -hx + w * 0.42 + 0.006, hx - 0.024, 0.055, h, hz - 0.02, hz - 0.02 + g),
      box('metal', hx - 0.03, hx - 0.002, h - 0.02, h, -hz, hz), box('metal', -hx, hx, h - 0.02, h, hz - 0.03, hz - 0.002), grip('metal', -hx + w * 0.5, h * 0.42, -hx + w * 0.5, h * 0.6, hz - 0.012, 0.008));
  } else P.push(box('glass', -hx, -hx + w * 0.62, 0.04, h, hz - 0.02, hz - 0.02 + g), box('metal', -hx, -hx + 0.02, 0.04, h, hz - 0.026, hz - 0.004), tube('metal', [[-hx + w * 0.6, h - 0.03, hz - 0.016], [-hx + w * 0.6, h - 0.03, -hz + 0.012]], 0.009));
  // Fittings on the left wall: rain head, hand shower on a rail, mixer
  const x = -hx + 0.02;
  P.push(tube('metal', [[x, h - 0.12, -hz * 0.1], [x + 0.3, h - 0.1, -hz * 0.1]], 0.011), { s: 'cyl', m: 'metal', p: [x + 0.3, h - 0.125, -hz * 0.1], d: [0.26, 0.01, 0.26] },
    tube('metal', [[x + 0.035, 0.95, -hz * 0.55], [x + 0.035, 1.62, -hz * 0.55]], 0.009), { s: 'cyl', m: 'metal', p: [x + 0.07, 1.55, -hz * 0.55], d: [0.1, 0.018, 0.1], rot: [0, 0, 65] },
    tube('metal', [[x + 0.06, 1.5, -hz * 0.55], [x + 0.09, 1.2, -hz * 0.5], [x + 0.06, 0.95, -hz * 0.4], [x + 0.02, 1.08, -hz * 0.2]], 0.006), box('metal', x, x + 0.045, 1.05, 1.11, -hz * 0.25, hz * 0.05, { r: 0.012 }));
  if (o.bench === 'yes') P.push(box('tile', hx - 0.36, hx - 0.03, 0.04, 0.46, -hz + 0.012, hz - 0.06, { r: 0.01 }));
  return P;
}

/** Tub against three walls with tiles, a shower over it and glass or a curtain in front. */
export function tubShower(w, d, h, o) {
  const [hx, hz, th, t] = [w / 2, d / 2, 0.5, 0.075];
  const P = [box('main', -hx, hx, 0, 0.12, -hz, hz), box('main', -hx, hx, 0, th, hz - t, hz, { r: 0.018 }), box('main', -hx, hx, 0, th, -hz, -hz + t, { r: 0.018 }), box('main', -hx, -hx + t * 1.5, 0, th, -hz, hz, { r: 0.018 }), box('main', hx - t * 2, hx, 0, th, -hz, hz, { r: 0.018 }),
    cyl('metal', -hx + 0.28, 0, 0.12, 0.125, 0.06), box('tile', -hx, hx, th, h, -hz, -hz + 0.012), box('tile', -hx, -hx + 0.012, th, h, -hz + 0.012, hz), box('tile', hx - 0.012, hx, th, h, -hz + 0.012, hz)];
  const x = -hx + 0.014;
  P.push(tube('metal', [[x, h - 0.1, 0], [x + 0.13, h - 0.13, 0]], 0.011), { s: 'cyl', m: 'metal', p: [x + 0.15, h - 0.16, 0], d: [0.15, 0.03, 0.15], rot: [0, 0, 25] }, knob('metal', x, 1.05, 0, 0.001), { s: 'cyl', m: 'metal', p: [x + 0.012, 0.98, 0], d: [0.15, 0.02, 0.15], rot: [0, 0, 90] }, tube('metal', [[x, 0.64, 0], [x + 0.13, 0.63, 0], [x + 0.14, 0.6, 0]], 0.017));
  if (o.screen === 'glass') P.push(box('glass', -hx, hx * 0.1, th, h, hz - 0.045, hz - 0.037), box('glass', -hx * 0.1, hx, th, h, hz - 0.06, hz - 0.052), box('metal', -hx, hx, h - 0.04, h, hz - 0.066, hz - 0.03, { r: 0.004 }), tube('metal', [[-hx * 0.02, th + 0.5, hz - 0.02], [-hx * 0.02, th + 1.0, hz - 0.02]], 0.009));
  if (o.screen === 'curtain') {
    P.push(tube('metal', [[-hx, h - 0.03, hz - 0.03], [hx, h - 0.03, hz - 0.03]], 0.012));
    const n = 60;
    const [a, b] = [hx * 0.1, hx - 0.02];
    P.push({ s: 'ext', m: 'cloth', plane: 'xz', p: [0, (h + 0.2) / 2 - 0.02, 0], t: h - 0.24, pts: [...range(n + 1).map((i) => [a + ((b - a) * i) / n, hz - 0.03 + Math.sin(i * 0.95) * 0.028]), ...range(n + 1).reverse().map((i) => [a + ((b - a) * i) / n, hz - 0.034 + Math.sin(i * 0.95) * 0.028])] });
  }
  return P;
}

/** Claw-foot tub with a rolled rim and standing taps. */
export function clawTub(w, d, h) {
  const ring = (a, b, p = 0.8) => range(44).map((i) => { const t = (i / 44) * Math.PI * 2; return [Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** p * a, Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** p * b]; });
  const up = 0.13;
  const P = [{ s: 'tub', m: 'main', outer: ring(w / 2 - 0.012, d / 2 - 0.012), h: h - up, p: [0, up, 0], d: [w - 0.024, h - up, d - 0.024] }];
  const rim = ring(w / 2 - 0.018, d / 2 - 0.018).map(([x, z]) => [x, h - 0.012, z]);
  P.push(tube('main', rim, 0.018, { closed: true }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(tube('metal', [[sx * w * 0.29, up + 0.09, sz * d * 0.3], [sx * w * 0.33, up, sz * d * 0.38], [sx * w * 0.31, 0.05, sz * d * 0.36], [sx * w * 0.335, 0.018, sz * d * 0.42]], 0.018), { s: 'sph', m: 'metal', p: [sx * w * 0.335, 0.024, sz * d * 0.42], d: [0.055, 0.048, 0.055] });
  const z = -d / 2;
  P.push(...over(...[-0.08, 0.08].map((x) => tube('metal', [[x, 0, z + 0.03], [x, h + 0.12, z + 0.03]], 0.011)), tube('metal', [[-0.12, h + 0.12, z + 0.03], [0.12, h + 0.12, z + 0.03]], 0.014), tube('metal', [[0, h + 0.12, z + 0.03], [0, h + 0.13, z + 0.12], [0, h + 0.08, z + 0.16]], 0.013), ...[-0.13, 0.13].map((x) => ({ s: 'sph', m: 'metal', p: [x, h + 0.12, z + 0.03], d: [0.045, 0.045, 0.045] }))));
  return P;
}

/** Built-in tub with a tiled or panelled front and jets. */
export function jetTub(w, d, h, o = {}) {
  const [hx, hz] = [w / 2, d / 2];
  const tiled = o.ledge === 'tiled' ? 'front' : 'main';
  if (o.shape === 'corner') {
    // Its back corner at -x, -z, the front running across
    const a = Math.min(w, d) * 0.42;
    const edge = (k) => [[-hx + k, -hz + k], [hx - k, -hz + k], [hx - k, -hz + a - k * 0.4], [-hx + a - k * 0.4, hz - k], [-hx + k, hz - k]];
    const c = Math.min(w, d) * 0.1;
    const r = Math.min(w, d) * 0.335;
    const round = (k) => oval(r * k, r * k, 0, 1, 40).map(([x, z]) => [x - c, z - c]);
    return [{ s: 'ext', m: 'front', plane: 'xz', p: [0, (h - 0.03) / 2, 0], t: h - 0.03, r: 0, pts: edge(0.006), hole: round(1.05) }, { s: 'ext', m: tiled, plane: 'xz', p: [0, h - 0.015, 0], t: 0.03, r: 0.005, pts: edge(0), hole: round(1.04) },
      { s: 'lathe', m: 'main', p: [-c, h * 0.2, -c], pts: [[0, 0], [r * 0.68, 0.005], [r * 0.88, h * 0.12], [r * 0.98, h * 0.45], [r * 1.02, h * 0.8 - 0.006], [r * 1.07, h * 0.8 + 0.004], [r * 1.1, h * 0.8 + 0.0005]] },
      ...range(6).map((i) => { const t = (i / 6) * Math.PI * 2 + 0.3; return { s: 'sph', m: 'metal', p: [-c + Math.cos(t) * r * 0.97, h * 0.55, -c + Math.sin(t) * r * 0.97], d: [0.04, 0.04, 0.04] }; }),
      ...over(tube('metal', [[hx - 0.3, h, -hz + 0.1], [hx - 0.3, h + 0.14, -hz + 0.1], [hx - 0.4, h + 0.14, -hz + 0.2]], 0.014))];
  }
  const P = [box('front', -hx, hx, 0, h - 0.03, hz - 0.03, hz), box('front', -hx, -hx + 0.03, 0, h - 0.03, -hz, hz - 0.03), box('front', hx - 0.03, hx, 0, h - 0.03, -hz, hz - 0.03)];
  const inner = oval(w * 0.4, d * 0.36, 0, 1, 40);
  P.push({ s: 'ext', m: tiled, plane: 'xz', p: [0, h - 0.015, 0], t: 0.03, r: 0.008, pts: [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]], hole: inner },
    { s: 'lathe', m: 'main', p: [0, h * 0.2, 0], sz: (d * 0.36) / (w * 0.4), pts: [[0, 0], [w * 0.27, 0.005], [w * 0.35, h * 0.12], [w * 0.39, h * 0.4], [w * 0.402, h * 0.8 - 0.02]] });
  for (const s of [-1, 1]) for (const k of [-0.22, 0, 0.22]) P.push({ s: 'cyl', m: 'metal', p: [k * w, h * 0.48, s * d * 0.335 * Math.sqrt(1 - (k / 0.4) ** 2)], d: [0.05, 0.014, 0.05], rot: [90, 0, 0] });
  P.push(cyl('metal', 0, 0, h * 0.2 + 0.004, h * 0.2 + 0.01, 0.06), ...over(tube('metal', [[hx - 0.12, h, -0.02], [hx - 0.12, h + 0.12, -0.02], [hx - 0.26, h + 0.12, -0.02]], 0.014), cyl('metal', hx - 0.12, 0.1, h, h + 0.06, 0.035), cyl('metal', hx - 0.12, -0.14, h, h + 0.06, 0.035)));
  return P;
}

// ---------------------------------------------------------------- basins and accessories

export function pedestalSink(w, d, h) {
  return [
    { s: 'loft', m: 'main', axis: 'y', smooth: true, secs: [[0, 0, -0.03, 0.24, 0.22, 0.05], [0.05, 0, -0.03, 0.2, 0.18, 0.06], [h * 0.45, 0, -0.03, 0.15, 0.15, 0.06], [h - 0.17, 0, -0.03, 0.2, 0.2, 0.07]] },
    { s: 'loft', m: 'main', axis: 'y', smooth: true, secs: [[h - 0.18, 0, -0.03, w * 0.4, d * 0.4, 0.08], [h - 0.1, 0, -0.01, w * 0.8, d * 0.84, 0.1], [h - 0.05, 0, 0, w * 0.96, d * 0.98, 0.08]] },
    { s: 'ext', m: 'main', plane: 'xz', p: [0, h - 0.025, 0], t: 0.05, r: 0.012, pts: [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d * 0.2], [w * 0.4, d * 0.42], [w * 0.2, d / 2], [-w * 0.2, d / 2], [-w * 0.4, d * 0.42], [-w / 2, d * 0.2]], hole: oval(w * 0.35, d * 0.29, 0.03, 1) },
    { s: 'cyl', m: 'main', p: [0, h - 0.052, 0.03], d: [w * 0.72, 0.006, d * 0.6] }, cyl('metal', 0, 0.03, h - 0.049, h - 0.045, 0.045),
    ...over(cyl('metal', 0, -d / 2 + 0.06, h, h + 0.1, 0.034), tube('metal', [[0, h + 0.08, -d / 2 + 0.06], [0, h + 0.1, -d / 2 + 0.12], [0, h + 0.07, -d / 2 + 0.18]], 0.011), box('metal', -0.008, 0.008, h + 0.1, h + 0.112, -d / 2 + 0.03, -d / 2 + 0.11, { r: 0.004 }))];
}

export function wallSink(w, d, h) {
  const b = 0.13;
  return [box('main', -w / 2, w / 2, 0, h - b, -d / 2, -d / 2 + 0.03, { r: 0.004 }), box('main', -w / 2, w / 2, h - b, h - b + 0.02, -d / 2, d / 2, { r: 0.008 }), ...[[-w / 2, -w / 2 + 0.03], [w / 2 - 0.03, w / 2]].map(([a, c]) => box('main', a, c, h - b, h, -d / 2, d / 2, { r: 0.008 })),
    box('main', -w / 2, w / 2, h - b, h, d / 2 - 0.03, d / 2, { r: 0.008 }), box('main', -w / 2, w / 2, h - b, h, -d / 2, -d / 2 + 0.11, { r: 0.008 }), cyl('metal', 0, 0.04, h - b + 0.02, h - b + 0.025, 0.045), ...over(cyl('metal', 0, -d / 2 + 0.055, h, h + 0.11, 0.032), tube('metal', [[0, h + 0.09, -d / 2 + 0.055], [0, h + 0.1, -d / 2 + 0.17]], 0.011)),
    tube('metal', [[0, h - b, 0.04], [0, h - b - 0.14, 0.04], [0, h - b - 0.17, -0.02], [0, h - b - 0.12, -d / 2 + 0.02]], 0.016)];
}

export function towelRail(w, d, h) {
  const P = [-1, 1].map((s) => tube('main', [[s * (w / 2 - 0.015), 0, 0], [s * (w / 2 - 0.015), h, 0]], 0.015));
  const n = Math.max(4, Math.round(h / 0.075));
  for (const i of range(n)) if (i % 6 !== 5) P.push(tube('main', [[-w / 2 + 0.015, 0.04 + ((h - 0.08) * i) / (n - 1), 0.006], [w / 2 - 0.015, 0.04 + ((h - 0.08) * i) / (n - 1), 0.006]], 0.011));
  P.push(box('cloth', -w * 0.32, w * 0.32, h * 0.52, h * 0.93, 0.02, d / 2, { r: 0.008 }));
  for (const s of [-1, 1]) for (const y of [0.1, h - 0.1]) P.push({ s: 'cyl', m: 'main', p: [s * (w / 2 - 0.015), y, -d / 4], d: [0.018, d / 2, 0.018], rot: [90, 0, 0] });
  return P;
}

export function medicineCabinet(w, d, h) {
  const n = w > 0.75 ? 2 : 1;
  return [box('main', -w / 2, w / 2, 0, h, -d / 2, d / 2 - 0.02, { r: 0.003 }), ...range(n).map((i) => box('mirror', -w / 2 + (w * i) / n + 0.002, -w / 2 + (w * (i + 1)) / n - 0.002, 0.002, h - 0.002, d / 2 - 0.018, d / 2, { r: 0.002 }))];
}

// ---------------------------------------------------------------- laundry

/** Front loader or dryer; `stack` puts a dryer on top. */
export function laundry(w, d, h, o) {
  const zf = d / 2 - 0.035;
  const one = (y, H, dryer) => [
    box('main', -w / 2, w / 2, y + 0.012, y + H, -d / 2, zf, { r: 0.012 }), box('dark', -w / 2 + 0.03, w / 2 - 0.03, y, y + 0.014, -d / 2 + 0.03, zf - 0.03),
    { s: 'tor', m: 'handle', p: [0, y + H * 0.45, zf + 0.006], d: [w * 0.7, 0.055, w * 0.7], rot: [90, 0, 0] }, { s: 'sph', m: 'dark', p: [0, y + H * 0.45, zf], d: [w * 0.58, w * 0.58, dryer ? 0.03 : 0.06] },
    box('dark', w * 0.08, w * 0.42, y + H - 0.105, y + H - 0.045, zf, zf + 0.002), knob('handle', 0, y + H - 0.075, zf, 0.06, 0.026), box('main', -w / 2 + 0.03, -w * 0.16, y + H - 0.12, y + H - 0.03, zf, zf + 0.005, { r: 0.002 }),
  ];
  return o.stack === 'yes' ? [...one(0, h / 2, false), ...one(h / 2, h / 2, true)] : one(0, h, true);
}

export function laundrySink(w, d, h) {
  const P = [box('main', -w / 2, w / 2, h - 0.33, h - 0.3, -d / 2, d / 2, { r: 0.01 })];
  for (const s of [-1, 1]) P.push(box('main', s > 0 ? w / 2 - 0.025 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.025, h - 0.33, h, -d / 2, d / 2, { r: 0.01 }), box('main', -w / 2, w / 2, h - 0.33, h, s > 0 ? d / 2 - 0.025 : -d / 2, s > 0 ? d / 2 : -d / 2 + 0.07, { r: 0.01 }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push(tube('metal', [[sx * (w / 2 - 0.04), h - 0.32, sz * (d / 2 - 0.05)], [sx * (w / 2 - 0.02), 0, sz * (d / 2 - 0.03)]], 0.014));
  return [...P, ...over(tube('metal', [[0, h, -d / 2 + 0.035], [0, h + 0.2, -d / 2 + 0.035], [0, h + 0.24, -d / 2 + 0.1], [0, h + 0.18, -d / 2 + 0.2]], 0.012), knob('metal', 0.09, h + 0.02, -d / 2 + 0.035, 0.03))];
}

// ---------------------------------------------------------------- kitchen appliances

export function dishwasher(w, d, h, o) {
  const zf = d / 2 - 0.04;
  return [box('dark', -w / 2, w / 2, 0.1, h, -d / 2, zf - 0.025), box('dark', -w / 2 + 0.01, w / 2 - 0.01, 0, 0.1, -d / 2, zf - 0.07), box('main', -w / 2 + 0.002, w / 2 - 0.002, 0.105, h - 0.002, zf - 0.025, zf, { r: 0.004 }),
    ...(o.controls === 'front' ? [box('dark', -w / 2 + 0.002, w / 2 - 0.002, h - 0.085, h - 0.003, zf - 0.001, zf + 0.002)] : []), grip('handle', -w * 0.4, h - (o.controls === 'front' ? 0.14 : 0.075), w * 0.4, h - (o.controls === 'front' ? 0.14 : 0.075), zf, 0.009)];
}

/** Oven or two in a tall unit, made to sit in cabinets. */
export function wallOven(w, d, h, o) {
  const zf = d / 2 - 0.045;
  const P = [box('dark', -w / 2, w / 2, 0, h, -d / 2, zf - 0.025), box('dark', -w / 2, w / 2, h - 0.1, h, zf - 0.025, zf, { r: 0.002 }), box('screen', -0.09, 0.09, h - 0.075, h - 0.03, zf, zf + 0.001)];
  const n = o.ovens === 'double' ? 2 : 1;
  const H = (h - 0.105) / n;
  for (const i of range(n)) {
    const [a, b] = [i * H + 0.004, (i + 1) * H - 0.004];
    P.push(box('main', -w / 2 + 0.002, w / 2 - 0.002, a, b, zf - 0.025, zf, { r: 0.004 }), box('glass', -w * 0.38, w * 0.38, a + 0.09, b - 0.13, zf, zf + 0.002), grip('handle', -w * 0.42, b - 0.06, w * 0.42, b - 0.06, zf, 0.01, 0.038));
  }
  return P;
}

/** Wide range with gas rings and grates. */
export function proRange(w, d, h) {
  const zf = d / 2 - 0.05;
  const top = h - 0.03;
  const P = [box('main', -w / 2, w / 2, 0.11, top, -d / 2, zf - 0.03, { r: 0.004 }), box('dark', -w / 2 + 0.02, w / 2 - 0.02, 0, 0.11, -d / 2 + 0.05, zf - 0.08), box('main', -w / 2, w / 2, top - 0.115, top, zf - 0.03, zf + 0.01, { r: 0.012 }), box('dark', -w / 2 + 0.015, w / 2 - 0.015, top, top + 0.004, -d / 2 + 0.05, zf - 0.03), box('main', -w / 2, w / 2, top, h + 0.04, -d / 2, -d / 2 + 0.03, { r: 0.003 })];
  const doors = w > 1.05 ? [[-w / 2, w * 0.14], [w * 0.14, w / 2]] : [[-w / 2, w / 2]];
  for (const [a, b] of doors) P.push(box('main', a + 0.003, b - 0.003, 0.13, top - 0.125, zf - 0.03, zf, { r: 0.006 }), box('glass', a + (b - a) * 0.2, b - (b - a) * 0.2, 0.32, top - 0.28, zf, zf + 0.002), grip('handle', a + 0.06, top - 0.18, b - 0.06, top - 0.18, zf, 0.012, 0.05));
  const n = Math.max(2, Math.round(w / 0.3));
  for (const i of range(n)) {
    const x = -w / 2 + (w * (i + 0.5)) / n;
    for (const s of [-1, 1]) P.push(cyl('dark', x, s * d * 0.19 - 0.01, top + 0.004, top + 0.018, 0.09), { s: 'tor', m: 'metal', p: [x, top + 0.012, s * d * 0.19 - 0.01], d: [0.12, 0.01, 0.12] });
    for (const k of [-0.1, 0, 0.1]) P.push(box('dark', x + k - 0.005, x + k + 0.005, h - 0.005, h + 0.008, -d / 2 + 0.07, zf - 0.05));
    for (const z of [-d / 2 + 0.075, -0.01, zf - 0.055]) P.push(box('dark', x - w / n / 2 + 0.006, x + w / n / 2 - 0.006, h - 0.008, h + 0.008, z - 0.006, z + 0.006));
  }
  for (const i of range(n * 2)) P.push(knob('handle', -w / 2 + 0.07 + ((w - 0.14) * i) / (n * 2 - 1), top - 0.06, zf + 0.01, 0.046, 0.032));
  return P;
}

export function cooktop(w, d, h, o) {
  const P = [box('top', -w / 2, w / 2, 0, h, -d / 2, d / 2, { r: 0.004 })];
  const at = [[-0.27, -0.22, 0.2], [-0.27, 0.2, 0.16], [0.27, -0.22, 0.16], [0.27, 0.2, 0.2], ...(w > 0.7 ? [[0, -0.02, 0.24]] : [])];
  for (const [x, z, r] of at) {
    if (o.type === 'gas') P.push(...over(cyl('metal', x * w, z * d, h, h + 0.018, r * 0.5), box('dark', x * w - r * 0.62, x * w + r * 0.62, h + 0.022, h + 0.034, z * d - 0.006, z * d + 0.006), box('dark', x * w - 0.006, x * w + 0.006, h + 0.022, h + 0.034, z * d - r * 0.62, z * d + r * 0.62), ...[-1, 1].flatMap((s) => [box('dark', x * w + s * r * 0.6 - 0.006, x * w + s * r * 0.6 + 0.006, h, h + 0.034, z * d - 0.006, z * d + 0.006)])));
    else P.push(...over({ s: 'tor', m: 'metal', p: [x * w, h + 0.0003, z * d], d: [r, 0.0014, r] }));
  }
  if (o.type === 'gas') for (const i of range(at.length)) P.push(...over(cyl('metal', (i - (at.length - 1) / 2) * 0.075, d / 2 - 0.045, h, h + 0.026, 0.038)));
  return P;
}

export function hood(w, d, h, o) {
  if (o.style === 'under') return [box('main', -w / 2, w / 2, 0.02, h, -d / 2, d / 2 - 0.04, { r: 0.004 }), box('main', -w / 2, w / 2, 0, 0.05, -d / 2, d / 2, { r: 0.006 }), box('dark', -w * 0.42, w * 0.42, -0.001, 0.002, -d * 0.36, d * 0.3)];
  const c = 0.15;
  const canopy = 0.26;
  return [box('main', -w / 2, w / 2, 0, 0.055, -d / 2, d / 2, { r: 0.003 }), { s: 'loft', m: 'main', axis: 'y', smooth: false, secs: [[0.055, 0, 0, w, d, 0.002], [canopy, 0, -d / 2 + 0.14, c * 2, 0.28, 0.002]] }, box('main', -c, c, canopy, h, -d / 2, -d / 2 + 0.28, { r: 0.002 }), box('dark', -w * 0.44, w * 0.44, -0.001, 0.003, -d * 0.4, d * 0.36),
    ...range(4).map((i) => knob('dark', -0.06 + i * 0.04, 0.028, d / 2 - 0.002, 0.016, 0.005))];
}

export function microwave(w, d, h, o) {
  const zf = d / 2 - 0.03;
  return [box('main', -w / 2, w / 2, o.mount === 'over' ? 0 : 0.012, h, -d / 2, zf - 0.02, { r: 0.004 }), box('dark', -w / 2 + 0.002, w * 0.27, 0.014, h - 0.003, zf - 0.02, zf, { r: 0.004 }), box('main', w * 0.275, w / 2 - 0.002, 0.014, h - 0.003, zf - 0.02, zf, { r: 0.004 }), box('screen', w * 0.31, w * 0.46, h - 0.085, h - 0.045, zf, zf + 0.001),
    grip('handle', w * 0.235, 0.05, w * 0.235, h - 0.05, zf, 0.007, 0.028), ...range(12).map((i) => box('handle', w * (0.31 + (i % 3) * 0.052), w * (0.345 + (i % 3) * 0.052), 0.04 + Math.floor(i / 3) * 0.034, 0.062 + Math.floor(i / 3) * 0.034, zf, zf + 0.0015)), ...(o.mount === 'over' ? [] : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => cyl('dark', a * w * 0.42, b * d * 0.36, 0, 0.014, 0.025)))];
}

/** Side by side with a water dispenser, or bottom freezer in a retro rounded body. */
export function sideFridge(w, d, h) {
  const zf = d / 2 - 0.045;
  const m = -w * 0.08;
  return [box('main', -w / 2, w / 2, 0.02, h, -d / 2, zf - 0.065, { r: 0.004 }), box('kick', -w / 2 + 0.01, w / 2 - 0.01, 0, 0.05, -d / 2 + 0.03, zf - 0.05),
    box('main', -w / 2 + 0.002, m - 0.002, 0.055, h - 0.002, zf - 0.06, zf, { r: 0.008 }), box('main', m + 0.002, w / 2 - 0.002, 0.055, h - 0.002, zf - 0.06, zf, { r: 0.008 }), grip('handle', m - 0.045, h * 0.38, m - 0.045, h * 0.8, zf, 0.01, 0.045), grip('handle', m + 0.045, h * 0.38, m + 0.045, h * 0.8, zf, 0.01, 0.045),
    box('kick', -w / 2 + 0.09, m - 0.11, h * 0.52, h * 0.72, zf - 0.001, zf + 0.003, { r: 0.002 }), box('screen', -w / 2 + 0.11, m - 0.13, h * 0.675, h * 0.705, zf + 0.003, zf + 0.004)];
}
export function retroFridge(w, d, h) {
  const zf = d / 2 - 0.04;
  const cut = h * 0.72;
  return [box('main', -w / 2, w / 2, 0.06, h, -d / 2, zf - 0.07, { r: 0.07 }), box('main', -w / 2, w / 2, 0.06, cut - 0.004, zf - 0.075, zf, { r: 0.045 }), box('main', -w / 2, w / 2, cut + 0.004, h, zf - 0.075, zf, { r: 0.045 }), ...[-1, 1].flatMap((x) => [-1, 1].map((z) => cyl('handle', x * w * 0.38, z * d * 0.33, 0, 0.07, 0.035))),
    grip('handle', -w / 2 + 0.05, cut - 0.1, -w / 2 + 0.2, cut - 0.1, zf - 0.004, 0.013, 0.04), grip('handle', -w / 2 + 0.05, cut + 0.09, -w / 2 + 0.2, cut + 0.09, zf - 0.004, 0.013, 0.04), box('handle', w * 0.12, w * 0.4, h - 0.12, h - 0.095, zf - 0.002, zf + 0.004, { r: 0.002 })];
}
export function wineFridge(w, d, h) {
  const zf = d / 2 - 0.04;
  const P = [box('main', -w / 2, w / 2, 0.03, h, -d / 2, -d / 2 + 0.03), ...[-1, 1].map((s) => box('main', s > 0 ? w / 2 - 0.03 : -w / 2, s > 0 ? w / 2 : -w / 2 + 0.03, 0.03, h, -d / 2, zf - 0.04)), box('main', -w / 2, w / 2, h - 0.03, h, -d / 2, zf - 0.04), box('main', -w / 2, w / 2, 0, 0.09, -d / 2, zf - 0.04)];
  const n = Math.max(3, Math.round((h - 0.2) / 0.105));
  for (const i of range(n)) {
    const y = 0.13 + ((h - 0.24) * i) / (n - 1);
    P.push(box('shelf', -w / 2 + 0.035, w / 2 - 0.035, y - 0.008, y, -d / 2 + 0.04, zf - 0.06));
    for (const k of range(Math.floor((w - 0.1) / 0.085))) { const x = -w / 2 + 0.09 + k * 0.085; if (Math.abs(x) < w / 2 - 0.06) P.push({ s: 'cyl', m: 'bottle', p: [x, y + 0.037, -0.03], d: [0.072, d * 0.5, 0.072], rot: [90, 0, 0] }); }
  }
  for (const s of [-1, 1]) P.push(box('handle', s > 0 ? w / 2 - 0.045 : -w / 2 + 0.002, s > 0 ? w / 2 - 0.002 : -w / 2 + 0.045, 0.05, h - 0.002, zf - 0.035, zf));
  P.push(box('handle', -w / 2 + 0.045, w / 2 - 0.045, 0.05, 0.095, zf - 0.035, zf), box('handle', -w / 2 + 0.045, w / 2 - 0.045, h - 0.047, h - 0.002, zf - 0.035, zf), box('glass', -w / 2 + 0.045, w / 2 - 0.045, 0.095, h - 0.047, zf - 0.022, zf - 0.014), grip('handle', w / 2 - 0.025, h * 0.35, w / 2 - 0.025, h * 0.75, zf));
  return P;
}
export function freezer(w, d, h) {
  return [box('main', -w / 2, w / 2, 0.02, h - 0.075, -d / 2, d / 2 - 0.02, { r: 0.012 }), box('main', -w / 2, w / 2, h - 0.07, h, -d / 2, d / 2, { r: 0.02 }), box('dark', -w / 2 + 0.03, w / 2 - 0.03, 0, 0.022, -d / 2 + 0.03, d / 2 - 0.06), box('handle', -0.09, 0.09, h - 0.06, h - 0.035, d / 2 - 0.004, d / 2 + 0.012, { r: 0.004 })];
}

// ---------------------------------------------------------------- on the counter

export const coffeeMachine = (w, d, h) => [box('dark', -w / 2, w / 2, 0, 0.055, -d / 2, d / 2, { r: 0.008 }), box('main', -w / 2, w / 2, 0.055, h, -d / 2, 0, { r: 0.012 }), box('main', -w / 2, w / 2, h * 0.68, h, 0, d * 0.32, { r: 0.014 }), box('metal', -w * 0.44, w * 0.44, 0.053, 0.06, 0.02, d / 2 - 0.015), cyl('metal', 0, d * 0.16, h * 0.6, h * 0.68, 0.07), tube('dark', [[0, h * 0.62, d * 0.18], [0, h * 0.6, d * 0.48]], 0.013), tube('metal', [[w * 0.36, h * 0.7, d * 0.24], [w * 0.42, h * 0.5, d * 0.3], [w * 0.42, h * 0.3, d * 0.32]], 0.005), ...[-0.25, 0, 0.25].map((x) => knob('metal', x * w, h * 0.86, d * 0.32, 0.036, 0.016)), { s: 'lathe', m: 'cup', p: [0, 0.06, d * 0.16], pts: [[0, 0], [0.024, 0], [0.034, 0.05], [0.031, 0.05], [0.022, 0.006], [0, 0.006]] }];
export const kettle = (w, d, h) => [cyl('dark', 0, 0, 0, 0.025, d * 0.95), { s: 'lathe', m: 'main', p: [0, 0.025, 0], pts: [[0, 0], [d * 0.45, 0], [d * 0.44, h * 0.3], [d * 0.33, h * 0.72], [d * 0.3, h * 0.78], [0, h * 0.8]] }, { s: 'sph', m: 'dark', p: [0, h * 0.85, 0], d: [0.03, 0.03, 0.03] }, tube('dark', [[-d * 0.28, h * 0.78, 0], [-w * 0.45, h * 0.75, 0], [-w * 0.44, h * 0.35, 0], [-d * 0.42, h * 0.28, 0]], 0.011), tube('main', [[d * 0.36, h * 0.55, 0], [w * 0.44, h * 0.74, 0]], 0.015)];
export const toaster = (w, d, h) => [box('main', -w / 2, w / 2, 0.012, h, -d / 2, d / 2, { r: 0.03 }), box('dark', -w / 2 + 0.02, w / 2 - 0.02, 0, 0.014, -d / 2 + 0.02, d / 2 - 0.02), ...[-1, 1].map((s) => box('dark', -w * 0.36, w * 0.36, h - 0.002, h + 0.001, s * d * 0.18 - 0.014, s * d * 0.18 + 0.014)), box('dark', w / 2 - 0.002, w / 2 + 0.016, h * 0.62, h * 0.7, -0.018, 0.018, { r: 0.004 }), { s: 'cyl', m: 'dark', p: [w / 2 + 0.004, h * 0.3, 0], d: [0.03, 0.012, 0.03], rot: [0, 0, 90] }];
export const mixer = (w, d, h) => [box('main', -w / 2, w / 2, 0, 0.035, -d / 2, d / 2, { r: 0.016 }), { s: 'loft', m: 'main', axis: 'y', smooth: true, secs: [[0.03, 0, -d * 0.32, 0.1, 0.11, 0.04], [h * 0.66, 0, -d * 0.32, 0.085, 0.1, 0.04]] }, { s: 'loft', m: 'main', axis: 'z', smooth: true, secs: [[-d * 0.46, 0, h * 0.78, 0.07, 0.08, 0.035], [-d * 0.35, 0, h * 0.79, 0.12, 0.14, 0.055], [d * 0.2, 0, h * 0.8, 0.125, 0.15, 0.06], [d * 0.36, 0, h * 0.8, 0.09, 0.1, 0.045]] }, { s: 'lathe', m: 'metal', p: [0, 0.036, d * 0.17], pts: [[0, 0], [0.05, 0], [0.055, 0.012], [0.09, 0.05], [0.108, 0.15], [0.112, 0.155], [0.104, 0.15], [0.086, 0.054], [0, 0.02]] }, cyl('metal', 0, d * 0.17, h * 0.52, h * 0.7, 0.03), knob('metal', 0, h * 0.8, d * 0.36, 0.035, 0.012)];

// ---------------------------------------------------------------- televisions

/** Large set on a centre foot, an easel or in a frame. */
export function tvSet(w, d, h, o) {
  const face = (y, z, rot) => [box('main', -w / 2, w / 2, y, h, z - 0.014, z + 0.014, { r: 0.003, ...(rot ? { rot } : {}) }), box('screen', -w / 2 + 0.005, w / 2 - 0.005, y + 0.007, h - 0.005, z + 0.0135, z + 0.0155, { ...(rot ? { rot } : {}) })];
  if (o.look === 'frame') { const f = 0.022; return [box('back', -w / 2 + 0.004, w / 2 - 0.004, 0.004, h - 0.004, -d / 2, d / 2 - 0.006), box('art', -w / 2 + f, w / 2 - f, f, h - f, d / 2 - 0.007, d / 2 - 0.005), ...[[-w / 2, w / 2, 0, f], [-w / 2, w / 2, h - f, h], [-w / 2, -w / 2 + f, f, h - f], [w / 2 - f, w / 2, f, h - f]].map(([a, b, c, e]) => box('frame', a, b, c, e, -d / 2, d / 2, { r: 0.002 }))]; }
  if (o.look === 'easel') { const y = h - w * 0.57; return [...face(y, 0.02), ...[-1, 1].map((s) => tube('legs', [[s * w * 0.12, h * 0.92, -0.01], [s * w * 0.34, 0.012, d / 2 - 0.03]], 0.015)), tube('legs', [[0, h * 0.9, -0.03], [0, 0.012, -d / 2 + 0.03]], 0.015), box('legs', -w * 0.24, w * 0.24, y - 0.03, y - 0.005, -0.02, 0.035, { r: 0.004 })]; }
  return [...face(0.075, 0), box('main', -w * 0.09, w * 0.09, 0.012, h * 0.3, -0.05, -0.012, { r: 0.006 }), box('metal', -w * 0.16, w * 0.16, 0, 0.014, -d / 2, d / 2, { r: 0.005 }), box('main', -w * 0.28, w * 0.28, h * 0.14, h * 0.55, -0.045, -0.012, { r: 0.01 })];
}
export const soundbar = (w, d, h) => [box('main', -w / 2, w / 2, 0.004, h, -d / 2, d / 2, { r: h * 0.35 }), box('grille', -w / 2 + 0.02, w / 2 - 0.02, 0.012, h - 0.01, d / 2 - 0.004, d / 2 + 0.001, { r: 0.002 }), box('screen', -0.02, 0.02, h * 0.42, h * 0.55, d / 2 + 0.001, d / 2 + 0.002)];
export const projector = (w, d, h) => [box('main', -w / 2, w / 2, 0.01, h, -d / 2, d / 2, { r: 0.025 }), { s: 'cyl', m: 'dark', p: [-w * 0.2, h * 0.52, d / 2 + 0.004], d: [h * 0.62, 0.03, h * 0.62], rot: [90, 0, 0] }, { s: 'sph', m: 'glass', p: [-w * 0.2, h * 0.52, d / 2 + 0.014], d: [h * 0.46, h * 0.46, 0.02] }, ...range(6).map((i) => box('dark', w * 0.08 + i * w * 0.055, w * 0.08 + i * w * 0.055 + 0.006, h * 0.25, h * 0.78, d / 2 - 0.001, d / 2 + 0.001)), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => cyl('dark', a * w * 0.38, b * d * 0.36, 0, 0.014, 0.022))];
export const projectorScreen = (w, d, h) => [box('case', -w / 2, w / 2, h - 0.07, h, -d / 2, d / 2, { r: 0.02 }), box('dark', -w / 2 + 0.03, w / 2 - 0.03, 0.02, h - 0.06, -0.002, 0.001), box('main', -w / 2 + 0.07, w / 2 - 0.07, 0.07, h - 0.18, 0.001, 0.002), box('dark', -w / 2 + 0.03, w / 2 - 0.03, 0, 0.025, -0.012, 0.012, { r: 0.006 })];
export const speaker = (w, d, h) => [box('main', -w / 2 + 0.015, w / 2 - 0.015, 0.03, h, -d / 2, d / 2, { r: 0.006 }), box('dark', -w / 2, w / 2, 0, 0.03, -d / 2, d / 2, { r: 0.004 }), ...[[0.93, 0.03], [0.83, 0.135], [0.66, 0.15], [0.49, 0.15]].flatMap(([k, r]) => { const q = Math.min(r, w * 0.68); return [{ s: 'tor', m: 'metal', p: [0, h * k, d / 2 + 0.002], d: [q + 0.014, 0.008, q + 0.014], rot: [90, 0, 0] }, { s: 'sph', m: 'dark', p: [0, h * k, d / 2], d: [q, q, 0.014] }, { s: 'sph', m: 'metal', p: [0, h * k, d / 2 + 0.004], d: [q * 0.3, q * 0.3, 0.014] }]; })];

// ---------------------------------------------------------------- fireplaces and heat pump

/** A gas or wood fire behind glass under a mantel. Taller than 1.5 m, the chimney goes on above the mantel. */
export function fireplace(w, d, h) {
  const [hx, zb, zf, hz] = [w / 2, -d / 2, d / 2 - 0.07, d / 2];
  const shelf = h > 1.5 ? 1.24 : h;
  const [ow, y0, y1] = [Math.min(w * 0.36, 0.56), 0.12, Math.min(0.92, shelf - 0.22)];
  const P = [
    box('main', -hx + 0.05, -ow, 0.02, shelf - 0.05, zb, zf), box('main', ow, hx - 0.05, 0.02, shelf - 0.05, zb, zf), box('main', -ow, ow, y1, shelf - 0.05, zb, zf), box('main', -ow, ow, 0.02, y0, zb, zf),
    box('hearth', -hx, hx, 0, 0.02, zb, hz, { r: 0.002 }),
    box('main', -hx + 0.05, -ow - 0.06, 0.02, shelf - 0.09, zf, zf + 0.025, { r: 0.004 }), box('main', ow + 0.06, hx - 0.05, 0.02, shelf - 0.09, zf, zf + 0.025, { r: 0.004 }),
    box('main', -hx + 0.03, hx - 0.03, shelf - 0.09, shelf - 0.045, zb, zf + 0.04, { r: 0.008 }), box('main', -hx, hx, shelf - 0.045, shelf, zb, hz, { r: 0.006 }),
    ...fire(ow, y0, y1, zb + 0.02, zf)];
  if (h > 1.5) P.push(box('main', -hx + 0.08, hx - 0.08, shelf, h, zb, zf - 0.03));
  return P;
}

/** The firebox itself, its opening ow to each side, facing +z: a lined box with a grate, split logs, coals and flames. */
function fire(ow, y0, y1, zb, zf) {
  const f = 0.05;
  const [bx, by] = [ow - f, y0 + 0.02]; // inside half width, floor
  const z = Math.max(zb + 0.12, zf - 0.17);
  const high = y1 - 0.14 - by; // from the floor to the top of the glass
  const r = (i) => { const v = Math.sin(i * 127.1 + 3.7) * 43758.5; return v - Math.floor(v); };
  const log = (x, y, dz, len, dia, turn, lean) => {
    const [c, s, t] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), Math.sin((lean * Math.PI) / 180)];
    return tube('logs', range(5).map((k) => { const u = (k / 4 - 0.5) * len; return [x + u * c, y + u * t + Math.sin(k * 2.1 + x * 9) * 0.006, z + dz + u * s + Math.cos(k * 1.7) * 0.005]; }), dia / 2);
  };
  const L = bx * 2;
  return [
    box('frame', -ow, ow, y0, y1, zb, zb + 0.008), box('lining', -bx, bx, by, y1 - 0.1, zb + 0.008, zb + 0.02), box('frame', -ow, ow, y0, by, zb, zf),
    box('lining', -bx, -bx + 0.012, by, y1 - 0.1, zb + 0.02, zf - 0.03), box('lining', bx - 0.012, bx, by, y1 - 0.1, zb + 0.02, zf - 0.03),
    box('frame', -ow, -ow + f, y0, y1, zf - 0.02, zf + 0.012, { r: 0.003 }), box('frame', ow - f, ow, y0, y1, zf - 0.02, zf + 0.012, { r: 0.003 }), box('frame', -ow + f, ow - f, y1 - 0.14, y1, zf - 0.02, zf + 0.012, { r: 0.003 }), box('frame', -ow + f, ow - f, y0, y0 + 0.09, zf - 0.02, zf + 0.012, { r: 0.003 }),
    ...range(4).map((i) => box('dark', -ow + f + 0.02, ow - f - 0.02, y1 - 0.12 + i * 0.026, y1 - 0.108 + i * 0.026, zf + 0.012, zf + 0.015)),
    ...range(2).map((i) => box('dark', -ow + f + 0.02, ow - f - 0.02, y0 + 0.022 + i * 0.026, y0 + 0.034 + i * 0.026, zf + 0.012, zf + 0.015)),
    ...range(9).map((i) => box('dark', -L * 0.36 + i * L * 0.09 - 0.005, -L * 0.36 + i * L * 0.09 + 0.005, by + 0.085, by + 0.097, z - 0.075, z + 0.085)),
    ...[-1, 1].map((q) => box('dark', -L * 0.38, L * 0.38, by + 0.085, by + 0.097, z + q * 0.07 - 0.006, z + q * 0.07 + 0.006)),
    ...[-1, 1].flatMap((q) => [-1, 1].map((k) => box('dark', q * L * 0.33 - 0.006, q * L * 0.33 + 0.006, by, by + 0.09, z + k * 0.07 - 0.006, z + k * 0.07 + 0.006))),
    // Coals heaped on the grate and fallen under it
    ...range(64).map((i) => { const [a, q] = [(r(i) - 0.5) * L * 0.78, r(i + 200)]; const k = 0.022 + r(i + 90) * 0.026; return { s: 'sph', m: 'ember', p: [a, by + (i % 3 ? 0.105 + 0.022 * (1 - Math.abs(a) / (L * 0.4)) * r(i + 41) : 0.012), z + (q - 0.5) * 0.15], d: [k * 1.3, k * 0.8, k] }; }),
    log(-L * 0.02, by + 0.145, -0.045, L * 0.72, 0.082, 3, 1.5), log(L * 0.03, by + 0.14, 0.045, L * 0.66, 0.07, -5, -2),
    log(-L * 0.13, by + 0.205, 0.0, L * 0.46, 0.064, 17, 9), log(L * 0.15, by + 0.2, 0.005, L * 0.42, 0.06, -21, -10), log(L * 0.02, by + 0.25, -0.01, L * 0.34, 0.05, 8, 5),
    ...[[-0.055, 0.86, 0.8, 0.01], [-0.015, 0.78, 0.92, -0.03], [0.022, 0.84, 0.74, 0.02], [0.06, 0.74, 0.56, -0.01]].map(([dz, k, t, x], n) => ({ s: 'sheet', m: 'flame', n, p: [x * L, by + 0.1 + (high - 0.11) * t * 0.5, z + dz], d: [L * k, (high - 0.11) * t, 0.002] })),
    box('glass', -ow + f, ow - f, y0 + 0.09, y1 - 0.14, zf - 0.012, zf - 0.008)];
}

/** The same across a corner: its back corner at -x, -z, the fire looking out between the two walls. */
export function cornerFireplace(w, d, h, o = {}) {
  const [hx, hz] = [w / 2, d / 2];
  const shelf = h > 1.5 ? 1.24 : h;
  const a = Math.min(w, d) * 0.22; // how far it runs out along each wall before it turns
  const C = [(-hx + a + hx) / 2, (-hz + a + hz) / 2];
  const at = (u, v) => [C[0] + (u + v) * Math.SQRT1_2, C[1] + (v - u) * Math.SQRT1_2];
  const body = (k) => [[-hx, -hz], [hx - k, -hz], [hx - k, -hz + a - k * 0.4], [-hx + a - k * 0.4, hz - k], [-hx, hz - k]];
  const slab = (m, pts, y0, y1, r = 0) => ({ s: 'ext', m, plane: 'xz', p: [0, (y0 + y1) / 2, 0], t: y1 - y0, r, pts });
  const L = Math.hypot(w - a, d - a);
  const [ow, y0, y1] = [Math.min(L * 0.32, 0.54), 0.12, Math.min(0.92, shelf - 0.22)];
  const k = 0.07;
  const zf = -k * 0.99;
  const inner = body(k);
  const side = [[-hx, -hz], inner[1], inner[2], at(ow, zf), at(ow, zf - 0.34)];
  const other = [[-hx, -hz], at(-ow, zf - 0.34), at(-ow, zf), inner[3], inner[4]];
  const turn = (p) => { const [x, y, z] = p.p || [0, 0, 0]; const [X, Z] = at(x, z); return { ...p, p: [X, y, Z], rot: [p.rot?.[0] || 0, (p.rot?.[1] || 0) + 45, p.rot?.[2] || 0] }; };
  const P = [slab('hearth', body(0), 0, 0.02), slab('main', inner, 0.02, y0), slab('main', side, y0, y1), slab('main', other, y0, y1), slab('main', inner, y1, shelf - 0.05), slab('main', body(0.03), shelf - 0.09, shelf - 0.045), slab('main', body(0), shelf - 0.045, shelf, 0.004),
    ...fire(ow, y0, y1, zf - 0.32, zf).map(turn)];
  if (o.surround === 'stone') { const [s, t] = [0.13, Math.min(0.1, shelf - 0.1 - y1)]; P.push(...[box('frame', -ow - s, -ow, 0.02, y1 + t, zf - 0.02, zf + 0.008), box('frame', ow, ow + s, 0.02, y1 + t, zf - 0.02, zf + 0.008), box('frame', -ow, ow, y1, y1 + t, zf - 0.02, zf + 0.008), box('frame', -ow, ow, 0.02, y0, zf - 0.02, zf + 0.008)].map(turn)); }
  if (h > 1.5) P.push(slab('main', body(k + 0.02), shelf, h));
  return P;
}

/** The indoor unit of a wall-mounted heat pump. */
export function heatPump(w, d, h) {
  return [box('main', -w / 2, w / 2, 0.03, h, -d / 2, d / 2, { r: 0.035 }), box('dark', -w / 2 + 0.03, w / 2 - 0.03, 0.012, 0.05, -d / 2 + 0.02, d / 2 - 0.02, { r: 0.004 }), box('main', -w / 2 + 0.03, w / 2 - 0.03, 0, 0.014, -d / 2, d / 2 - 0.05, { r: 0.004 }),
    ...range(5).map((i) => box('dark', -w / 2 + 0.05, w / 2 - 0.05, h - 0.002, h + 0.001 - 0.001, -d / 2 + 0.03 + i * 0.03, -d / 2 + 0.045 + i * 0.03))];
}
