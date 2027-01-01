/** Room sizes as people copy them from a listing: read without Claude, then given to the rooms they belong to. */
import { readTable } from './roomSizes.js';

const GAP = String.raw`[^\S\n]*`;
const FEET = String.raw`(?:['’′](?!['’′])|(?:ft|feet|foot|pi(?:eds?)?)(?![a-zà-ÿ])\.?)`;
const INCH = String.raw`(?:["”″]|['’′]{2}|(?:in|inch(?:es)?|po(?:uces?)?)(?![a-zà-ÿ])\.?)`;
const NUM = String.raw`\d+(?:[.,]\d+)?`;
const ONE = String.raw`(?:${NUM}${GAP}${FEET}[^\S\n,]*,?${GAP}-?${GAP}${NUM}${GAP}${INCH}|${NUM}${GAP}${FEET}${GAP}\d+(?![\d.,]*${GAP}(?:${FEET}|[x×*]))|${NUM}${GAP}(?:${FEET}|(?:cm|m|mètres?|met(?:er|re)s?|p)(?![a-zà-ÿ])\.?)?)`;
const SIZE = new RegExp(String.raw`(${ONE})\s*(?:[x×*]|by|par)\s*(${ONE})`, 'gi');
const STOREY = /^(?:(?:main|ground|first|second|third|fourth|upper|lower|top|\d+(?:st|nd|rd|th|er|e|ème|ième)?)\s*(?:level|floor|storey|étage|niveau)|(?:level|floor|niveau|étage)\s*\d*|basement|attic|sub-?basement|sous-sol|rez-de-chauss[ée]e|rc|rdc|ss\d?|\d(?:e|er|nd|rd|th|st))$/i;
const clean = (s) => s.replace(/^[\s:;,.•*|–—-]+|[\s:;,|–—(-]+$/g, '').trim();

/** { table, plain } from pasted text. table: as readTable gives it. plain: nothing but rooms and sizes was pasted. */
export function readPasted(text) {
  const s = String(text ?? '').slice(0, 8000).replace(/\r/g, '').replace(/\u00a0/g, ' ');
  const rows = [];
  let storey = '';
  let end = 0;
  let extra = 0;
  for (const m of s.matchAll(SIZE)) {
    const before = s.slice(end, m.index);
    end = m.index + m[0].length;
    const lines = before.split('\n').map((l) => l.split('\t').map(clean).filter(Boolean));
    const own = lines.pop();
    const above = lines.filter((l) => l.length);
    // In a row of cells the storey stands beside the name, in a list on a line of its own above it
    const cells = own.length ? own : above.pop() || [];
    for (const c of [...above.flat(), ...cells]) if (STOREY.test(c) || (own.length > 1 && c === own[1] && /^\d$/.test(c))) storey = c;
    const name = (own.length ? cells.find((c) => !STOREY.test(c)) : cells.filter((c) => !STOREY.test(c)).at(-1)) || '';
    extra += above.flat().filter((c) => !STOREY.test(c)).join('').length;
    if (name && name.length <= 60) rows.push({ storey, name, size: m[0].replace(/\s+/g, ' ') });
  }
  const table = readTable(rows);
  return { table, plain: table.length > 0 && extra + clean(s.slice(end)).length < 20 + table.length * 8 };
}

const KINDS = [['bath', /bath|bain|toilet|powder|\bwc\b|eau\b|ensuite|en-suite|washroom|shower/i], ['closet', /closet|walk-?in|garde-robe|penderie|wardrobe|dressing/i], ['primary', /primary|master|principale/i], ['dining', /dining|manger|dinette/i], ['living', /living|salon|family|familiale|séjour|lounge/i],
  ['kitchen', /kitchen|cuisine/i], ['bed', /bed|chambre/i], ['laundry', /laundry|laveuse|buanderie|utility/i], ['hall', /hall|entr(?:y|ée|ance)|foyer|corridor|landing|vestibule/i], ['office', /office|bureau|study|\bden\b/i], ['storage', /storage|rangement|locker|cellar|cave/i], ['garage', /garage/i]];
export const kindOf = (name) => KINDS.find(([, r]) => r.test(name))?.[0] || String(name).toLowerCase().trim();

/** A listed size turned the way the room lies: [width, depth]. */
export const turned = ({ a, b }, w, d) => (Math.abs(Math.log((w * b) / (d * a))) <= Math.abs(Math.log((w * a) / (d * b))) ? [a, b] : [b, a]);

/** What most ratios agree on, and how many do: some listed sizes always run into the next room. */
export function commonOf(ratios, within = 0.035) {
  let best = [];
  for (const r of ratios) { const near = ratios.filter((q) => Math.abs(q / r - 1) < within); if (near.length > best.length) best = near; }
  best.sort((p, q) => p - q);
  return { ratio: best[best.length >> 1] ?? 1, share: ratios.length ? best.length / ratios.length : 0, count: best.length };
}

/**
 * Which row belongs to which room: same kind of room, then the nearest size. rooms: [{ name, w, d }] in any unit.
 * Returns for each row the number of its room, or -1. `given` holds pairs that are known already, row number -> room number.
 */
export function matchRows(rooms, table, given = new Map()) {
  const kinds = rooms.map((r) => kindOf(r.name));
  const rows = table.map((t) => kindOf(t.name));
  const fits = (i, j) => rows[i] === kinds[j] || [rows[i], kinds[j]].sort().join() === 'bed,primary';
  const ratios = table.flatMap((t, i) => rooms.flatMap((r, j) => { if (!fits(i, j)) return []; const [a, b] = turned(t, r.w, r.d); return [a / r.w, b / r.d]; }));
  const scale = commonOf(ratios, 0.06).ratio;
  const out = table.map((_, i) => given.get(i) ?? -1);
  const pairs = table.flatMap((t, i) => rooms.map((r, j) => {
    if (!fits(i, j)) return null;
    const [a, b] = turned(t, r.w * scale, r.d * scale);
    return { i, j, cost: Math.abs(Math.log(a / (r.w * scale))) + Math.abs(Math.log(b / (r.d * scale))) - (t.name.toLowerCase() === r.name.toLowerCase() ? 0.05 : 0) - (rows[i] === 'primary' && kinds[j] === 'primary' ? 1 : 0) };
  }).filter(Boolean)).sort((p, q) => p.cost - q.cost);
  for (const { i, j } of pairs) if (out[i] < 0 && !out.includes(j)) out[i] = j;
  return out;
}
