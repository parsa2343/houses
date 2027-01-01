/** Makes rooms look like photos of the real ones: pictures from the same places, side by side, and the differences put right. */
import { applyChanges, describe, matchPrompt, readCameras } from '../cv/matchPhotos.js';
import { clearWays } from '../geometry/walkways.js';
import { detectRooms, pointInPolygon, roomAt } from '../geometry/rooms.js';
import { stairsOf } from '../geometry/storeys.js';
import { shootRooms } from '../scene/roomShots.js';
import { genId } from '../state/store.js';
import { claudeSample } from '../platform.js';
import { h } from './dom.js';
import { PLAN_KEY, planPicture } from './planPicture.js';

const PAIRS = 3; // on one image, so that each stays large enough to see
const blob = (c) => new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
const FATAL = ['usage_limit', 'not_authorized', 'not_granted', 'session_expired'];

/** One photo with its number in the corner. */
function numbered(g, img, n, x, y, w, t) {
  const s = Math.min(w / img.width, t / img.height);
  g.drawImage(img, x + (w - img.width * s) / 2, y + (t - img.height * s) / 2, img.width * s, img.height * s);
  g.fillStyle = '#14573f'; g.fillRect(x, y, 46, 34);
  g.fillStyle = '#fff'; g.font = 'bold 24px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), x + 23, y + 18);
}
function photoSheets(photos, most) {
  const per = Math.ceil(photos.length / most);
  const cols = per > 4 ? 3 : per > 1 ? 2 : 1;
  const out = [];
  for (let i = 0; i < photos.length; i += per) {
    const set = photos.slice(i, i + per);
    const [cw, ch] = per === 1 ? [1400, Math.round((1400 * set[0].img.height) / set[0].img.width)] : [1500 / cols, 1125 / cols];
    const c = h('canvas', { width: cw * cols, height: ch * Math.ceil(set.length / cols) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    set.forEach((p, j) => numbered(g, p.img, p.n, (j % cols) * cw, Math.floor(j / cols) * ch, cw, ch));
    out.push(blob(c));
  }
  return Promise.all(out);
}
function pairSheets(pairs, most) {
  const per = Math.max(PAIRS, Math.ceil(pairs.length / most));
  const out = [];
  for (let i = 0; i < pairs.length; i += per) {
    const set = pairs.slice(i, i + per);
    const [w, t] = [760, Math.round(1560 / per)];
    const c = h('canvas', { width: w * 2 + 10, height: t * set.length });
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    set.forEach((p, j) => { numbered(g, p.img, p.n, 0, j * t, w, t - 8); numbered(g, p.shot, p.n, w + 10, j * t, w, t - 8); });
    out.push(blob(c));
  }
  return Promise.all(out);
}

/** The storey as the 3D view wants it. */
const viewOf = (levels, i, settings) => ({ ...levels[i], levels, level: i, settings, roomPhotos: { enabled: false } });

/**
 * levels: every storey; i: the one the photos show; photos: [{ n, img }] numbered from 1; only: room ids, or null for all.
 * cameras: where they were taken, if known already. Changes levels[i] in place.
 * Returns { done, alike, left, cameras }.
 */
export async function matchLevel(sample, { levels, i, settings, photos, only = null, cameras = null, rounds = 1, signal, most = 6, onstage = () => {} }) {
  const level = levels[i];
  const arriving = stairsOf(levels[i - 1]);
  // Rooms are held by a point in them: their ids change when a size is put right
  const spots = only && detectRooms(level.walls).filter((r) => only.includes(r.id)).map((r) => level.roomMeta.find((m) => pointInPolygon(m.x, m.y, r.poly)) || r.center);
  const chosen = () => { const now = detectRooms(level.walls); return spots && spots.map((p) => roomAt(now, p.x, p.y)?.id).filter(Boolean); };
  const height = Math.max(...level.walls.map((w) => w.height || 2.5));
  const out = { done: 0, alike: null, left: [], cameras: cameras || [] };
  const make = (d, raw) => {
    const r = applyChanges(level, d, raw, { height, newId: genId });
    out.done += r.done;
    if (r.alike !== null) out.alike = r.alike;
    out.left = r.left;
    if (r.done) clearWays(level, arriving);
    return r;
  };
  if (!cameras) {
    onstage('Finding where your photos were taken', 0);
    const d = describe(level, only);
    const rooms = d.shown.map((r) => ({ name: d.names.get(r.id), x0: r.bounds.minX, x1: r.bounds.maxX, y0: r.bounds.minY, y1: r.bounds.maxY }));
    const plan = await planPicture({ levels: [level], work: [{ stairs: [...stairsOf(level), ...arriving], rooms }] });
    const raw = await sample.json(`${matchPrompt(d, { pictures: photos.length })}\n${PLAN_KEY}`, { images: [plan, ...await photoSheets(photos, Math.max(1, most - 1))], modelTier: 'complex', signal });
    if (signal?.aborted) return out;
    const q = raw?.cameras || raw?.changes ? raw : raw?.data ?? raw;
    out.cameras = readCameras(q, level, 999).filter((c) => photos.some((p) => p.n === c.photo));
    make(d, q);
  }
  for (let round = 0; round < rounds; round++) {
    const seen = new Set();
    const use = out.cameras.filter((c) => !seen.has(c.photo) && seen.add(c.photo) && photos.some((p) => p.n === c.photo)).slice(0, 12);
    if (!use.length || signal?.aborted) break;
    onstage(`Comparing ${use.length} ${use.length === 1 ? 'photo' : 'photos'} with the same view here`, round + 1);
    const at = use.map((c) => ({ ...c, img: photos.find((p) => p.n === c.photo).img }));
    const shots = await shootRooms(viewOf(levels, i, settings), at.map((c) => ({ ...c, aspect: c.img.width / c.img.height })));
    const made = detectRooms(level.walls);
    const ids = new Set(at.map((c) => c.room).filter((id) => made.some((r) => r.id === id)));
    for (const c of at) { const r = roomAt(made, c.toX - (c.toX - c.x) * 0.15, c.toY - (c.toY - c.y) * 0.15); if (r) ids.add(r.id); } // also what is seen beyond
    const d = describe(level, chosen() || [...ids]);
    const raw = await sample.json(matchPrompt(d, { pictures: photos.length, drawn: at.length }), { images: await pairSheets(at.map((c, k) => ({ n: c.photo, img: c.img, shot: shots[k] })), most), modelTier: 'complex', signal });
    if (signal?.aborted) break;
    if (!make(d, raw).done) break;
  }
  return out;
}

export const stopsAll = (e) => FATAL.includes(e?.code);

const SETS = ['furniture', 'doors', 'windows'];
/** Brings what changed between two copies of a storey into the one in use, which may have changed meanwhile. */
function bring(live, was, now) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const lines = (l) => l.walls.map((w) => [w.id, w.x1, w.y1, w.x2, w.y2]);
  const moved = !same(lines(was), lines(now));
  if (moved && !same(lines(live), lines(was))) return false; // walls were changed by hand meanwhile: those count
  if (moved) live.walls = now.walls;
  for (const k of SETS) {
    const [old, fresh] = [new Map(was[k].map((q) => [q.id, q])), new Map(now[k].map((q) => [q.id, q]))];
    live[k] = live[k].filter((q) => !old.has(q.id) || fresh.has(q.id)).map((q) => (old.has(q.id) && !same(old.get(q.id), fresh.get(q.id)) ? fresh.get(q.id) : q));
    live[k].push(...now[k].filter((q) => !old.has(q.id) && (k === 'furniture' || live.walls.some((w) => w.id === q.wallId))));
  }
  live.walls = live.walls.map((w) => { const [a, b] = [was, now].map((l) => l.walls.find((q) => q.id === w.id)); return a && b && !same(a.paint, b.paint) ? { ...w, paint: b.paint } : w; });
  for (const m of now.roomMeta) {
    const o = was.roomMeta.find((q) => q.x === m.x && q.y === m.y);
    if (o && same(o, m)) continue;
    const l = live.roomMeta.find((q) => q.x === m.x && q.y === m.y);
    if (l) Object.assign(l, m); else live.roomMeta.push({ ...m });
  }
  return true;
}

let line = Promise.resolve();
/** One room of the home in view against photos of it, in the background. place: a point in the room, which outlives edits. */
export function matchRoom(store, place, photos, { track, toast, why }) {
  const levelId = store.floors()[store.state.level].id;
  const bar = track('Waiting to read the photos');
  const job = async () => {
    try {
      const sample = await claudeSample();
      if (!sample) throw new Error('Claude cannot be reached from this page. Open it in Claude to match a room to photos.');
      const limits = await sample.limits().catch(() => ({}));
      if (limits?.images && !limits.images.maxCount) throw new Error('Pictures cannot be sent to Claude here.');
      const copy = () => JSON.parse(JSON.stringify(store.floors()));
      const [was, levels] = [copy(), copy()];
      const i = levels.findIndex((l) => l.id === levelId);
      const room = i >= 0 && roomAt(detectRooms(levels[i].walls), place.x, place.y);
      if (!room) return; // gone meanwhile
      const r = await matchLevel(sample, { levels, i, settings: { ...store.state.settings }, photos: photos.map((p, k) => ({ n: k + 1, img: p.img })), only: [room.id], rounds: 2, most: limits?.images?.maxCount || 6, onstage: (t, k) => bar.step(t, [0.4, 0.7, 0.97][k], 50) });
      const at = store.floors().findIndex((l) => l.id === levelId);
      if (at < 0) return;
      const seen = (l) => { const at = roomAt(detectRooms(l.walls), place.x, place.y); const m = at && l.roomMeta.find((q) => pointInPolygon(q.x, q.y, at.poly)); if (m) { delete m.guess; m.photos = (m.photos || 0) + photos.length; } };
      if (!r.done) {
        if (!r.cameras.length) { toast('The photos could not be placed in this room. Try photos that show more of it, with a door or a corner.', 7000); return; }
        seen(store.floors()[at]);
        store.emit('geometry');
        toast(`No difference from your photos could be put right.${r.left.length ? ` Still different: ${r.left.slice(0, 4).join('; ')}.` : ' The room matches them.'}`, 7000);
        return;
      }
      store.pushHistory();
      const live = at === store.state.level || !store.state.levels.length ? store.state : store.state.levels[at];
      if (!bring(live, was[i], levels[i])) { store.history.pop(); toast('You moved walls while the photos were compared, so nothing was changed. Add the photos again.', 7000); return; }
      seen(live);
      store.emit('geometry');
      toast(`${r.done} ${r.done === 1 ? 'thing in the room now matches' : 'things in the room now match'} your photos.${r.left.length ? ` Still different: ${r.left.slice(0, 4).join('; ')}.` : ''} Undo takes it back.`, 9000);
    } catch (e) { console.warn('Matching:', e?.code || '', e?.message); toast(why[e?.code] || (e?.code ? 'The photos could not be compared. Try again.' : e.message), 7000); } finally { bar.done(); }
  };
  line = line.then(job, job);
  return line;
}
