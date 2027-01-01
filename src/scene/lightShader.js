/**
 * Light for every standard material:
 *  - the ray-traced light of the rooms (rayTracer.js), read from textures: a fine map for walls, floors and
 *    ceilings, probes in the air and a contact-shadow volume for everything else
 *  - sunlight, tested only where it can arrive through a pane, and the shafts it draws in the air
 */

import * as THREE from 'three';

export const MAX_PANES = 12;
export const MAX_ROOMS = 16;
const zeros = (n = MAX_PANES) => Array.from({ length: n }, () => new THREE.Vector4());

export const SHEETS = 3;
const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
blank.needsUpdate = true;

export const light = {
  sunGate: { value: 0 }, // 1 when the panes below are the only way in for the sun
  roomMix: { value: 0 },
  roomCount: { value: 0 },
  roomLight: { value: null },
  roomLow: { value: zeros(MAX_ROOMS) }, // lowest probe, first texel along x
  roomSpan: { value: zeros(MAX_ROOMS) }, // distance from first to last probe
  roomCells: { value: zeros(MAX_ROOMS) }, // probes along x, y, z
  flatOn: { value: 0 },
  flatLight: { value: null },
  solid: { value: null }, // where things are, for contact shadows
  solidLow: { value: new THREE.Vector3() },
  solidSpan: { value: new THREE.Vector3(1, 1, 1) },
  paneCount: { value: 0 },
  beamOn: { value: 0 },
  paneAt: { value: zeros() }, // centre, half width
  paneDir: { value: zeros() }, // along the wall (x, z), half height, 1 / (travel into the room)
  paneIn: { value: zeros() }, // inward normal (x, z)
  paneRoom: { value: zeros() }, // room bounds: min x, min z, max x, max z
  beamDir: { value: new THREE.Vector3(0, -1, 0) },
  beamTint: { value: new THREE.Color(1, 0.86, 0.66) },
  // The room in the reflections: where its photograph was taken (w: 1 when there is one), and its walls
  shotAt: { value: new THREE.Vector4() },
  shotLow: { value: new THREE.Vector3() },
  shotHigh: { value: new THREE.Vector3() },
  // True reflections (reflections.js): planes as normal and distance, and what is seen in them
  sheetCount: { value: 0 },
  sheetPlane: { value: zeros(SHEETS) },
  ...Object.fromEntries(Array.from({ length: SHEETS }, (_, i) => [[`sheet${i}`, { value: blank }], [`sheetTurn${i}`, { value: new THREE.Matrix4() }]]).flat()),
};
Object.defineProperty(light, 'noSheet', { value: blank });

/** The light of one storey, put in place of another's just before that storey is drawn. */
const SHARED = new Set(['beamDir', 'beamTint', 'shotAt', 'shotLow', 'shotHigh', 'sheetCount', 'sheetPlane', ...Array.from({ length: SHEETS }, (_, i) => [`sheet${i}`, `sheetTurn${i}`]).flat()]);
const KEYS = Object.keys(light).filter((k) => !SHARED.has(k));
export const lightSet = () => Object.fromEntries(KEYS.map((k) => { const { value: v } = light[k]; return [k, Array.isArray(v) ? v.map(() => new THREE.Vector4()) : v?.isVector3 ? new THREE.Vector3(1, 1, 1) : typeof v === 'number' ? 0 : null]; }));
export const stashLight = (set) => { for (const k of KEYS) set[k] = light[k].value; };
export const wearLight = (set) => { for (const k of KEYS) light[k].value = set[k]; };

const BEAMS = /* glsl */`
uniform int paneCount;
uniform float beamOn;
uniform vec4 paneAt[${MAX_PANES}];
uniform vec4 paneDir[${MAX_PANES}];
uniform vec4 paneIn[${MAX_PANES}]; // z: half width of a middle bar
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
      if (paneIn[i].z > 0.0) e.x *= smoothstep(0.0, 0.07, abs(p.x) - paneIn[i].z);
      float streak = 0.45 + 0.75 * dust(p * vec2(9.0, 7.0) + float(i) * 7.0) + 0.35 * dust(p * 27.0);
      g += e.x * e.y * streak * exp(-(s0 + s1 * m) * 0.13);
    }
    sum += g * 0.25 * (t.y - t.x);
  }
  float glare = 0.5 + 1.9 * pow(max(dot(ray, -beamDir), 0.0), 3.0);
  return beamTint * (1.0 - exp(-sum * 0.36 * glare));
}
`;

