/**
 * Ray-traced light for a view that has stopped moving. From each visible point it follows real rays
 * through the room: daylight from the window panes, lamps with soft shadows, and light bounced off
 * coloured surfaces. Samples add up over about a second, are smoothed along surfaces, and the materials
 * pick the result up through lightShader.js.
 */

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { MeshBVH, MeshBVHUniformStruct, FloatVertexAttributeTexture, BVHShaderGLSL, CENTER } from 'three-mesh-bvh';
import { light } from './lightShader.js';

const SAMPLES = 72;
const MAX_LIGHTS = 8;
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const vec4s = () => Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4());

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
uniform int windowCount, lampCount;
uniform vec4 winAt[${MAX_LIGHTS}]; // centre, half width
uniform vec4 winDir[${MAX_LIGHTS}]; // inward normal (x, z), half height
uniform vec4 lampAt[${MAX_LIGHTS}]; // place, power
uniform vec3 skyLight, lampTint, sunTint, sunDir, bounce;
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
  return lampTint * g * boost;
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec4 at = texelFetch(place, px, 0);
  if (at.w < 0.5) { gl_FragColor = vec4(0.0); return; }
  seed = uint(px.x) * 1973u + uint(px.y) * 9277u + 26699u;
  vec3 nn = normalize(texelFetch(facing, px, 0).xyz), p = at.xyz + nn * 0.004;
  vec3 e = direct(p, nn, spread(vec2(0.7548777, 0.5698403)), fract(rnd() + n * 0.6180340));
  // One bounce, followed; the later ones, estimated
  vec2 u = spread(vec2(0.8191725, 0.6710436));
  float r = sqrt(u.x), a = 6.2831853 * u.y;
  vec3 t = normalize(abs(nn.y) < 0.9 ? cross(nn, vec3(0, 1, 0)) : cross(nn, vec3(1, 0, 0))), b = cross(nn, t);
  vec3 dir = normalize(t * r * cos(a) + b * r * sin(a) + nn * sqrt(max(0.0, 1.0 - u.x)));
  uvec4 f; vec3 fn, bc; float side, d = 0.0;
  if (bvhIntersectFirstHit(bvh, p, dir, f, fn, bc, side, d)) {
    vec3 q = p + dir * d + fn * 0.004;
    vec3 got = direct(q, fn, spread(vec2(0.8566749, 0.7338919)), fract(rnd() + n * 0.4142136)) + bounce;
    float s = dot(fn, sunDir);
    if (s > 0.0 && dot(sunTint, vec3(1.0)) > 0.01 && clear(q, sunDir, 60.0)) got += sunTint * s;
    e += min(got, vec3(9.0)) * texelFetch1D(paint, f.x).rgb;
  }
  vec3 old = texelFetch(before, px, 0).rgb;
  gl_FragColor = vec4(mix(old, e, 1.0 / (n + 1.0)), 1.0);
}`;

const SMOOTH = /* glsl */`
precision highp float;
uniform sampler2D source, place, facing;
uniform int hop;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy), top = textureSize(source, 0) - 1;
  vec4 at = texelFetch(place, px, 0);
  vec3 c = texelFetch(source, px, 0).rgb, nn = texelFetch(facing, px, 0).xyz;
  if (at.w < 0.5) { gl_FragColor = vec4(c, 1.0); return; }
  float lum = dot(c, vec3(0.33)); vec4 sum = vec4(0.0);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    ivec2 q = clamp(px + ivec2(x, y) * hop, ivec2(0), top);
    vec4 g = texelFetch(place, q, 0);
    if (g.w < 0.5) continue;
    vec3 s = texelFetch(source, q, 0).rgb;
    float w = exp(-float(x * x + y * y) * 0.35 - abs(dot(g.xyz - at.xyz, nn)) * 60.0 - abs(dot(s, vec3(0.33)) - lum) / (0.06 + lum * 0.45));
    w *= pow(max(dot(nn, texelFetch(facing, q, 0).xyz), 0.0), 24.0);
    sum += vec4(s, 1.0) * w;
  }
  gl_FragColor = vec4(sum.w > 0.0 ? sum.rgb / sum.w : c, 1.0);
}`;

export class RayTracer {
  constructor(renderer) {
    this.renderer = renderer;
    this.usable = renderer.extensions.has('EXT_color_buffer_float');
    this.n = 0;
    this.strips = 1;
    this.strip = 0;
    this.stale = true;
    this.ready = false;
    this.last = 0;
  }

  setup() {
    const target = (type, count = 1) => new THREE.WebGLRenderTarget(4, 4, { type, count, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: count > 1, generateMipmaps: false });
    this.view = target(THREE.FloatType, 2);
    this.sums = [target(THREE.FloatType), target(THREE.FloatType)];
    this.soft = [target(THREE.HalfFloatType), target(THREE.HalfFloatType)];
    this.bvh = new MeshBVHUniformStruct();
    this.paint = new FloatVertexAttributeTexture();
    this.shape = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
      vertexShader: 'out vec3 vAt; out vec3 vN; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAt = w.xyz; vN = transpose(inverse(mat3(modelMatrix))) * normal; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'precision highp float; layout(location = 0) out vec4 a; layout(location = 1) out vec4 b; in vec3 vAt; in vec3 vN; void main() { a = vec4(vAt, 1.0); b = vec4(normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0), 1.0); }',
    });
    const u = (v) => ({ value: v });
    this.trace = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: TRACE, depthTest: false, depthWrite: false,
      uniforms: {
        bvh: u(this.bvh), paint: u(this.paint), place: u(this.view.textures[0]), facing: u(this.view.textures[1]), before: u(null), n: u(0),
        windowCount: u(0), winAt: u(vec4s()), winDir: u(vec4s()), lampCount: u(0), lampAt: u(vec4s()),
        skyLight: u(new THREE.Color()), lampTint: u(new THREE.Color()), sunTint: u(new THREE.Color()), sunDir: u(new THREE.Vector3(0, 1, 0)), bounce: u(new THREE.Color()),
      },
    });
    this.smooth = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: SMOOTH, depthTest: false, depthWrite: false, uniforms: { source: u(null), place: u(this.view.textures[0]), facing: u(this.view.textures[1]), hop: u(1) } });
    this.quad = new FullScreenQuad(this.trace);
    // Compiled in the background, so the first trace does not freeze the page
    const scene = new THREE.Scene();
    for (const m of [this.trace, this.smooth]) scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m));
    this.renderer.compileAsync(scene, new THREE.OrthographicCamera()).then(() => { this.ready = true; }, () => { this.usable = false; });
  }

  /** Collects everything solid and visible into one structure that rays can search. */
  build(root) {
    const meshes = [];
    let verts = 0;
    let tris = 0;
    root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      if (!o.isMesh) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m.transparent || m.userData.lamp) return;
      meshes.push([o, m]);
      verts += o.geometry.attributes.position.count;
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    });
    if (!tris || tris > 1.5e6) return false;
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
      const count = ix ? ix.count : p.count;
      for (let i = 0; i < count; i++) idx[k++] = v + (ix ? ix.getX(i) : i);
      v += p.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.bvh.updateFrom(new MeshBVH(g, { strategy: CENTER, maxLeafTris: 4, maxDepth: 44 }));
    this.paint.updateFrom(new THREE.BufferAttribute(col, 3));
    return true;
  }

  /** windows: [{x, y, z, nx, ny, w, h}] with outward normals; lamps: [{x, y, z, power}] */
  setLights({ windows, lamps, sky, lamp, sun, sunDir, bounce }) {
    const u = this.trace.uniforms;
    u.windowCount.value = Math.min(windows.length, MAX_LIGHTS);
    windows.slice(0, MAX_LIGHTS).forEach((w, i) => {
      u.winAt.value[i].set(w.x, w.y, w.z, w.w / 2);
      u.winDir.value[i].set(-w.nx, -w.ny, w.h / 2, 0);
    });
    u.lampCount.value = Math.min(lamps.length, MAX_LIGHTS);
    lamps.slice(0, MAX_LIGHTS).forEach((l, i) => u.lampAt.value[i].set(l.x, l.y, l.z, l.power));
    u.skyLight.value.copy(sky);
    u.lampTint.value.copy(lamp);
    u.sunTint.value.copy(sun);
    u.sunDir.value.copy(sunDir);
    u.bounce.value.copy(bounce);
  }

  /** Records what each pixel sees, and starts counting samples again. */
  begin(scene, camera, w, h) {
    const k = Math.min(1, 640 / w);
    const [W, H] = [Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k))];
    for (const t of [this.view, ...this.sums, ...this.soft]) t.setSize(W, H);
    const r = this.renderer;
    const hidden = [];
    scene.traverseVisible((o) => { if (o.isMesh && (Array.isArray(o.material) ? o.material[0] : o.material).transparent) hidden.push(o); });
    for (const o of hidden) o.visible = false;
    const back = scene.background;
    scene.background = null;
    scene.overrideMaterial = this.shape;
    const [color, alpha] = [r.getClearColor(new THREE.Color()), r.getClearAlpha()];
    r.setClearColor(0, 0);
    r.setRenderTarget(this.view);
    r.clear();
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.setClearColor(color, alpha);
    scene.overrideMaterial = null;
    scene.background = back;
    for (const o of hidden) o.visible = true;
    this.matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.n = 0;
    this.strip = 0;
    this.last = 0;
  }

  /** Adds samples for one frame, fewer rows at a time on slow machines. Returns true when finished. */
  step(now) {
    if (this.last) {
      const gap = now - this.last;
      if (gap > 45 && gap < 2000 && this.strips < 12) this.strips = Math.min(12, this.strips * 2);
      else if (gap < 18 && this.strips > 1 && this.strip === 0) this.strips--;
    }
    this.last = now;
    const [src, dst] = this.sums;
    const u = this.trace.uniforms;
    u.before.value = src.texture;
    u.n.value = this.n;
    const h = dst.height;
    const y0 = Math.floor((h * this.strip) / this.strips);
    const y1 = Math.floor((h * (this.strip + 1)) / this.strips);
    this.pass(this.trace, dst, y0, Math.max(1, y1 - y0));
    if (++this.strip >= this.strips) { this.strip = 0; this.n++; this.sums.reverse(); }
    return this.n >= SAMPLES;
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

  /** Smooths the samples so far and hands them to the materials. */
  publish() {
    let from = this.sums[0];
    for (const hop of [1, 2, 4]) {
      const to = from === this.soft[0] ? this.soft[1] : this.soft[0];
      this.smooth.uniforms.source.value = from.texture;
      this.smooth.uniforms.hop.value = hop;
      this.pass(this.smooth, to);
      from = to;
    }
    light.rtLight.value = from.texture;
    light.rtPlace.value = this.view.textures[0];
    light.rtView.value.copy(this.matrix);
  }
}
