/** Pictures of the real view, hung around the home at no distance that can be walked: each on its side of the plan, or all around. */
import * as THREE from 'three';
import { getAsset } from '../state/assets.js';

const RAD = Math.PI / 180;
const TURN = { front: 0, right: 90 * RAD, back: 180 * RAD, left: -90 * RAD };
const STORED = { front: 'left', right: 'front', back: 'right', left: 'back' }; // the side to the right of each, seen from inside

const vertex = `varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`;
const fragment = `varying vec3 vDir;
uniform sampler2D map, soft;
uniform vec4 crop;      // the part that is used, from the left top corner
uniform float turn, span, tall, eye, around, dusk;
uniform vec2 reach;     // how far it goes to its left and right
const float PI = 3.14159265;
vec3 at(sampler2D t, vec2 p) { p.x = abs(mod(p.x + 1.0, 2.0) - 1.0); p.y = clamp(p.y, 0.0, 1.0); return texture2D(t, vec2(mix(crop.x, crop.z, p.x), 1.0 - mix(crop.y, crop.w, p.y))).rgb; }
void main() {
  vec3 d = normalize(vDir);
  float side = mod(turn - atan(d.x, d.z) + PI, 2.0 * PI) - PI; // to the right of the middle, seen from inside
  float el = asin(clamp(d.y, -1.0, 1.0));
  vec2 p = vec2(0.5 + side / span, eye - el / tall);
  vec3 c = at(map, p);
  // Past its top and bottom the picture runs on as soft colour: down to your feet, and up into the sky
  float off = max(smoothstep(0.06, 0.0, p.y), smoothstep(0.94, 1.0, p.y));
  if (off > 0.0) c = mix(c, at(soft, vec2(p.x, clamp(p.y, 0.04, 0.96))), off);
  float a = 1.0 - smoothstep(0.0, 26.0 * PI / 180.0, -p.y * tall);
  if (around < 0.5) a *= smoothstep(-reach.x - 0.05, -reach.x + 0.05, side) * (1.0 - smoothstep(reach.y - 0.05, reach.y + 0.05, side));
  if (a < 0.003) discard;
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  c = mix(c, c * vec3(0.10, 0.12, 0.22) + c * smoothstep(0.55, 1.0, l) * vec3(0.10, 0.07, 0.03), dusk);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}`;

/** `views`: [{ id, side, crop?, horizon?, fov? }]. Returns a group, or null without pictures. */
export function hangViews(views, renderer, done = () => {}) {
  const list = (views || []).filter((v) => getAsset(v.id));
  if (!list.length) return null;
  const group = new THREE.Group();
  group.name = 'View pictures';
  const shape = new THREE.SphereGeometry(10, 48, 32);
  const taken = new Set(list.map((v) => v.side));
  const order = [...list].sort((a, b) => (a.side !== 'all') - (b.side !== 'all'));
  order.forEach((v, i) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { map: { value: null }, soft: { value: null }, crop: { value: new THREE.Vector4(...(v.crop || [0, 0, 1, 1])) }, turn: { value: TURN[v.side] || 0 }, span: { value: 1 }, tall: { value: 1 }, eye: { value: 0.5 }, around: { value: v.side === 'all' ? 1 : 0 }, dusk: { value: 0 }, reach: { value: new THREE.Vector2() } },
    });
    const mesh = new THREE.Mesh(shape, m);
    Object.assign(mesh, { frustumCulled: false, renderOrder: -20 + i, visible: false });
    group.add(mesh);
    const img = new Image();
    img.onload = () => {
      if (group.userData.gone) return;
      const u = m.uniforms;
      const [x0, y0, x1, y1] = v.crop || [0, 0, 1, 1];
      const shapeOf = (img.width * (x1 - x0)) / (img.height * (y1 - y0));
      // A phone's main camera sees some 65 degrees along the long side of its picture
      const full = v.fov ? v.fov * RAD : Math.min(360, img.width / img.height > 2.2 ? 48 * (img.width / img.height) : img.width >= img.height ? 66 : 50) * RAD;
      let span = Math.min(2 * Math.PI, full * (x1 - x0));
      if (v.side === 'all' || list.length === 1) { // as often around as it fits, every other one turned, so that no edge shows
        const n = (2 * Math.PI) / span;
        span = (2 * Math.PI) / (n < 1.3 ? 1 : Math.max(2, Math.round(n / 2) * 2));
      }
      u.span.value = span;
      u.tall.value = span / shapeOf;
      u.eye.value = ((v.horizon ?? 0.45) - y0) / (y1 - y0);
      // Without a picture on the next side this one runs on, turned over at its edge
      const beyond = STORED[STORED[v.side]];
      const half = (near) => (taken.has(near) ? 45 * RAD : taken.has('all') ? Math.max(45 * RAD, span / 2) : taken.has(beyond) ? Math.PI / 2 : Math.PI + 0.1);
      u.reach.value.set(half(Object.keys(STORED).find((k) => STORED[k] === v.side)), half(STORED[v.side]));
      const map = new THREE.Texture(img);
      Object.assign(map, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter, needsUpdate: true });
      const c = document.createElement('canvas');
      c.width = 24; c.height = 16;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, 24, 16);
      const soft = new THREE.CanvasTexture(c);
      Object.assign(soft, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter });
      u.map.value = map;
      u.soft.value = soft;
      renderer.initTexture(map);
      mesh.visible = true;
      done();
    };
    img.src = getAsset(v.id);
  });
  group.userData.evening = (on) => { for (const q of group.children) q.material.uniforms.dusk.value = on ? 1 : 0; };
  group.userData.drop = () => { group.userData.gone = true; shape.dispose(); for (const q of group.children) { q.material.uniforms.map.value?.dispose(); q.material.uniforms.soft.value?.dispose(); q.material.dispose(); } };
  return group;
}