const MIRRORS = /* glsl */`
uniform int sheetCount;
uniform vec4 sheetPlane[${SHEETS}];
${Array.from({ length: SHEETS }, (_, i) => `uniform sampler2D sheet${i}; uniform mat4 sheetTurn${i};`).join('\n')}
// A rough surface gathers a wider patch of what it faces; several reads keep that smooth
vec3 readSheet(sampler2D t, vec4 q, vec2 lean, float rough) {
  vec2 p = q.xy / q.w + lean, size = vec2(textureSize(t, 0));
  float lod = clamp(rough * 9.0 - 0.7, 0.0, 5.5);
  if (lod < 0.3) return textureLod(t, p, 0.0).rgb;
  vec2 o = exp2(lod) * 0.75 / size;
  float l = max(lod - 0.7, 0.0);
  vec3 c = textureLod(t, p, l).rgb * 2.0;
  c += textureLod(t, p + o * vec2(1, 0.4), l).rgb + textureLod(t, p + o * vec2(-0.4, 1), l).rgb + textureLod(t, p - o * vec2(1, 0.4), l).rgb + textureLod(t, p - o * vec2(-0.4, 1), l).rgb;
  c += (textureLod(t, p + o * vec2(0.0, 2.2), l).rgb + textureLod(t, p - o * vec2(0.0, 2.2), l).rgb) * 0.5;
  return c / 7.0;
}
// What a point that lies in one of the planes reflects; a: 1 when it does
vec4 mirrored(vec3 at, vec3 n, float rough) {
  for (int i = 0; i < sheetCount; i++) {
    vec4 s = sheetPlane[i];
    if (abs(dot(at, s.xyz) - s.w) > 0.009 || dot(n, s.xyz) < 0.86) continue;
    vec2 lean = (mat3(viewMatrix) * (n - s.xyz * dot(n, s.xyz))).xy * 0.07;
    ${Array.from({ length: SHEETS }, (_, i) => `if (i == ${i}) return vec4(readSheet(sheet${i}, sheetTurn${i} * vec4(at, 1.0), lean, rough), 1.0);`).join('\n    ')}
  }
  return vec4(0.0);
}
`;

