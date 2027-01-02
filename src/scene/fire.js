/** A living fire: flames drawn from moving noise on a few sheets one behind the other, over a bed of glowing coals. */
import * as THREE from 'three';

export const fireTime = { value: 2.4 };

const NOISE = /* glsl */`
uniform float time;
varying vec2 vUv;
varying vec3 vAt;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.0; a *= 0.5; } return s / 0.9375; }
`;

const FLAMES = /* glsl */`
void main() {
  // Each sheet has its own fire, told apart by where it stands
  float own = sheet * 7.0;
  float x = vUv.x, y = vUv.y, t = time * (1.0 + 0.07 * sheet);
  float ends = smoothstep(0.0, 0.16, x) * smoothstep(1.0, 0.84, x);
  // Tongues wander slowly along the logs and lick up at their own pace
  float tongue = vn(vec2(x * 7.0 + own, t * 0.55)) * 0.65 + vn(vec2(x * 15.0 - own, t * 1.1)) * 0.35;
  float high = ends * (0.16 + 0.95 * smoothstep(0.22, 0.85, tongue)) * (0.9 + 0.1 * sin(t * 5.3 + own));
  float sway = (fbm(vec2(x * 3.0 + own, y * 2.4 - t * 1.5)) - 0.5) * 0.30 * y;
  float lick = fbm(vec2((x + sway) * 11.0 + own, y * 3.4 - t * 2.3));
  float body = high - y * (1.02 + 0.25 * lick) + (lick - 0.5) * 0.55 * (0.25 + y);
  float a = smoothstep(0.0, 0.16, body);
  float core = smoothstep(0.10, 0.52, body) * (1.0 - 0.45 * y);
  float hollow = 1.0 - 0.45 * smoothstep(0.10, 0.0, y) * (1.0 - core); // clear, bluish root of the flame
  vec3 c = mix(vec3(0.80, 0.07, 0.004), vec3(1.0, 0.26, 0.018), smoothstep(0.0, 0.5, a));
  c = mix(c, vec3(1.0, 0.50, 0.09), smoothstep(0.20, 0.80, core));
  c = mix(c, vec3(1.0, 0.80, 0.40), smoothstep(0.72, 1.0, core));
  // A few sparks on their way up
  vec2 g = vec2(x * 26.0 + own, y * 9.0 - t * 1.9), id = floor(g);
  float spark = step(0.972, h(id)) * smoothstep(0.16, 0.0, length(fract(g) - 0.5 - 0.25 * vec2(sin(t * 3.0 + id.y), 0.0))) * ends * smoothstep(1.0, 0.35, y);
  gl_FragColor = vec4(c * a * hollow * 1.7 * strength + vec3(1.0, 0.5, 0.14) * spark, a * 0.72);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const COALS = /* glsl */`
void main() {
  vec2 p = vAt.xz * 46.0 + vAt.y * 31.0;
  float a = 9.0, b = 9.0; vec2 i = floor(p), f = fract(p);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y); float d = length(o + vec2(h(i + o), h(i + o + 31.0)) - f); if (d < a) { b = a; a = d; } else b = min(b, d); }
  float crack = 1.0 - smoothstep(0.02, 0.30, b - a), beat = 0.55 + 0.45 * vn(vAt.xz * 14.0 + vec2(time * 0.5, -time * 0.35));
  float ash = vn(p * 1.7 + 9.0);
  vec3 c = mix(vec3(0.020, 0.016, 0.014), vec3(0.17, 0.15, 0.14), ash * ash * 0.6);
  c += mix(vec3(0.9, 0.10, 0.01), vec3(1.0, 0.46, 0.10), crack) * (0.16 + 1.25 * crack) * beat * smoothstep(0.25, 0.75, vn(p * 0.35 + 3.0) + 0.18);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function fireMaterial(kind) {
  const m = new THREE.ShaderMaterial({
    uniforms: { time: fireTime, strength: { value: 1 } },
    vertexShader: `varying vec2 vUv; varying vec3 vAt; varying float sheet;
void main() { sheet = floor(uv.x * 0.5 + 0.001); vUv = vec2(uv.x - sheet * 2.0, uv.y); vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float strength; varying float sheet;\n${NOISE}${kind === 'fire' ? FLAMES : COALS}`,
    ...(kind === 'fire' ? { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } : {}),
  });
  return m;
}
