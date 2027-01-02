/**
 * Ray-traced light, worked out once per layout, in layers: daylight, evening sky, and each lamp by itself.
 * Light adds up, so switching a lamp or changing its warmth only adds the layers anew. From every point it follows real rays through the home:
 * daylight from the window panes, lamps with soft shadows, and light bounced off coloured surfaces.
 *  - Walls, floors and ceilings get a fine map of it, about 2 cm a point, so shadows stay sharp at any
 *    distance and stay put while you walk.
 *  - Furniture reads it from probes in the air, plus a volume of where things stand for contact shadows.
 * lightShader.js uses the result. Nothing is traced while you move.
 */

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, BVHShaderGLSL, CENTER } from 'three-mesh-bvh';
import { light, MAX_ROOMS } from './lightShader.js';
import { quality } from '../utils/quality.js';
import { isIndoors, pointInPolygon } from '../geometry/rooms.js';

// Quick, then clean, then finest (Best quality only); a single lamp needs fewer rays than a sky seen through windows
const SAMPLES = { base: { map: [28, 256, 1024], probes: [40, 256, 640] }, lamp: { map: [10, 96, 384], probes: [20, 128, 320] } };
const MARK = 'planwalk-coarse-light';
const remembered = () => { try { return localStorage.getItem(MARK) === '1'; } catch { return false; } };
const remember = () => { try { localStorage.setItem(MARK, '1'); } catch { /* found out again next time */ } };
const SAMPLES_SLOW = { base: { map: [14, 72, 256], probes: [24, 128, 320] }, lamp: { map: [6, 32, 128], probes: [12, 64, 160] } };
const level = () => (quality.best ? 2 : 1);
const SECONDS = { base: 10, lamp: 3 }; // most time the clean version of a layer may take
const MAX_LIGHTS = 16;
const VERSION = 5; // raise when the tracing changes, so light stored by an older version is not used
/** What belongs to one storey: each keeps its own shapes, grids and light, and they take turns in the tracer. */
const OWN = ['shape', 'charts', 'places', 'probes', 'map', 'job', 'shell', 'volume', 'sum', 'stale', 'bvh', 'paint'];
export const tracerSet = () => ({ ...Object.fromEntries(OWN.map((k) => [k, null])), stale: true });
const NAMES = 26; // most layers a layout may have
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const vec4s = () => Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4());

/** A short name for the contents of some float arrays. */
function digest(...arrays) {
  let a = 2166136261;
  let b = 5381;
  for (const f of arrays) for (const x of new Uint32Array(f.buffer)) { a = Math.imul(a ^ x, 16777619); b = (Math.imul(b, 33) + x) | 0; }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const tints = new WeakMap();
/** Average colour of a material as light sees it, its texture included. */
function albedo(m) {
  const c = (m.color || new THREE.Color(1, 1, 1)).clone();
  const img = m.map?.image;
  if (img?.width) {
    if (!tints.has(m.map)) {
      const t = new THREE.Color(1, 1, 1);
      try {
        const k = document.createElement('canvas');
        k.width = k.height = 4;
        const x = k.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, 4, 4);
        const d = x.getImageData(0, 0, 4, 4).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < 64; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        t.setRGB(r / 4080, g / 4080, b / 4080, THREE.SRGBColorSpace);
      } catch { /* an unreadable picture counts as white */ }
      tints.set(m.map, t);
    }
    c.multiply(tints.get(m.map));
  }
  return c.multiplyScalar(1 - (m.metalness || 0) * 0.6);
}