const ROOMS = /* glsl */`
uniform float sunGate;
uniform float roomMix;
uniform int roomCount;
uniform highp sampler3D roomLight;
uniform float flatOn;
uniform sampler2D flatLight;
uniform highp sampler3D solid;
uniform vec3 solidLow, solidSpan;
centroid varying vec3 vLm;
uniform vec4 shotAt;
uniform vec3 shotLow, shotHigh;
// Turns a reflected direction to the place on the walls it really meets, so reflections stand where they should
vec3 lineUp(vec3 at, vec3 d) {
  if (shotAt.w < 0.5) return d;
  vec3 off = max(shotLow - at, at - shotHigh);
  float out_ = max(off.x, max(off.y, off.z));
  if (out_ > 0.3) return d;
  vec3 q = clamp(at, shotLow + 0.01, shotHigh - 0.01), s = sign(d) * max(abs(d), vec3(1e-4));
  vec3 far = (mix(shotLow, shotHigh, step(0.0, s)) - q) / s;
  vec3 hit = q + d * min(far.x, min(far.y, far.z)) - shotAt.xyz;
  return normalize(mix(normalize(hit), d, clamp(out_ / 0.3, 0.0, 1.0)));
}
uniform vec4 roomLow[${MAX_ROOMS}];
uniform vec4 roomSpan[${MAX_ROOMS}];
uniform vec4 roomCells[${MAX_ROOMS}];
// Light arriving at a point from the side it faces, blended between the six directions stored there
vec3 bakedLight(vec3 at, vec3 n, vec3 flatN, out vec3 plain) {
  vec3 p = at + n * 0.12;
  int id = 0; float best = 1e9;
  for (int i = 0; i < roomCount; i++) {
    vec3 q = p - roomLow[i].xyz, o = max(max(-q, q - roomSpan[i].xyz), 0.0);
    float d = o.x + o.y + o.z;
    if (d < best - 0.02) { best = d; id = i; if (d < 0.12) break; }
  }
  vec3 cells = roomCells[id].xyz, c = clamp((p - roomLow[id].xyz) / roomSpan[id].xyz, 0.0, 1.0) * (cells - 1.0) + 0.5;
  vec3 size = vec3(textureSize(roomLight, 0)), w;
  float tall = size.y / 6.0;
  c.x += roomLow[id].w;
  vec3 k = vec3(n.x < 0.0 ? 1.0 : 0.0, n.y < 0.0 ? 3.0 : 2.0, n.z < 0.0 ? 5.0 : 4.0) * tall + c.y;
  vec3 a = texture(roomLight, vec3(c.x, k.x, c.z) / size).rgb, b = texture(roomLight, vec3(c.x, k.y, c.z) / size).rgb, d = texture(roomLight, vec3(c.x, k.z, c.z) / size).rgb;
  w = flatN * flatN; plain = a * w.x + b * w.y + d * w.z;
  w = n * n;
  return a * w.x + b * w.y + d * w.z;
}
// How much stands close in front of a surface, felt at three growing distances
float contact(vec3 at, vec3 n) {
  vec3 p = (at - solidLow) / solidSpan, d = n / solidSpan;
  float a = textureLod(solid, p + d * 0.075, 0.0).r, b = textureLod(solid, p + d * 0.17, 1.0).r, c = textureLod(solid, p + d * 0.36, 2.0).r;
  return (1.0 - 0.45 * a) * (1.0 - 0.6 * max(b - 0.12, 0.0)) * (1.0 - 0.45 * max(c - 0.1, 0.0));
}
// 0 where no line towards the sun passes a pane, which spares the shadow lookup
float sunReaches(vec3 at) {
  #ifdef OUTDOORS
    return 1.0;
  #endif
  if (sunGate < 0.5) return 1.0;
  for (int i = 0; i < paneCount; i++) {
    vec3 o = at - paneAt[i].xyz;
    float s = dot(o.xz, paneIn[i].xy) * paneDir[i].w;
    if (s < -0.5) continue;
    vec3 q = o - beamDir * s;
    if (abs(dot(q.xz, paneDir[i].xy)) < paneAt[i].w + 0.16 && abs(q.y) < paneDir[i].z + 0.16) return 1.0;
  }
  return 0.0;
}
`;

// Sun: skip surfaces that face away or that no pane lights, then do the costly shadow lookup
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(/#if \( NUM_DIR_LIGHTS > 0 \)[\s\S]*?#pragma unroll_loop_end\s*#endif/, (part) => part
  .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\nfloat reach = dot(geometryNormal, directLight.direction) > 0.0 ? sunReaches(atWorld) : 0.0;')
  .replace('( directLight.visible && receiveShadow )', '( reach > 0.0 && receiveShadow )')
  .replace('RE_Direct( directLight', 'if (reach > 0.0) RE_Direct( directLight'));

// Room reflections: a very rough surface only sees the average, which the baked light already holds
const REFLECT = THREE.ShaderChunk.lights_fragment_maps
  .replace('iblIrradiance += getIBLIrradiance( geometryNormal );', 'if (baked < 1.0) iblIrradiance += getIBLIrradiance( geometryNormal ) * (1.0 - baked);')
  .replace('radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', `if (baked > 0.0 && material.roughness > 0.8) radiance += arriving * 0.3183;
    else radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * mix(1.0, clamp(dot(arriving, vec3(0.7)), 0.05, 1.0), baked * (1.0 - inSheet));`);

