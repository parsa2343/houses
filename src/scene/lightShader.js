/**
 * Adds two things to every standard material: the ray-traced light of rayTracer.js, looked up by the
 * position it was traced for, and shafts of sunlight measured exactly through each window pane.
 */

import * as THREE from 'three';

export const MAX_PANES = 12;
const zeros = () => Array.from({ length: MAX_PANES }, () => new THREE.Vector4());

export const light = {
  rtMix: { value: 0 },
  rtLight: { value: null },
  rtPlace: { value: null },
  rtView: { value: new THREE.Matrix4() },
  paneCount: { value: 0 },
  paneAt: { value: zeros() }, // centre, half width
  paneDir: { value: zeros() }, // along the wall (x, z), half height, 1 / (travel into the room)
  paneIn: { value: zeros() }, // inward normal (x, z)
  paneRoom: { value: zeros() }, // room bounds: min x, min z, max x, max z
  beamDir: { value: new THREE.Vector3(0, -1, 0) },
  beamTint: { value: new THREE.Color(1, 0.86, 0.66) },
};

const BEAMS = /* glsl */`
uniform int paneCount;
uniform vec4 paneAt[${MAX_PANES}];
uniform vec4 paneDir[${MAX_PANES}];
uniform vec4 paneIn[${MAX_PANES}];
uniform vec4 paneRoom[${MAX_PANES}];
uniform vec3 beamDir;
uniform vec3 beamTint;
float dustHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 9137.31); }
float dust(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(dustHash(i), dustHash(i + vec2(1, 0)), f.x), mix(dustHash(i + vec2(0, 1)), dustHash(i + 1.0), f.x), f.y); }
vec2 slab(float o, float d, float lo, float hi) {
  float k = abs(d) < 1e-5 ? 1e5 : 1.0 / d;
  vec2 t = (vec2(lo, hi) - o) * k;
  return vec2(min(t.x, t.y), max(t.x, t.y));
}
vec3 sunShafts(vec3 eye, vec3 target) {
  vec3 ray = target - eye;
  float far = length(ray), sum = 0.0;
  ray /= max(far, 1e-4);
  for (int i = 0; i < paneCount; i++) {
    vec3 o = eye - paneAt[i].xyz;
    float k = paneDir[i].w, halfW = paneAt[i].w, halfH = paneDir[i].z;
    // Slide points back along the sunlight onto the pane: a, b are places on the glass, s the way travelled
    float s0 = dot(o.xz, paneIn[i].xy) * k, s1 = dot(ray.xz, paneIn[i].xy) * k;
    float a0 = dot(o.xz - beamDir.xz * s0, paneDir[i].xy), a1 = dot(ray.xz - beamDir.xz * s1, paneDir[i].xy);
    float b0 = o.y - beamDir.y * s0, b1 = ray.y - beamDir.y * s1;
    vec2 t = vec2(0.0, far);
    vec2 q = slab(a0, a1, -halfW, halfW); t = vec2(max(t.x, q.x), min(t.y, q.y));
    q = slab(b0, b1, -halfH, halfH); t = vec2(max(t.x, q.x), min(t.y, q.y));
    q = slab(s0, s1, 0.0, 30.0); t = vec2(max(t.x, q.x), min(t.y, q.y));
    q = slab(eye.x, ray.x, paneRoom[i].x, paneRoom[i].z); t = vec2(max(t.x, q.x), min(t.y, q.y));
    q = slab(eye.z, ray.z, paneRoom[i].y, paneRoom[i].w); t = vec2(max(t.x, q.x), min(t.y, q.y));
    if (t.y <= t.x) continue;
    float g = 0.0;
    for (int j = 0; j < 4; j++) {
      float m = mix(t.x, t.y, (float(j) + 0.5) / 4.0);
      vec2 p = vec2(a0 + a1 * m, b0 + b1 * m);
      vec2 e = smoothstep(vec2(0.0), vec2(0.09), vec2(halfW, halfH) - abs(p));
      float streak = 0.45 + 0.75 * dust(p * vec2(9.0, 7.0) + float(i) * 7.0) + 0.35 * dust(p * 27.0);
      g += e.x * e.y * streak * exp(-(s0 + s1 * m) * 0.13);
    }
    sum += g * 0.25 * (t.y - t.x);
  }
  float glare = 0.5 + 1.9 * pow(max(dot(ray, -beamDir), 0.0), 3.0);
  return beamTint * (1.0 - exp(-sum * 0.36 * glare));
}
`;

