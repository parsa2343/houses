/** Lamps and the warmth of their light, 1000 K (ember) to 5000 K (daylight white). */

export const LAMPS = new Set(['floor-lamp', 'arc-lamp', 'table-lamp', 'pendant', 'fireplace', 'corner-fireplace']);
/** A fire lights a room without taking the place of its lamps. */
export const isFire = (item) => /fireplace$/.test(item?.model || '');
/** Catalogue products carry their own bulb. */
export const isLamp = (item) => Boolean(item?.lamp) || LAMPS.has(item?.model);
export const WARMTH = { min: 1000, max: 5000, usual: 2700 };

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const unit = (v) => Math.max(0, Math.min(1, v / 255));

/** Colour of a glowing body at t kelvin (Helland's fit to the black-body curve), as linear RGB. */
function glow(kelvin) {
  const t = kelvin / 100;
  return [unit(t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332), unit(99.47 * Math.log(t) - 161.12), unit(t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04)].map(linear);
}

export const warmthOf = (item) => Math.max(WARMTH.min, Math.min(WARMTH.max, Number(item?.options?.warmth) || WARMTH.usual));

/** A lamp follows the time of day until someone switches it. */
export const isLit = (item, evening) => item?.options?.on ?? (isFire(item) || Boolean(evening)); // a fire burns until it is put out

/** Seen by an eye that has settled at 3050 K, as it does among lamps, so white walls look white; similar brightness at any warmth. */
export function lampColor(kelvin) {
  const eye = glow(3050);
  const c = glow(kelvin).map((v, i) => v / eye[i]);
  const bright = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const k = Math.min(1.7, 0.62 / bright);
  return c.map((v) => v * k);
}