const TRACE = /* glsl */`
precision highp float;
precision highp int;
precision highp isampler2D;
precision highp usampler2D;
#define BVH_STACK_DEPTH 48
#define INFINITY 1e20
${BVHShaderGLSL.common_functions}
${BVHShaderGLSL.bvh_struct_definitions}
${BVHShaderGLSL.bvh_ray_functions}
uniform BVH bvh;
uniform sampler2D paint, place, facing, before;
uniform float n;
uniform int windowCount, lampCount, follow;
uniform vec4 winAt[${MAX_LIGHTS}]; // centre, half width
uniform vec4 winDir[${MAX_LIGHTS}]; // inward normal (x, z), half height
uniform vec4 lampAt[${MAX_LIGHTS}]; // place, power
uniform vec3 lampHue[${MAX_LIGHTS}];
uniform vec3 skyLight, sunTint, sunDir, bounce;
uint seed;
float rnd() { seed = seed * 747796405u + 2891336453u; uint w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u; w = (w >> 22u) ^ w; return float(w) / 4294967296.0; }
// Evenly spread over the samples of a pixel, shifted at random between pixels
vec2 spread(vec2 k) { return fract(vec2(rnd(), rnd()) + n * k); }
bool clear(vec3 from, vec3 dir, float reach) {
  uvec4 f; vec3 fn, bc; float side, d = 0.0;
  return !bvhIntersectFirstHit(bvh, from, dir, f, fn, bc, side, d) || d > reach;
}
// Light arriving straight from windows and lamps; one of them is tried, chosen by how much it could give
vec3 direct(vec3 p, vec3 nn, vec2 u, float pick) {
  float total = 0.0, got = 0.0; int id = -1;
  for (int i = 0; i < windowCount + lampCount; i++) {
    float w;
    if (i < windowCount) {
      vec3 v = winAt[i].xyz - p; float d2 = dot(v, v), l = sqrt(d2);
      float reach = winAt[i].w + winDir[i].z;
      float face = max(-dot(v.xz, winDir[i].xy) / l, 0.0), up = clamp(dot(v, nn) / l + reach / l, 0.0, 1.0);
      w = dot(skyLight, vec3(0.33)) * face * up * winAt[i].w * winDir[i].z * 4.0 / (d2 + 0.3);
    } else {
      vec3 v = lampAt[i - windowCount].xyz - p; float d2 = dot(v, v);
      w = lampAt[i - windowCount].w * max(dot(v, nn) / sqrt(d2) + 0.05, 0.0) / (d2 + 0.03);
    }
    if (w <= 0.0) continue;
    w = sqrt(w); // gives weaker lights a fair share, as the strongest may be hidden
    total += w;
    if (pick * total < w) { id = i; got = w; pick = pick * total / w; } else pick = (pick * total - w) / (total - w);
  }
  if (id < 0) return vec3(0.0);
  float boost = total / got;
  if (id < windowCount) {
    vec2 q = u * 2.0 - 1.0; vec2 in_ = winDir[id].xy;
    vec3 v = winAt[id].xyz + vec3(-in_.y * q.x * winAt[id].w, q.y * winDir[id].z, in_.x * q.x * winAt[id].w) - p;
    float d2 = dot(v, v), l = sqrt(d2); v /= l;
    float g = max(dot(v, nn), 0.0) * max(-dot(v.xz, in_), 0.0) * winAt[id].w * winDir[id].z * 4.0 / (d2 + 0.05);
    if (g <= 0.0 || !clear(p, v, l - 0.02)) return vec3(0.0);
    return skyLight * g * boost;
  }
  vec4 lamp = lampAt[id - windowCount];
  float a = u.x * 6.28318, z = u.y * 2.0 - 1.0;
  vec3 v = lamp.xyz + vec3(cos(a) * sqrt(1.0 - z * z), z, sin(a) * sqrt(1.0 - z * z)) * 0.07 - p;
  float d2 = dot(v, v), l = sqrt(d2); v /= l;
  float g = max(dot(v, nn), 0.0) * lamp.w / (d2 + 0.03);
  if (g <= 0.0 || !clear(p, v, l)) return vec3(0.0);
  return lampHue[id - windowCount] * g * boost;
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 at = texelFetch(place, px, 0);
  if (at.w < 0.5) { gl_FragColor = vec4(0.0); return; }
  seed = uint(px.x) * 1973u + uint(px.y) * 9277u + 26699u;
  vec3 nn = normalize(texelFetch(facing, px, 0).xyz), p = at.xyz + nn * 0.004;
  vec3 e = direct(p, nn, spread(vec2(0.7548777, 0.5698403)), fract(rnd() + n * 0.6180340));
  // Bounces that are followed from surface to surface, each taking on its colour; the later ones, estimated
  float inside = 1.0;
  vec3 way = vec3(1.0);
  for (int k = 0; k < follow; k++) {
    vec2 u = spread(k == 0 ? vec2(0.8191725, 0.6710436) : vec2(0.8812714, 0.6177848));
    float r = sqrt(u.x), a = 6.2831853 * u.y;
    vec3 t = normalize(abs(nn.y) < 0.9 ? cross(nn, vec3(0, 1, 0)) : cross(nn, vec3(1, 0, 0))), b = cross(nn, t);
    vec3 dir = normalize(t * r * cos(a) + b * r * sin(a) + nn * sqrt(max(0.0, 1.0 - u.x)));
    uvec4 f; vec3 fn, bc; float side, d = 0.0;
    if (!bvhIntersectFirstHit(bvh, p, dir, f, fn, bc, side, d)) break;
    if (k == 0 && side < 0.0) inside = 0.0;
    p += dir * d + fn * 0.004;
    nn = fn;
    way *= texelFetch1D(paint, f.x).rgb;
    vec3 got = direct(p, nn, spread(k == 0 ? vec2(0.8566749, 0.7338919) : vec2(0.7244920, 0.5248886)), fract(rnd() + n * (k == 0 ? 0.4142136 : 0.7320508)));
    float s = dot(nn, sunDir);
    if (s > 0.0 && dot(sunTint, vec3(1.0)) > 0.01 && clear(p, sunDir, 60.0)) got += sunTint * s;
    if (k == follow - 1) got += bounce;
    e += min(got, vec3(9.0)) * way;
  }
  // The share of rays that met a front face; a probe stuck inside furniture sees mostly backs
  vec4 old = texelFetch(before, px, 0);
  gl_FragColor = mix(old, vec4(e, inside), 1.0 / (n + 1.0));
}`;

/** Evens out the grain along each surface, and fills points buried in furniture from their neighbours. */
const SMOOTH = /* glsl */`
precision highp float;
uniform sampler2D source, place, facing;
uniform int hop;
uniform float noise;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy), top = textureSize(source, 0) - 1;
  vec4 at = texelFetch(place, px, 0), c = texelFetch(source, px, 0);
  if (at.w < 0.5) { gl_FragColor = vec4(0.0); return; }
  vec3 nn = texelFetch(facing, px, 0).xyz;
  bool open = c.a > 0.6;
  if (open && hop > 4) { gl_FragColor = vec4(c.rgb, 1.0); return; }
  // Compared with the average just around it, so a single stray point does not stand
  float lum = 0.0, k = 0.0; vec4 sum = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(px + ivec2(x, y), ivec2(0), top);
    vec4 s = texelFetch(source, q, 0);
    if (s.a > 0.6 && dot(nn, texelFetch(facing, q, 0).xyz) > 0.99) { lum += dot(s.rgb, vec3(0.33)); k += 1.0; }
  }
  lum /= max(k, 1.0);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 q = clamp(px + ivec2(x, y) * hop, ivec2(0), top);
    vec4 g = texelFetch(place, q, 0), s = texelFetch(source, q, 0);
    if (g.w < 0.5 || s.a < 0.6 || dot(nn, texelFetch(facing, q, 0).xyz) < 0.99 || abs(dot(g.xyz - at.xyz, nn)) > 0.004) continue;
    float w = exp(-float(x * x + y * y) * 0.35);
    if (open) w *= exp(-abs(dot(s.rgb, vec3(0.33)) - lum) / (0.02 + lum * noise));
    sum += vec4(s.rgb, 1.0) * w;
  }
  gl_FragColor = sum.w > 0.0 ? vec4(sum.rgb / sum.w, 1.0) : vec4(c.rgb, 0.0);
}`;