// Tiles that do not show: loose surfaces blend two shifted copies, boards and slabs are shuffled whole
const TILES = /* glsl */`
#if (defined(TILE_FREE) || defined(TILE_ROWS) || defined(TILE_CELLS)) && (defined(USE_MAP) || defined(USE_NORMALMAP_TANGENTSPACE))
#define TILED
#ifdef USE_MAP
  #define TILE_UV vMapUv
#else
  #define TILE_UV vNormalMapUv
#endif
vec2 tileA, tileB, tileX, tileY; float tileW;
void setTiles(vec2 uv) {
  tileX = dFdx(uv); tileY = dFdy(uv); tileA = tileB = uv; tileW = 0.0;
  #ifdef TILE_ROWS
    float n = float(TILE_ROWS), row = floor(uv.y * n);
    tileA = vec2(uv.x + dustHash(vec2(row, 3.0)), (floor(dustHash(vec2(row, 7.0)) * n) + fract(uv.y * n)) / n);
  #elif defined(TILE_CELLS)
    float n = float(TILE_CELLS); vec2 c = floor(uv * n);
    tileA = (floor(vec2(dustHash(c), dustHash(c + 19.0)) * n) + fract(uv * n)) / n;
  #else
    float k = dust(uv * 0.9) * 8.0, i = floor(k), f = k - i;
    tileA = uv + sin(vec2(3.0, 7.0) * i) * 0.5; tileB = uv + sin(vec2(3.0, 7.0) * (i + 1.0)) * 0.5;
    tileW = smoothstep(0.35, 0.65, f);
  #endif
}
vec4 tiled(sampler2D t) {
  #ifdef TILE_FREE
    // One plain read nearly everywhere, two where the copies meet; detail picked between the two slants
    float lod = 0.25 * log2(dot(tileX, tileX) * dot(tileY, tileY) + 1e-20) + log2(float(textureSize(t, 0).x));
    if (tileW <= 0.0) return textureLod(t, tileA, lod);
    if (tileW >= 1.0) return textureLod(t, tileB, lod);
    return mix(textureLod(t, tileA, lod), textureLod(t, tileB, lod), tileW);
  #else
    return textureGrad(t, tileA, tileX, tileY);
  #endif
}
#endif
`;
const read = (chunk, name, uv) => `#ifdef TILED\n${THREE.ShaderChunk[chunk].replace(new RegExp(`texture2D\\( ${name}, ${uv} \\)`), `tiled( ${name} )`)}\n#else\n${THREE.ShaderChunk[chunk]}\n#endif`;
const MAP = `
#if defined(TILED)
  setTiles(TILE_UV);
  float broad = dust(TILE_UV * 0.37) * 0.6 + dust(TILE_UV * 1.1 + 5.0) * 0.4;
#endif
${read('map_fragment', 'map', 'vMapUv')}
#ifdef LEAF
  if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), 0.35) * 1.25; // the underside is paler and duller
#endif
#if defined(TILED)
  diffuseColor.rgb *= 0.93 + 0.14 * broad; // no large surface is one even tone
#endif`;

const ENV = THREE.ShaderChunk.envmap_physical_pars_fragment.replace('vec3 getIBLRadiance(', 'float inSheet = 0.0;\nvec3 getIBLRadiance(').replace('vec3 reflectVec = reflect( - viewDir, normal );', `#ifndef OUTDOORS
 if (sheetCount > 0 && roughness < 0.75) {
   mat3 back = transpose(mat3(viewMatrix));
   vec4 seen = mirrored(cameraPosition - back * vViewPosition, back * normal, roughness);
   if (seen.a > 0.5) { inSheet = 1.0; return seen.rgb; }
 }
#endif
 vec3 reflectVec = reflect( - viewDir, normal );`).replace('reflectVec = inverseTransformDirection( reflectVec, viewMatrix );', `reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
#ifndef OUTDOORS
 reflectVec = lineUp(cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition, reflectVec);
#endif`);