const TRACED = /* glsl */`
uniform float rtMix;
uniform sampler2D rtLight;
uniform sampler2D rtPlace;
uniform mat4 rtView;
vec4 tracedLight(vec3 at, vec3 n) {
  vec4 c = rtView * vec4(at, 1.0);
  if (c.w <= 0.0) return vec4(0.0);
  vec2 size = vec2(textureSize(rtPlace, 0)), p = (c.xy / c.w * 0.5 + 0.5) * size - 0.5, i = floor(p);
  if (any(lessThan(p, vec2(-1.0))) || any(greaterThan(p, size))) return vec4(0.0);
  vec4 sum = vec4(0.0);
  for (int y = -1; y < 3; y++) for (int x = -1; x < 3; x++) {
    ivec2 q = clamp(ivec2(i) + ivec2(x, y), ivec2(0), ivec2(size) - 1);
    vec4 g = texelFetch(rtPlace, q, 0);
    if (g.w < 0.5) continue;
    vec2 d = (vec2(i) + vec2(x, y) - p) * 0.62;
    vec3 v = g.xyz - at;
    float w = exp(-dot(d, d) * 2.0) * exp(-abs(dot(v, n)) * 55.0 - dot(v, v) * 6.0);
    sum += vec4(texelFetch(rtLight, q, 0).rgb, 1.0) * w;
  }
  return sum.w < 0.004 ? vec4(0.0) : vec4(sum.rgb / sum.w, 1.0);
}
`;

const WHERE = 'vec3 atWorld = cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition;';

function patch(shader) {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) return;
  Object.assign(shader.uniforms, light);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${BEAMS}\n${TRACED}`)
    .replace('#include <lights_fragment_end>', /* glsl */`
      ${WHERE}
      if (rtMix > 0.0) {
        vec4 traced = tracedLight(atWorld, transpose(mat3(viewMatrix)) * nonPerturbedNormal);
        float k = rtMix * traced.w;
        #if defined(RE_IndirectDiffuse)
          irradiance = mix(irradiance, traced.rgb, k);
          iblIrradiance *= 1.0 - k;
        #endif
        #if defined(RE_IndirectSpecular)
          // Reflections fade where little light arrives, such as under a sofa
          radiance *= mix(1.0, clamp(dot(traced.rgb, vec3(0.4)), 0.1, 1.25), k);
        #endif
      }
      #include <lights_fragment_end>`)
    .replace('#include <opaque_fragment>', 'if (paneCount > 0) outgoingLight += sunShafts(cameraPosition, atWorld);\n#include <opaque_fragment>');
}

/** Every standard and physical material, imported 3D files included. */
export const installLightShader = () => { THREE.MeshStandardMaterial.prototype.onBeforeCompile = patch; };

/** Window glass is unlit; it only shows the shafts between you and the pane. */
export function shaftsOnGlass(material) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${BEAMS}`)
      .replace('#include <opaque_fragment>', `if (paneCount > 0) {
        vec3 glow = sunShafts(cameraPosition, vAt);
        float a = clamp(diffuseColor.a + max(glow.r, glow.b), 0.001, 1.0);
        outgoingLight = (outgoingLight * diffuseColor.a + glow) / a;
        diffuseColor.a = a;
      }
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'glass-shafts';
  return material;
}