/** Adds one layer, tinted, to the light in place. */
const ADD = 'uniform sampler2D source; uniform vec3 tint; varying vec2 vUv; void main() { gl_FragColor = vec4(max(texture2D(source, vUv).rgb, 0.0) * tint, 1.0); }';

/** Packs light into four bytes a point (RGB9E5), which any browser can read back. */
const PACK = /* glsl */`
precision highp float;
uniform sampler2D source;
varying vec2 vUv;
void main() {
  vec3 c = clamp(texture2D(source, vUv).rgb, 0.0, 65408.0);
  float top = max(c.r, max(c.g, c.b));
  float e = max(-16.0, floor(log2(max(top, 1e-9)))) + 16.0;
  if (floor(top / exp2(e - 24.0) + 0.5) >= 512.0) e += 1.0;
  uvec3 m = uvec3(floor(c / exp2(e - 24.0) + 0.5));
  uint v = m.r | (m.g << 9u) | (m.b << 18u) | (uint(e) << 27u);
  gl_FragColor = vec4(uvec4(v, v >> 8u, v >> 16u, v >> 24u) & 255u) / 255.0;
}`;

export class RayTracer {
  constructor(renderer) {
    this.renderer = renderer;
    this.able = Boolean(renderer.extensions.has('EXT_color_buffer_float'));
    this.slow = !quality.best && remembered(); // a modest graphics card: fewer points and rays, but always real light
    this.budget = 8000;
    this.frame = 16; // time between two looks at the card
    this.asked = 0;
    this.spent = this.traced = 0;
    this.stale = true;
    this.ready = false;
    this.probes = this.map = this.job = null;
    this.keep = 5; // layouts kept at hand
    this.kept = new Map(); // layout -> its layers by name, most recently used last
    this.sum = this.volume = null; // the light in place
  }

  stash(set) { for (const k of OWN) set[k] = this[k]; }
  wear(set) { for (const k of OWN) this[k] = set[k]; }

  /** Done for now: lets go of the working grids, which the graphics card gets again if they are needed. */
  rest() { for (const g of [this.probes, this.map]) if (g) for (const t of [g.place, g.facing, ...g.sums]) t.dispose(); }

  /** Forgets one storey. */
  drop() {
    this.clearGrid();
    for (const t of [this.volume, this.sum, this.paint, this.shell]) t?.dispose?.();
    this.bvh?.dispose?.();
  }

  get usable() { return this.able; }
  get rays() { return this.slow ? SAMPLES_SLOW : SAMPLES; }
  get fine() { return quality.fine; }
  get points() { return this.slow ? 1.1e5 : this.fine ? 1.1e6 : 2.6e5; } // most points in the light map