function patch(shader) {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) return;
  Object.assign(shader.uniforms, light);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 lm;\ncentroid varying vec3 vLm;').replace('#include <project_vertex>', '#include <project_vertex>\nvLm = lm;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${BEAMS}\n${ROOMS}\n${MIRRORS}\n${TILES}`)
    .replace('#include <envmap_physical_pars_fragment>', ENV)
    .replace('#include <map_fragment>', MAP)
    .replace('#include <roughnessmap_fragment>', read('roughnessmap_fragment', 'roughnessMap', 'vRoughnessMapUv'))
    .replace('#include <normal_fragment_maps>', read('normal_fragment_maps', 'normalMap', 'vNormalMapUv'))
    .replace('#include <lights_fragment_begin>', /* glsl */`
      mat3 toWorld = transpose(mat3(viewMatrix));
      vec3 atWorld = cameraPosition - toWorld * vViewPosition;
      ${LIGHTS}
      #ifdef OUTDOORS
        float baked = 0.0;
      #else
        float baked = roomMix;
      #endif
      vec3 arriving = vec3(0.0);
      if (baked > 0.0) {
        vec3 n0 = toWorld * nonPerturbedNormal, n1 = toWorld * normal;
        if (vLm.z * flatOn > 0.5) {
          arriving = texture(flatLight, vLm.xy).rgb;
          #if defined(USE_NORMALMAP) && !defined(CALM)
            // Relief leans the light the way the air around it does
            if (dot(vViewPosition, vViewPosition) < 16.0) { vec3 plain, lean = bakedLight(atWorld, n1, n0, plain); arriving *= clamp((lean + 0.02) / (plain + 0.02), 0.55, 1.6); }
          #endif
        } else {
          vec3 plain; arriving = bakedLight(atWorld, n1, n0, plain) * contact(atWorld, n0);
          #ifdef LEAF
            // Leaves are thin: light on the far side comes through, yellower
            arriving += bakedLight(atWorld, -n1, -n0, plain) * vec3(0.30, 0.36, 0.10);
          #endif
        }
        #if defined(RE_IndirectDiffuse)
          irradiance = mix(irradiance, arriving, baked);
        #endif
      }`)
    .replace('#include <lights_fragment_maps>', REFLECT)
    .replace('#include <opaque_fragment>', `#ifdef CLOTH
      // Loose fibres catch the light where cloth turns away from you
      outgoingLight += (reflectedLight.indirectDiffuse + reflectedLight.directDiffuse * 0.5) * 0.55 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.5);
      #endif
#include <opaque_fragment>`)
    .replace('#include <opaque_fragment>', 'if (beamOn > 0.0) outgoingLight += sunShafts(cameraPosition, atWorld);\n#include <opaque_fragment>');
}

/** Every standard and physical material, imported 3D files included. */
export const installLightShader = () => { THREE.MeshStandardMaterial.prototype.onBeforeCompile = patch; };

/** Window glass is unlit; it only shows the shafts between you and the pane. */
export function shaftsOnGlass(material) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, light);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${BEAMS}\n${MIRRORS}`)
      .replace('#include <opaque_fragment>', `if (beamOn > 0.0) {
        vec3 glow = sunShafts(cameraPosition, vAt);
        float a = clamp(diffuseColor.a + max(glow.r, glow.b), 0.001, 1.0);
        outgoingLight = (outgoingLight * diffuseColor.a + glow) / a;
        diffuseColor.a = a;
      }
      if (sheetCount > 0) {
        // Both faces of a pane send back a little, and nearly all when you look along it
        vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt))), e = normalize(cameraPosition - vAt);
        if (dot(n, e) < 0.0) n = -n;
        vec4 seen = mirrored(vAt, n, 0.0);
        if (seen.a > 0.5) {
          float f = clamp(0.09 + 0.91 * pow(1.0 - dot(n, e), 5.0), 0.0, 1.0), a = f + diffuseColor.a * (1.0 - f);
          outgoingLight = (seen.rgb * f + outgoingLight * diffuseColor.a * (1.0 - f)) / a;
          diffuseColor.a = a;
        }
      }
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'glass-shafts';
  return material;
}
