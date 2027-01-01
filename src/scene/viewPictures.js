/**
 * Pictures of the real view. Each holds only what was seen through the glass, and hangs on its side of the home at the
 * angle it was seen at. Its edges melt into the surroundings built behind it; it is never stretched round or repeated.
 */
import * as THREE from 'three';
import { getAsset } from '../state/assets.js';

const RAD = Math.PI / 180;
const OUT = { front: [0, 1], right: [1, 0], back: [0, -1], left: [-1, 0] };

// At a fixed distance from the eye, so that what stands nearer, like the balcony, stays in front of it
const vertex = `varying vec3 vDir; uniform float away;
void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * away, 1.0); }`;
const fragment = `varying vec3 vDir;
uniform sampler2D map;
uniform vec2 dir, size;  // the way it looks; its width and height one metre away
uniform float eye, round_, dusk;
void main() {
  vec3 d = normalize(vDir);
  float ahead = dot(d.xz, dir), side = dot(d.xz, vec2(-dir.y, dir.x));
  vec2 q = round_ > 0.5 ? vec2(atan(side, ahead), d.y / max(length(d.xz), 1e-3)) : vec2(side, d.y) / max(ahead, 1e-3);
  if (round_ < 0.5 && ahead < 0.05) discard;
  vec2 p = vec2(0.5 + q.x / size.x, eye - q.y / size.y);
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) discard;
  vec2 e = smoothstep(vec2(0.0), vec2(0.09, 0.12), min(p, 1.0 - p));
  if (round_ > 0.5 && size.x > 6.0) e.x = 1.0;
  vec3 c = texture2D(map, vec2(p.x, 1.0 - p.y)).rgb;
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  c = mix(c, c * vec3(0.10, 0.12, 0.22) + c * smoothstep(0.55, 1.0, l) * vec3(0.10, 0.07, 0.03), dusk);
  gl_FragColor = vec4(c, e.x * e.y);
  #include <colorspace_fragment>
}`;

/** `views`: [{ id, side, horizon?, fov? }]. Returns a group, or null without pictures. */
export function hangViews(views, renderer, away, done = () => {}) {
  const list = (views || []).filter((v) => getAsset(v.id));
  if (!list.length) return null;
  const group = new THREE.Group();
  group.name = 'View pictures';
  const shape = new THREE.SphereGeometry(1, 48, 32);
  list.forEach((v, i) => {
    const m = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { map: { value: null }, dir: { value: new THREE.Vector2(...(OUT[v.side] || OUT.front)) }, size: { value: new THREE.Vector2(1, 1) }, eye: { value: v.horizon ?? 0.45 }, round_: { value: 0 }, dusk: { value: 0 }, away: { value: away } },
    });
    const mesh = new THREE.Mesh(shape, m);
    Object.assign(mesh, { frustumCulled: false, renderOrder: -20 + i, visible: false });
    group.add(mesh);
    const img = new Image();
    img.onload = () => {
      if (group.userData.gone) return;
      const ratio = img.width / img.height;
      const real = v.fov || (ratio > 2.2 ? Math.min(360, 48 * ratio) : ratio >= 1 ? 66 : 50);
      const span = real > 110 ? real : Math.max(real, Math.min(62, real * 1.8)); // a narrow look out fills its windows a little better
      const wide = span > 110 ? span * RAD : 2 * Math.tan((span * RAD) / 2);
      m.uniforms.round_.value = span > 110 ? 1 : 0;
      m.uniforms.size.value.set(wide, wide / ratio);
      const map = new THREE.Texture(img);
      Object.assign(map, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: false, minFilter: THREE.LinearFilter, needsUpdate: true });
      m.uniforms.map.value = map;
      renderer.initTexture(map);
      mesh.visible = true;
      done();
    };
    img.src = getAsset(v.id);
  });
  group.userData.evening = (on) => { for (const q of group.children) q.material.uniforms.dusk.value = on ? 1 : 0; };
  group.userData.drop = () => { group.userData.gone = true; shape.dispose(); for (const q of group.children) { q.material.uniforms.map.value?.dispose(); q.material.dispose(); } };
  return group;
}