  setup() {
    const u = (v) => ({ value: v });
    this.trace = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: TRACE, depthTest: false, depthWrite: false,
      uniforms: {
        bvh: u(new MeshBVHUniformStruct()), paint: u(new FloatVertexAttributeTexture()), place: u(null), facing: u(null), before: u(null), n: u(0),
        windowCount: u(0), follow: u(1), winAt: u(vec4s()), winDir: u(vec4s()), lampCount: u(0), lampAt: u(vec4s()),
        skyLight: u(new THREE.Color()), lampHue: u(Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3(1, 1, 1))), sunTint: u(new THREE.Color()), sunDir: u(new THREE.Vector3(0, 1, 0)), bounce: u(new THREE.Color()),
      },
    });
    this.smooth = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: SMOOTH, depthTest: false, depthWrite: false, uniforms: { source: u(null), place: u(null), facing: u(null), hop: u(1), noise: u(0.2) } });
    this.add = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: ADD, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { source: u(null), tint: u(new THREE.Vector3()) } });
    this.pack = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: PACK, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { source: u(null) } });
    this.quad = new FullScreenQuad(this.trace);
    // Compiled in the background, so the first trace does not freeze the page
    const scene = new THREE.Scene();
    for (const m of [this.trace, this.smooth, this.add, this.pack]) scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m));
    this.renderer.compileAsync(scene, new THREE.OrthographicCamera()).then(() => { this.ready = true; }, () => { this.able = false; });
  }

  /**
   * Collects everything solid and visible into one structure that rays can search. Door leaves are left out, so that
   * the light is worked out once and holds whether doors stand open or closed. Stairwells come last.
   */
  build(root, rooms) {
    const meshes = [];
    let verts = 0;
    let tris = 0;
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.swings) return; // thin bars cast no light worth tracing
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m.transparent || m.userData.lamp) return;
      meshes.push([o, m]);
      verts += o.geometry.attributes.position.count;
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    });
    if (!tris || tris > 1.5e6) return false;
    const moves = ([o]) => { for (let c = o; c; c = c.parent) if (c.name === 'Doors' || c.name === 'WellAbove' || c.name === 'WellBelow') return 1; return 0; };
    meshes.sort((a, b) => moves(a) - moves(b));
    let still = 0;
    const pos = new Float32Array(verts * 3);
    const col = new Float32Array(verts * 3);
    const idx = new Uint32Array(tris * 3);
    let v = 0;
    let k = 0;
    for (const [o, m] of meshes) {
      const p = o.geometry.attributes.position;
      const ix = o.geometry.index;
      const e = o.matrixWorld.elements;
      const c = albedo(m);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), j = (v + i) * 3;
        pos[j] = e[0] * x + e[4] * y + e[8] * z + e[12];
        pos[j + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
        pos[j + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        col[j] = c.r; col[j + 1] = c.g; col[j + 2] = c.b;
      }
      // A wall painted on one side bounces that colour from that side only
      if (Array.isArray(o.material) && ix) for (const q of o.geometry.groups) {
        if (q.materialIndex < 2) continue;
        const own = albedo(o.material[q.materialIndex]);
        for (let i = q.start; i < q.start + q.count; i++) { const j = (v + ix.getX(i)) * 3; col[j] = own.r; col[j + 1] = own.g; col[j + 2] = own.b; }
      }
      const count = ix ? ix.count : p.count;
      if (!moves([o])) still += count;
      for (let i = 0; i < count; i++) idx[k++] = v + (ix ? ix.getX(i) : i);
      v += p.count;
    }
    this.clearGrid();
    this.shape = digest(pos, col, new Float32Array(rooms.flatMap((r) => [r.bounds.minX, r.bounds.minY, r.bounds.maxX, r.bounds.maxY])));
    this.layCharts(meshes, rooms);
    this.fillSolid(pos, idx);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    // The unmoving part doubles as a depth-only shape that hides what stands behind it
    const shell = new THREE.BufferGeometry();
    shell.setAttribute('position', g.attributes.position);
    shell.setIndex(new THREE.BufferAttribute(idx.slice(0, still), 1));
    this.shell = shell;
    this.bvh ??= new MeshBVHUniformStruct();
    this.paint ??= new FloatVertexAttributeTexture();
    this.bvh.updateFrom(new MeshBVH(g, { strategy: CENTER, maxLeafTris: 4, maxDepth: 44 }));
    this.paint.updateFrom(new THREE.BufferAttribute(col, 3));
    return true;
  }

  /**
   * Gives every flat wall, floor and ceiling face its place in the light map. Faces in one plane share
   * one chart, so no seam shows where wall pieces meet.
   */
  layCharts(meshes, rooms) {
    const charts = new Map();
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const turn = new THREE.Matrix3();
    const uses = [];
    for (const [o] of meshes) {
      const leaf = /^(DoorLeaf|ClosetPanel)/.test(o.name || o.parent.name);
      const group = leaf ? 'Walls' : o.parent?.name;
      if (!['Walls', 'Floor', 'Ceiling'].includes(group) || o.name === 'Baseboard') continue;
      const { position, normal } = o.geometry.attributes;
      turn.getNormalMatrix(o.matrixWorld);
      const size = group === 'Walls' ? 4 : position.count; // a box has four corners a side
      for (let f = 0; f < position.count; f += size) {
        n.fromBufferAttribute(normal, f).applyMatrix3(turn).normalize();
        if (group === 'Walls' && Math.abs(n.y) > 0.5) continue;
        const pts = [];
        const mid = new THREE.Vector3();
        for (let i = f; i < f + size; i++) { v.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld); pts.push(v.clone()); mid.addScaledVector(v, 1 / size); }
        if (group === 'Walls' && !leaf && !isIndoors(rooms, mid.x + n.x * 0.12, mid.z + n.z * 0.12)) continue;
        const key = [leaf, ...n.toArray().map((q) => Math.round(q * 200)), Math.round(mid.dot(n) * 200)].join();
        // Two directions within the face, which may slope
        const right = Math.abs(n.y) > 0.5 ? new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize() : new THREE.Vector3(0, 1, 0).cross(n).normalize();
        const up = new THREE.Vector3().crossVectors(n, right);
        if ((Math.abs(n.y) > 0.5 ? up.z : up.y) < 0) up.negate();
        if (!charts.has(key)) charts.set(key, { leaf, n: n.clone(), right, up, at: mid.dot(n), u0: 1e9, u1: -1e9, v0: 1e9, v1: -1e9 });
        const c = charts.get(key);
        const spots = pts.map((q) => [q.dot(c.right), q.dot(c.up)]);
        for (const [a, b] of spots) { c.u0 = Math.min(c.u0, a); c.u1 = Math.max(c.u1, a); c.v0 = Math.min(c.v0, b); c.v1 = Math.max(c.v1, b); }
        uses.push({ g: o.geometry, f, c, spots });
      }
    }
    const list = [...charts.values()].filter((c) => c.u1 - c.u0 > 0.05 && c.v1 - c.v0 > 0.05);
    this.charts = null;
    if (!list.length) return;
    const W = this.fine ? 2048 : 1024;
    const area = list.reduce((a, c) => a + (c.u1 - c.u0) * (c.v1 - c.v0), 0);
    let gap = Math.max(this.slow ? 0.05 : this.fine ? 0.02 : 0.04, Math.sqrt(area / this.points), ...list.map((c) => (c.u1 - c.u0) / (W - 2)));
    // Doors go last, so that opening one leaves the places of the walls as they were
    list.sort((a, b) => a.leaf - b.leaf || Math.round(((b.v1 - b.v0) - (a.v1 - a.v0)) * 1e3));
    let H;
    for (;;) {
      let x = 0, y = 0, row = 0;
      for (const c of list) {
        c.w = Math.min(W, Math.max(2, Math.ceil((c.u1 - c.u0) / gap - 1e-3) + 1));
        c.h = Math.max(2, Math.ceil((c.v1 - c.v0) / gap - 1e-3) + 1);
        if (x + c.w > W) { x = 0; y += row; row = 0; }
        c.x = x; c.y = y; x += c.w; row = Math.max(row, c.h);
      }
      H = y + row;
      if (H <= W) break;
      gap *= 1.15;
    }
    const ready = new Set();
    for (const { g, f, c, spots } of uses) {
      if (!ready.has(g)) { g.setAttribute('lm', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3)); ready.add(g); }
      if (!c.w) continue;
      spots.forEach(([a, b], i) => g.attributes.lm.setXYZ(f + i, (c.x + 0.5 + ((a - c.u0) / (c.u1 - c.u0)) * (c.w - 1)) / W, (c.y + 0.5 + ((b - c.v0) / (c.v1 - c.v0)) * (c.h - 1)) / H, 1));
    }
    this.charts = { list, W, H };
    const places = JSON.stringify([W, H, list.map((c) => [c.x, c.y, c.w, c.h, ...(c.leaf ? [] : [...c.n.toArray(), c.at, c.u0, c.v0].map((q) => Math.round(q * 100)))])]);
    if (places !== this.places) light.flatOn.value = 0; // the old map does not fit these places
    this.places = places;
  }

  /** Marks which small cells of space hold something, for contact shadows on furniture. */
  fillSolid(pos, idx) {
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.length; i += 3) box.expandByPoint(p.set(pos[i], pos[i + 1], pos[i + 2]));
    box.expandByScalar(0.1);
    const span = box.getSize(new THREE.Vector3());
    const cell = Math.max(this.fine ? 0.05 : 0.075, Math.cbrt((span.x * span.y * span.z) / (this.fine ? 4e6 : 1e6)));
    const [nx, ny, nz] = span.toArray().map((q) => Math.ceil(q / cell));
    const out = new Uint8Array(nx * ny * nz);
    const { x: lx, y: ly, z: lz } = box.min;
    const step = cell * 0.7;
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
      const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
      const e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
      const n1 = Math.ceil(Math.hypot(...e1) / step);
      const n2 = Math.ceil(Math.hypot(...e2) / step);
      for (let i = 0; i <= n1; i++) {
        const u = n1 ? i / n1 : 0;
        const m = Math.ceil(n2 * (1 - u));
        for (let j = 0; j <= m; j++) {
          const w = m ? (j / m) * (1 - u) : 0;
          const x = Math.floor((pos[a] + e1[0] * u + e2[0] * w - lx) / cell);
          const y = Math.floor((pos[a + 1] + e1[1] * u + e2[1] * w - ly) / cell);
          const z = Math.floor((pos[a + 2] + e1[2] * u + e2[2] * w - lz) / cell);
          out[(z * ny + y) * nx + x] = 255;
        }
      }
    }
    const t = new THREE.Data3DTexture(out, nx, ny, nz);
    t.format = THREE.RedFormat;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    light.solid.value?.dispose();
    light.solid.value = t;
    light.solidLow.value.copy(box.min);
    light.solidSpan.value.set(nx * cell, ny * cell, nz * cell);
  }

  /** windows: [{x, y, z, nx, ny, w, h}] with outward normals; lamps: [{x, y, z, power, color}] */
  setLights({ windows, lamps, sky, sun, sunDir, bounce }) {
    const u = this.trace.uniforms;
    u.windowCount.value = Math.min(windows.length, MAX_LIGHTS);
    windows.slice(0, MAX_LIGHTS).forEach((w, i) => {
      u.winAt.value[i].set(w.x, w.y, w.z, w.w / 2);
      u.winDir.value[i].set(-w.nx, -w.ny, w.h / 2, 0);
    });
    u.lampCount.value = Math.min(lamps.length, MAX_LIGHTS);
    lamps.slice(0, MAX_LIGHTS).forEach((l, i) => { u.lampAt.value[i].set(l.x, l.y, l.z, l.power); u.lampHue.value[i].set(...l.color); });
    u.skyLight.value.copy(sky);
    u.sunTint.value.copy(sun);
    u.sunDir.value.copy(sunDir);
    u.bounce.value.copy(bounce);
    u.follow.value = this.fine && !this.slow ? 2 : 1;
  }

  /** Readies a grid of points to trace: where each is, and which way it faces. */
  grid(W, H, place, facing) {
    const data = (a) => { const t = new THREE.DataTexture(a, W, H, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    const target = (type, filter) => new THREE.WebGLRenderTarget(W, H, { type, minFilter: filter, magFilter: filter, depthBuffer: false });
    return { W, H, place: data(place), facing: data(facing), sums: [0, 1].map(() => target(THREE.FloatType, THREE.NearestFilter)), target, n: 0, row: 0, samples: 0 };
  }

  get layers() { return this.kept.get(this.layout); }
  get layout() { return `${VERSION} ${this.slow ? 's' : this.fine ? 'f' : 'c'} ${this.shape}`; }

  /** Lays the points to trace for a new layout, and lets go of the layouts used longest ago. */
  open(rooms, height) {
    this.layProbes(rooms, height);
    if (this.charts) this.layMap();
    const { layout } = this;
    const layers = this.kept.get(layout) || new Map();
    this.kept.delete(layout);
    this.kept.set(layout, layers);
    for (const [k, old] of this.kept) {
      if (this.kept.size <= this.keep) break;
      for (const l of old.values()) l.flat?.dispose();
      this.kept.delete(k);
    }
  }

  /** The next layer worth tracing: the first that is missing, else the first still rough. */
  next(wanted) {
    const list = wanted.slice(0, NAMES);
    return list.find((w) => !this.layers.has(w.name)) || list.find((w) => this.layers.get(w.name).clean < level()) || null;
  }

  /** How much of the wanted light is traced, 0..1. */
  share(wanted) {
    const list = wanted.slice(0, NAMES);
    const passes = level() + 1;
    let now = 0;
    if (this.job) { const all = this.job.stages[0]; now = all ? Math.min(1, (all[0].n + all[0].row / all[0].H) / all[1]) * (all[0] === this.map ? 0.8 : 0.2) + (all[0] === this.map ? 0 : 0.8) : 1; }
    // The sky takes about four times as long as a lamp, and a rough pass a tenth of a clean one
    const cost = (w, k) => (w.lamp ? 1 : 4) * (k ? 1 : 0.1);
    let [done, sum] = [0, 0];
    for (const w of list) for (let k = 0; k < passes; k++) {
      const has = this.layers?.has(w.name) ? this.layers.get(w.name).clean + 1 : 0;
      sum += cost(w, k);
      if (k < has) done += cost(w, k); else if (this.job?.name === w.name && this.job.clean === k) done += cost(w, k) * now;
    }
    return [done, sum];
  }

  start(layer) {
    this.setLights(layer.lights);
    const clean = this.layers.has(layer.name) ? level() : 0;
    const kind = layer.lamp ? 'lamp' : 'base';
    for (const g of [this.map, this.probes]) if (g) g.n = g.row = 0;
    let samples = this.rays[kind].map[clean];
    if (clean === 1 && this.map && this.spent) samples = Math.min(samples, Math.max(this.rays[kind].map[0] + 8, Math.round(((this.traced / this.spent) * SECONDS[kind] * 1000) / (this.map.W * this.map.H))));
    this.job = { name: layer.name, clean, stages: [...(this.map ? [[this.map, samples]] : []), [this.probes, this.rays[kind].probes[clean]]] };
  }

  /** Traces a slice of the layer in hand. True once it is done. */
  advance(pixels) {
    const { stages } = this.job;
    const [grid, goal] = stages[0];
    const u = this.trace.uniforms;
    grid.samples = goal;
    u.bvh.value = this.bvh;
    u.paint.value = this.paint;
    u.place.value = grid.place;
    u.facing.value = grid.facing;
    if (this.traceSome(grid, pixels)) stages.shift();
    return !stages.length;
  }

  layMap() {
    const { list, W, H } = this.charts;
    const place = new Float32Array(W * H * 4);
    const facing = new Float32Array(W * H * 4);
    const p = new THREE.Vector3();
    for (const c of list) for (let j = 0; j < c.h; j++) for (let i = 0; i < c.w; i++) {
      const edge = 0.004;
      const a = Math.max(c.u0 + edge, Math.min(c.u1 - edge, c.u0 + ((c.u1 - c.u0) * i) / (c.w - 1)));
      const b = Math.max(c.v0 + edge, Math.min(c.v1 - edge, c.v0 + ((c.v1 - c.v0) * j) / (c.h - 1)));
      p.copy(c.n).multiplyScalar(c.at).addScaledVector(c.right, a).addScaledVector(c.up, b);
      const o = ((c.y + j) * W + c.x + i) * 4;
      place[o] = p.x; place[o + 1] = p.y; place[o + 2] = p.z; place[o + 3] = 1;
      facing[o] = c.n.x; facing[o + 1] = c.n.y; facing[o + 2] = c.n.z;
    }
    this.map = this.grid(W, H, place, facing);
  }

  /** The map so far, smoothed. */
  smoothMap() {
    const m = this.map;
    if (!m) return null;
    const soft = [0, 1].map(() => m.target(THREE.HalfFloatType, THREE.LinearFilter));
    const u = this.smooth.uniforms;
    u.place.value = m.place;
    u.facing.value = m.facing;
    u.noise.value = 0.06 + 1.6 / Math.sqrt(m.n);
    let from = m.sums[0];
    for (const hop of [1, 2, 4, 8, 16]) {
      u.source.value = from.texture;
      u.hop.value = hop;
      const to = from === soft[0] ? soft[1] : soft[0];
      this.pass(this.smooth, to);
      from = to;
    }
    soft.find((t) => t !== from).dispose();
    // The layer outlives its render target, whose texture goes with it
    from.texture.addEventListener('dispose', () => from.dispose());
    from.texture.image.width = m.W; from.texture.image.height = m.H;
    return from.texture;
  }

  /** Lays probes through the rooms, about 35 cm apart, each looking in six directions. */
  layProbes(rooms, height) {
    const list = [...rooms].sort((a, b) => a.area - b.area).slice(0, MAX_ROOMS).map((r) => {
      const inset = 0.09;
      const low = [r.bounds.minX + inset, inset, r.bounds.minY + inset];
      const span = [r.bounds.maxX - r.bounds.minX, height, r.bounds.maxY - r.bounds.minY].map((v) => Math.max(0.05, v - inset * 2));
      const gap = Math.max(0.35, Math.cbrt((span[0] * span[1] * span[2]) / 9000));
      return { r, low, span, cells: span.map((v) => Math.max(2, Math.round(v / gap) + 1)) };
    });
    let nx = 0;
    for (const q of list) { q.x0 = nx; nx += q.cells[0]; }
    const ny = Math.max(...list.map((q) => q.cells[1]));
    const nz = Math.max(...list.map((q) => q.cells[2]));
    const total = nx * ny * nz * 6;
    const W = Math.min(1024, Math.ceil(Math.sqrt(total)));
    const H = Math.ceil(total / W);
    const place = new Float32Array(W * H * 4);
    const facing = new Float32Array(W * H * 4);
    const good = new Uint8Array(total);
    for (const q of list) for (let z = 0; z < q.cells[2]; z++) for (let y = 0; y < q.cells[1]; y++) for (let x = 0; x < q.cells[0]; x++) {
      const at = [x, y, z].map((c, k) => q.low[k] + (q.span[k] * c) / (q.cells[k] - 1));
      const inRoom = pointInPolygon(at[0], at[2], q.r.poly);
      for (let d = 0; d < 6; d++) {
        const i = (z * ny * 6 + d * ny + y) * nx + q.x0 + x;
        if (!inRoom) continue;
        good[i] = 1;
        place.set([...at, 1], i * 4);
        facing[i * 4 + (d >> 1)] = d & 1 ? -1 : 1;
        facing[i * 4 + 3] = 1;
      }
    }
    this.probes = Object.assign(this.grid(W, H, place, facing), { list, nx, ny, nz, good });
  }

  clearGrid() {
    for (const g of [this.probes, this.map]) if (g) for (const t of [g.place, g.facing, ...g.sums]) t.dispose();
    this.probes = this.map = this.job = null;
  }

  /**
   * Tracing goes out in slices of pixels, and a new slice waits until the graphics card has finished the
   * last one, so it never piles up and freezes the page. Slices grow while they fit in a frame.
   * Returns the size of the next slice, or 0 while the last is still being worked on.
   */
  slice(now) {
    const gl = this.renderer.getContext();
    const since = now - this.asked;
    this.asked = now;
    if (since > 0 && since < 400) this.frame += (since - this.frame) * 0.1;
    if (this.fence) {
      if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED && now - this.sentAt < 4000) return 0;
      gl.deleteSync(this.fence);
      this.fence = null;
      const took = now - this.sentAt;
      this.traced += this.size || this.budget;
      this.spent += took;
      // The card is only looked at once a frame, so a slow frame says nothing about the tracing itself
      if (took < this.frame * 1.6 + 2) this.budget = Math.min(600000, this.budget * 1.5);
      else if (took > Math.max(50, this.frame * 2.6)) this.budget = Math.max(5000, this.budget * 0.6);
      // The fine map would take minutes here: a coarser one still holds every shadow
      if (!this.slow && !quality.best && this.spent > 4000 && this.traced / this.spent < 260) { this.slow = true; remember(); return 0; }
      if (this.spent > 5000) { this.spent /= 2; this.traced /= 2; }
    }
    return this.usable ? this.budget : 0;
  }

  sent(now, size) {
    this.size = size;
    const gl = this.renderer.getContext();
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    this.sentAt = now;
  }

  /** Traces some pixels of `job` ({sums, n, row, samples}); whole samples add up in turn. */
  traceSome(job, pixels) {
    const u = this.trace.uniforms;
    while (pixels > 0 && job.n < job.samples) {
      const { width, height } = job.sums[1];
      const rows = Math.min(height - job.row, Math.max(1, Math.round(pixels / width)));
      u.before.value = job.sums[0].texture;
      u.n.value = job.n;
      this.pass(this.trace, job.sums[1], job.row, rows);
      pixels -= rows * width;
      job.row += rows;
      if (job.row >= height) { job.row = 0; job.n++; job.sums.reverse(); }
    }
    return job.n >= job.samples;
  }

  /** Reads the finished probes back. */
  async read() {
    const b = this.probes;
    const raw = new Float32Array(b.W * b.H * 4);
    await this.renderer.readRenderTargetPixelsAsync(b.sums[0], 0, 0, b.W, b.H, raw);
    return raw;
  }

  /** Finishes the layer of `job` and keeps it. Returns it, or null if the layout changed meanwhile. */
  finish(job, raw) {
    if (this.job !== job) return null;
    const b = this.probes;
    const { nx, ny, nz } = b;
    const out = new Float32Array(nx * ny * 6 * nz * 4);
    for (const q of b.list) {
      const [cx, cy, cz] = q.cells;
      const count = cx * cy * cz;
      const at = (i, d) => { const x = i % cx, y = Math.floor(i / cx) % cy, z = Math.floor(i / (cx * cy)); return (z * ny * 6 + d * ny + y) * nx + q.x0 + x; };
      const value = new Float32Array(count * 18);
      let known = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        let open = 0;
        for (let d = 0; d < 6; d++) open += raw[at(i, d) * 4 + 3] / 6;
        known[i] = b.good[at(i, 0)] && open > 0.7 ? 1 : 0;
        for (let d = 0; d < 6; d++) for (let c = 0; c < 3; c++) value[i * 18 + d * 3 + c] = raw[at(i, d) * 4 + c];
      }
      // Probes inside a wall or a cupboard borrow from their neighbours, a ring at a time
      for (let round = 0; round < 40; round++) {
        const next = known.slice();
        let missing = 0;
        for (let i = 0; i < count; i++) {
          if (known[i]) continue;
          const x = i % cx, y = Math.floor(i / cx) % cy, z = Math.floor(i / (cx * cy));
          const near = [[x > 0, -1], [x < cx - 1, 1], [y > 0, -cx], [y < cy - 1, cx], [z > 0, -cx * cy], [z < cz - 1, cx * cy]].filter(([ok, s]) => ok && known[i + s]);
          if (!near.length) { missing++; continue; }
          for (let k = 0; k < 18; k++) { let sum = 0; for (const [, s] of near) sum += value[(i + s) * 18 + k]; value[i * 18 + k] = sum / near.length; }
          next[i] = 1;
        }
        known = next;
        if (!missing) break;
      }
      for (let i = 0; i < count; i++) for (let d = 0; d < 6; d++) {
        const o = at(i, d) * 4;
        for (let c = 0; c < 3; c++) out[o + c] = Math.min(60, value[i * 18 + d * 3 + c]);
      }
    }
    const layer = { name: job.name, clean: job.clean, probes: out, flat: this.smoothMap() };
    this.layers.get(job.name)?.flat?.dispose();
    this.layers.set(job.name, layer);
    this.job = null;
    return layer;
  }

  /** Adds up layers, [[name, [r, g, b]]], and hands the light to the materials. False while one is missing. */
  mix(recipe) {
    const { layers, probes: b } = this;
    if (!b || !layers || recipe.some(([name]) => !layers.has(name))) return false;
    const { nx, ny, nz } = b;
    const all = new Float32Array(nx * ny * 6 * nz * 4);
    for (const [name, tint] of recipe) {
      const { probes } = layers.get(name);
      for (let i = 0; i < all.length; i += 4) for (let c = 0; c < 3; c++) all[i + c] += probes[i + c] * tint[c];
    }
    const was = this.volume?.image;
    if (!was || was.width !== nx || was.height !== ny * 6 || was.depth !== nz) {
      this.volume?.dispose();
      const t = this.volume = new THREE.Data3DTexture(new Uint16Array(all.length), nx, ny * 6, nz);
      t.format = THREE.RGBAFormat;
      t.type = THREE.HalfFloatType;
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.unpackAlignment = 1;
    }
    const half = THREE.DataUtils.toHalfFloat;
    const { data } = this.volume.image;
    for (let i = 0; i < all.length; i++) data[i] = half(all[i]);
    this.volume.needsUpdate = true;
    light.roomLight.value = this.volume;
    light.roomCount.value = b.list.length;
    b.list.forEach((q, i) => {
      light.roomLow.value[i].set(...q.low, q.x0);
      light.roomSpan.value[i].set(...q.span, 0);
      light.roomCells.value[i].set(...q.cells, 0);
    });
    const m = this.map;
    light.flatOn.value = m ? 1 : 0;
    if (!m) return true;
    if (this.sum?.width !== m.W || this.sum?.height !== m.H) { this.sum?.dispose(); this.sum = m.target(THREE.HalfFloatType, THREE.LinearFilter); }
    const r = this.renderer;
    const { autoClear } = r;
    const colour = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    r.setClearColor(0, 0);
    recipe.forEach(([name, tint], i) => {
      r.autoClear = i === 0;
      this.add.uniforms.source.value = layers.get(name).flat;
      this.add.uniforms.tint.value.set(...tint);
      this.pass(this.add, this.sum);
    });
    r.autoClear = autoClear;
    r.setClearColor(colour, alpha);
    light.flatLight.value = this.sum.texture;
    return true;
  }

  /** Swaps a clean layer's map for a packed one, half the size, and returns the layer as data to store. */
  async freeze(layer) {
    const { flat } = layer;
    const { layout } = this;
    let map = null;
    if (flat) {
      const { width, height } = flat.image;
      const t = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      this.pack.uniforms.source.value = flat;
      this.pass(this.pack, t);
      const bytes = new Uint8Array(width * height * 4);
      await this.renderer.readRenderTargetPixelsAsync(t, 0, 0, width, height, bytes);
      t.dispose();
      map = { data: new Uint32Array(bytes.buffer), width, height };
      if (layer.flat === flat && this.kept.get(layout)?.get(layer.name) === layer) { layer.flat = this.unpack(map); flat.dispose(); }
    }
    return { name: layer.name, probes: layer.probes, map, clean: layer.clean };
  }

  unpack({ data, width, height }) {
    const t = new THREE.DataTexture(data, width, height, THREE.RGBFormat, THREE.UnsignedInt5999Type);
    t.needsUpdate = true;
    return t;
  }

  /** Takes back a layer stored on the device. */
  thaw({ name, probes, map, clean = 1 }) {
    const size = this.probes.nx * this.probes.ny * 6 * this.probes.nz * 4;
    if (this.layers.has(name) || probes?.length !== size || Boolean(map) !== Boolean(this.map) || (map && (map.width !== this.map.W || map.height !== this.map.H))) return;
    this.layers.set(name, { name, clean, probes, flat: map && this.unpack(map) });
  }

  pass(material, target, y = 0, h = target.height) {
    const r = this.renderer;
    target.scissorTest = true;
    target.scissor.set(0, y, target.width, h);
    this.quad.material = material;
    r.setRenderTarget(target);
    this.quad.render(r);
    r.setRenderTarget(null);
  }
}
