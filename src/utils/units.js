/** Length parsing and formatting. Everything in the app is stored in metres. */

const IN = 0.0254;

const num = (s) => {
  // "35 1/2", "35½", "1/2", "35.5", "35,5"
  const t = String(s)
    .replace(/½/g, ' 1/2').replace(/¼/g, ' 1/4').replace(/¾/g, ' 3/4')
    .replace(/⅛/g, ' 1/8').replace(/⅜/g, ' 3/8').replace(/⅝/g, ' 5/8').replace(/⅞/g, ' 7/8')
    .replace(/(\d),(\d)/g, '$1.$2')
    .trim();
  const m = t.match(/^(\d+(?:\.\d+)?)?(?:[\s-]*(\d+)\/(\d+))?$/);
  if (!m || (m[1] === undefined && m[2] === undefined)) return NaN;
  return (m[1] ? parseFloat(m[1]) : 0) + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
};

const NUM = '\\d+(?:[.,]\\d+)?(?:[\\s-]*\\d+\\/\\d+)?|\\d+\\/\\d+';
export const NUMBER_SRC = `(?:${NUM})`;

/** Metres per unit for a unit word, or null. */
export function unitFactor(u) {
  if (!u) return null;
  const s = u.toLowerCase().replace(/\.$/, '');
  if (s === 'mm') return 0.001;
  if (s === 'cm') return 0.01;
  if (s === 'm' || s.startsWith('met')) return 1;
  if (s === '"' || s === '”' || s === '″' || s === "''" || s.startsWith('in')) return IN;
  if (s === "'" || s === '’' || s === '′' || s === 'ft' || s === 'feet' || s === 'foot') return 0.3048;
  return null;
}

/** Parses one length ("210", "210 cm", `6' 3 1/2"`, "35½ in") to metres. NaN when unreadable. */
export function parseLength(raw, defaultFactor = 0.01) {
  if (typeof raw === 'number') return raw * defaultFactor;
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[’′]/g, "'")
    .replace(/[”″]/g, '"')
    .replace(/([½¼¾⅛⅜⅝⅞])/g, (c) => ({ '½': ' 1/2', '¼': ' 1/4', '¾': ' 3/4', '⅛': ' 1/8', '⅜': ' 3/8', '⅝': ' 5/8', '⅞': ' 7/8' })[c]);
  if (!s) return NaN;
  const ft = s.match(new RegExp(`^(${NUM})\\s*(?:'(?!')|ft|feet|foot)\\.?\\s*(?:(${NUM})\\s*(?:"|''|in|inch|inches)?)?$`));
  if (ft) return num(ft[1]) * 0.3048 + (ft[2] ? num(ft[2]) * IN : 0);
  const m = s.match(new RegExp(`^(${NUM})\\s*([a-z"'.]*)$`));
  if (!m) return NaN;
  const f = m[2] ? unitFactor(m[2]) : defaultFactor;
  return f === null ? NaN : num(m[1]) * f;
}

export const defaultFactor = (unit) => (unit === 'in' ? IN : unit === 'ft' ? 0.3048 : 0.01);

/** Formats metres for display: centimetres, feet and inches (`6' 11"`), or inches alone. */
export function fmt(m, unit = 'cm') {
  if (!Number.isFinite(m)) return '–';
  if (unit === 'in' || unit === 'ft') {
    const total = Math.round((Math.abs(m) / IN) * 4) / 4;
    const sign = m < 0 && total ? '-' : '';
    if (unit === 'in' || total < 12) return `${sign}${total}"`;
    const ft = Math.floor(total / 12);
    const inch = total - ft * 12;
    return sign + (inch ? `${ft}' ${inch}"` : `${ft}'`);
  }
  return Math.abs(m) >= 10 ? `${m.toFixed(2)} m` : `${+(m * 100).toFixed(1)} cm`;
}

/** "210 × 95 cm", or `6' 11" × 3' 1"`. */
export function fmtDims(list, unit = 'cm') {
  if (unit !== 'cm' || list.some((v) => Math.abs(v) >= 10)) return list.map((v) => fmt(v, unit)).join(' × ');
  return `${list.map((v) => +(v * 100).toFixed(1)).join(' × ')} cm`;
}

export const fmtArea = (m2, unit = 'cm') =>
  unit !== 'cm' ? `${Math.round(m2 * 10.7639)} sq ft` : `${m2.toFixed(1)} m²`;

export { num as parseNumber };
