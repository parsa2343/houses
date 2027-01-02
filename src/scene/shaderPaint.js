/**
 * Paints detailed tileable surfaces and the sky once, on the graphics card, into ordinary canvases.
 * Large surfaces get fine detail in milliseconds, and the result exports like any other picture.
 */

export const photos = new Map(); // name -> image, filled by photos.js

const NOISE = `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;
uniform vec2 res;
float h1(vec2 p) { uvec2 q = uvec2(ivec2(floor(p + 0.5))); uint n = q.x * 1597334677u ^ q.y * 3812015801u; n = (n ^ (n >> 15)) * 2246822519u; n ^= n >> 13; n *= 3266489917u; n ^= n >> 16; return float(n) / 4294967295.0; }
// Smooth noise that repeats every 'per' cells
float vn(vec2 p, vec2 per) {
  vec2 i = floor(p), f = p - i;
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(h1(a), h1(vec2(b.x, a.y)), f.x), mix(h1(vec2(a.x, b.y)), h1(b), f.x), f.y);
}
float fbm(vec2 p, vec2 per, int oct) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < oct; i++) { s += a * vn(p + float(i) * 0.37, per); n += a; p *= 2.0; per *= 2.0; a *= 0.5; }
  return s / n;
}
const vec2 FREE = vec2(100003.0);
`;

/** Each surface sets tint (multiplied by the chosen colour), h (height in metres) and rough (1 = as chosen). */
const SURFACES = `
#define kind KIND
uniform int mode;
uniform float metres;
uniform sampler2D photo;
uniform sampler2D relief;
uniform float hasPhoto;
// x runs with the grain; both in metres. per = repeat in metres, or 0 for a free-standing board
void grain(vec2 m, vec2 per, float seed, out float tone, out float h) {
  vec2 o = vec2(seed * 91.0, seed * 57.0);
  vec2 P = per.x > 0.0 ? per : vec2(0.0);
  #define PER(s) (P.x > 0.0 ? floor(P * (s) + 0.5) : FREE)
  #define AT(s) (P.x > 0.0 ? m / P * floor(P * (s) + 0.5) : m * (s) + floor(o * 13.0))
  float warp = fbm(AT(vec2(2.2, 9.0)), PER(vec2(2.2, 9.0)), 3);
  float bands = P.x > 0.0 ? floor(P.y * 22.0 + 0.5) / P.y : 22.0;
  float ring = 0.5 + 0.5 * sin(6.28318 * (m.y * bands + warp * 5.0));
  ring = pow(ring, 2.2);
  float fibre = fbm(AT(vec2(9.0, 420.0)), PER(vec2(9.0, 420.0)), 3);
  float broad = fbm(AT(vec2(1.6, 26.0)), PER(vec2(1.6, 26.0)), 3);
  float pore = smoothstep(0.70, 0.86, vn(AT(vec2(55.0, 900.0)), PER(vec2(55.0, 900.0)))) * (0.35 + 0.65 * ring);
  tone = ring * 0.30 + (fibre - 0.5) * 0.55 + (broad - 0.5) * 0.7 + pore * 0.45;
  h = -pore * 0.00009 - fibre * 0.00005;
}
vec3 woodTint(float t) { return mix(vec3(1.05, 1.045, 1.035), vec3(0.62, 0.49, 0.38), clamp(t, 0.0, 1.0)); }
// A cut of the photographed board, 1.1 m across, its contrast raised for lighter woods
float cut(vec2 l) { return pow(texture(photo, l / 1.1).r / 0.588, 1.5); }
void boardAt(vec2 l, vec2 size, vec2 id, out vec3 tint, out float h, out float rough) {
  float s = h1(id + 3.0), t, g;
  if (h1(id + 11.0) > 0.5) l.x = size.x - l.x;
  grain(l, vec2(0.0), s, t, g);
  tint = woodTint(t * 0.8 + 0.02) * (0.86 + 0.2 * h1(id + 23.0));
  if (hasPhoto > 0.5) {
    float c = cut(l + vec2(h1(id + 41.0), h1(id + 43.0)) * 7.0);
    c = mix(1.02, c, 0.62);
    t = clamp(1.0 - c * 0.6, 0.0, 1.0);
    g = c * 0.00016;
    tint = pow(vec3(c), vec3(0.75, 1.0, 1.3)) * 0.92 * (0.80 + 0.30 * h1(id + 23.0));
  }
  tint *= mix(vec3(1.0), vec3(1.03, 0.98, 0.92), h1(id + 31.0));
#if KIND == 21
  // Maple and birch: silky, hardly any pores, boards from cream to honey, some with brown heartwood running through
  vec2 o = floor(vec2(h1(id + 61.0), h1(id + 67.0)) * 900.0);
  float a = h1(id + 23.0), warp = fbm(l * vec2(1.6, 9.0) + o, FREE, 3);
  float silk = fbm(l * vec2(7.0, 520.0) + o, FREE, 3) - 0.5, wave = fbm(l * vec2(2.2, 46.0) + vec2(0.0, warp * 3.0) + o, FREE, 4) - 0.5;
  float ring = pow(0.5 + 0.5 * sin(6.28318 * (l.y * 26.0 + warp * 4.0 + a * 7.0)), 3.0);
  float fleck = smoothstep(0.80, 0.92, vn(l * vec2(38.0, 620.0) + o, FREE));
  tint = mix(vec3(1.0, 0.99, 0.96), vec3(0.90, 0.80, 0.66), a * a);
  tint = mix(tint, vec3(0.84, 0.66, 0.47), smoothstep(0.84, 1.0, h1(id + 53.0)) * 0.8);
  float heart = smoothstep(0.52, 0.70, fbm(l * vec2(0.9, 17.0) + o + 9.0, FREE, 4)) * step(0.62, h1(id + 71.0));
  tint = mix(tint, vec3(0.66, 0.46, 0.30), heart * 0.62);
  tint *= 1.0 + silk * 0.10 + wave * 0.16 - ring * 0.07 - fleck * 0.10;
  g = silk * 0.00005 - fleck * 0.00004; t = 0.25 + silk * 0.5;
#endif
  vec2 e = min(l, size - l);
  float d = min(e.x, e.y);
  float edge = smoothstep(0.0, 0.0022, d);
  h = g - (1.0 - edge) * 0.0007;
  tint *= mix(KIND == 21 ? 0.55 : 0.34, 1.0, smoothstep(0.0003, 0.0014, d));
  rough = 0.92 + t * 0.35;
}
void surface(vec2 uv, out vec3 tint, out float h, out float rough) {
  vec2 m = uv * metres;
  tint = vec3(1.0); h = 0.0; rough = 1.0;
#if KIND == 0
  // wood
    float t; grain(m, vec2(metres), 0.0, t, h);
    tint = woodTint(t); rough = 0.92 + t * 0.3;
    if (hasPhoto > 0.5) { float c = cut(m); tint = pow(vec3(c), vec3(0.75, 1.0, 1.3)) * 0.88; h = c * 0.00014; rough = 1.25 - c * 0.28; }
#elif KIND == 1 || KIND == 21 // planks, narrow strips
    float rows = KIND == 21 ? 32.0 : 16.0, wide = metres / rows, row = floor(uv.y * rows);
    float x = fract(uv.x - h1(vec2(row, 5.0)));
#if KIND == 21
    // Short boards of many lengths, as strip floors are laid
    vec3 cuts = vec3(0.14, 0.42, 0.68) + 0.20 * vec3(h1(vec2(row, 9.0)), h1(vec2(row, 13.0)), h1(vec2(row, 17.0))) * vec3(1.0, 0.8, 0.9);
    float k = x < cuts.x ? 0.0 : x < cuts.y ? 1.0 : x < cuts.z ? 2.0 : 3.0, x0 = k < 0.5 ? 0.0 : k < 1.5 ? cuts.x : k < 2.5 ? cuts.y : cuts.z, x1 = k < 0.5 ? cuts.x : k < 1.5 ? cuts.y : k < 2.5 ? cuts.z : 1.0;
    boardAt(vec2(x - x0, 0.0) * metres + vec2(0.0, fract(uv.y * rows) * wide), vec2((x1 - x0) * metres, wide), vec2(row, k + 1.0), tint, h, rough);
#else
    float cut = 0.42 + 0.16 * h1(vec2(row, 9.0));
    bool a = x < cut;
    vec2 size = vec2((a ? cut : 1.0 - cut) * metres, wide);
    boardAt(vec2((a ? x : x - cut) * metres, fract(uv.y * rows) * wide), size, vec2(row, a ? 1.0 : 2.0), tint, h, rough);
#endif
#elif KIND == 2 // herringbone
    float n = 16.0, w = metres / n;
    vec2 g = uv * n, c = floor(g), f = g - c;
    float d = mod(c.x - c.y, 8.0);
    if (d < 4.0) boardAt(vec2(d + f.x, f.y) * w, vec2(4.0, 1.0) * w, vec2(c.y, mod(c.x - d, n)), tint, h, rough);
    else { float k = 7.0 - d; boardAt(vec2(k + f.y, f.x) * w, vec2(4.0, 1.0) * w, vec2(c.x + 40.0, mod(c.y - k, n)), tint, h, rough); }
#elif KIND == 3 // plaster
    float roll = fbm(uv * 260.0, vec2(260.0), 3), cloud = fbm(uv * 5.0, vec2(5.0), 4);
    tint = vec3(0.985 + 0.03 * (cloud - 0.5) + 0.02 * (roll - 0.5));
    float grit = vn(uv * 620.0, vec2(620.0));
    h = roll * 0.0010 + grit * 0.00016 + cloud * 0.0006;
#elif KIND == 4 // tile, 60 cm
    vec2 g = uv * 2.0, c = floor(g), l = (g - c) * metres * 0.5;
    vec2 e = min(l, metres * 0.5 - l);
    float d = min(e.x, e.y), s = h1(c + 7.0);
    float cl = fbm(uv * 6.0 + floor(vec2(s, h1(c + 19.0)) * 40.0), FREE, 5);
    float vein = 1.0 - smoothstep(0.0, 0.05, abs(fbm(uv * 5.0 + floor(vec2(h1(c + 19.0), s) * 60.0), FREE, 5) - 0.5));
    float sp = vn(uv * 700.0, vec2(700.0));
    tint = vec3(1.0, 0.995, 0.985) * (0.9 + 0.14 * cl + 0.05 * (s - 0.5) + 0.05 * (sp - 0.5) - 0.07 * vein);
    float grout = 1.0 - smoothstep(0.0012, 0.0019, d);
    tint = mix(tint, vec3(0.68, 0.66, 0.63) * (0.9 + 0.2 * sp), grout);
    h = smoothstep(0.0012, 0.0045, d) * 0.0009 + (cl - 0.5) * 0.0002 * (1.0 - grout);
    rough = mix(0.85 + 0.4 * cl, 2.4, grout);
#elif KIND == 5 // marble
    vec2 w = vec2(fbm(uv * 3.0, vec2(3.0), 5), fbm(uv * 3.0 + 1.0, vec2(3.0), 5)) - 0.5;
    float a = abs(fbm(uv * 2.0 + w * 1.7, vec2(2.0), 6) - 0.5), b = abs(fbm(uv * 5.0 + w * 2.6, vec2(5.0), 6) - 0.48);
    float big = (1.0 - smoothstep(0.0, 0.035, a)) * 0.55 + (1.0 - smoothstep(0.0, 0.13, a)) * 0.18;
    float fine = (1.0 - smoothstep(0.0, 0.022, b)) * 0.28;
    float cl = fbm(uv * 4.0, vec2(4.0), 5);
    tint = mix(vec3(1.02) - 0.1 * (1.0 - cl), vec3(0.52, 0.53, 0.56), clamp((big + fine * cl * 1.5) * 0.30, 0.0, 0.8));
    rough = 0.9 + 0.4 * big;
#elif KIND == 23 // polished marble tile, 60 x 120 cm
    vec2 g = uv * vec2(2.0, 4.0), c = floor(g), l = (g - c) * metres / vec2(2.0, 4.0), e = min(l, metres / vec2(2.0, 4.0) - l);
    vec2 p = l * (h1(c + 3.0) > 0.5 ? 1.0 : -1.0) + floor(vec2(h1(c + 11.0), h1(c + 17.0)) * 400.0);
    vec2 q = mat2(0.82, 0.57, -0.57, 0.82) * p, w = vec2(fbm(q * 2.1, FREE, 5), fbm(q * 2.1 + 31.0, FREE, 5)) - 0.5;
    float a = abs(fbm(q * vec2(0.9, 2.6) + w * 1.5, FREE, 6) - 0.5), b = abs(fbm(q * vec2(2.4, 5.5) + w * 2.2 + 17.0, FREE, 6) - 0.5), cl = fbm(q * 2.6 + 7.0, FREE, 5);
    float vein = (1.0 - smoothstep(0.0, 0.018, a)) * 0.24 * smoothstep(0.35, 0.62, cl + 0.1) + (1.0 - smoothstep(0.0, 0.08, a)) * 0.07 + (1.0 - smoothstep(0.0, 0.014, b)) * 0.16 * cl;
    tint = mix(vec3(1.0, 0.995, 0.985) - 0.05 * (1.0 - cl), vec3(0.58, 0.57, 0.57), clamp(vein, 0.0, 0.6));
    float d = min(e.x, e.y), grout = 1.0 - smoothstep(0.0009, 0.0016, d);
    tint = mix(tint, vec3(0.70, 0.69, 0.67), grout);
    h = smoothstep(0.0009, 0.0030, d) * 0.0005;
    rough = mix(0.9 + 0.35 * cl, 3.2, grout);
#elif KIND == 6 || KIND == 7 // concrete, stone
    float cl = fbm(uv * 4.0, vec2(4.0), 6), mid = fbm(uv * 30.0, vec2(30.0), 4), sp = vn(uv * 420.0, vec2(420.0));
    float hole = kind == 6 ? smoothstep(0.9, 0.96, vn(uv * 90.0, vec2(90.0))) * smoothstep(0.45, 0.7, vn(uv * 9.0, vec2(9.0))) : 0.0;
    tint = vec3(0.86 + 0.24 * cl + 0.08 * (mid - 0.5) + 0.07 * (sp - 0.5) - hole * 0.28);
    h = -hole * 0.0012 + mid * 0.0004;
    rough = 0.75 + 0.5 * cl;
#elif KIND == 22 // floor paint with flakes strewn in it
    vec3 base = vec3(0.93 + 0.08 * (fbm(uv * 6.0, vec2(6.0), 4) - 0.5));
    for (int i = 0; i < 3; i++) {
      float n = i == 0 ? 110.0 : i == 1 ? 170.0 : 260.0;
      vec2 g = uv * n, c = mod(floor(g), n), l = fract(g) - 0.5;
      float s = h1(c + float(i) * 31.0), t = h1(c + 7.0 + float(i) * 13.0);
      vec2 o = (vec2(h1(c + 3.0), h1(c + 5.0)) - 0.5) * 0.5;
      float a = s * 6.283; l = mat2(cos(a), sin(a), -sin(a), cos(a)) * (l - o);
      float in_ = step(0.42, t) * (1.0 - smoothstep(0.2, 0.27, max(abs(l.x) * (0.8 + s), abs(l.y) * 1.3 + abs(l.x) * 0.4)));
      base = mix(base, s < 0.22 ? vec3(0.22, 0.22, 0.23) : s < 0.5 ? vec3(0.62, 0.57, 0.5) : s < 0.75 ? vec3(0.72, 0.73, 0.75) : vec3(1.12, 1.11, 1.08), in_ * 0.85);
      h += in_ * 0.0003;
    }
    tint = base;
    rough = 0.9;
#elif KIND == 8 // brick, coloured itself
    vec2 g = uv * vec2(4.0, 12.0); g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 c = floor(g); c.x = mod(c.x, 4.0);
    vec2 size = metres / vec2(4.0, 12.0), l = fract(g) * size;
    float rag = (fbm(uv * 90.0, vec2(90.0), 3) - 0.5) * 0.007;
    vec2 e = min(l, size - l); float d = min(e.x, e.y) + rag;
    float in_ = smoothstep(0.0045, 0.0075, d), s = h1(c), n = fbm(uv * 60.0, vec2(60.0), 5), sp = vn(uv * 500.0, vec2(500.0));
    vec3 br = mix(vec3(0.60, 0.33, 0.25), vec3(0.74, 0.47, 0.36), s) * (0.72 + 0.5 * n + 0.12 * (sp - 0.5));
    if (h1(c + 50.0) > 0.86) br *= 0.68;
    tint = mix(vec3(0.80, 0.77, 0.72) * (0.86 + 0.24 * n), br, in_);
    h = in_ * 0.006 + n * 0.0022 + sp * 0.0004;
#elif KIND <= 11 // woven: linen, cotton, rug
    float n = kind == 9 ? 160.0 : kind == 10 ? 200.0 : 44.0;
    vec2 wob = (vec2(fbm(uv * 10.0, vec2(10.0), 3), fbm(uv * 10.0 + 0.5, vec2(10.0), 3)) - 0.5) * (kind == 9 ? 1.1 : 0.5);
    vec2 g = uv * n + wob, c = floor(g), f = g - c - 0.5; c = mod(c, n);
    bool warpUp = mod(c.x + c.y, 2.0) < 0.5;
    float across = warpUp ? f.x : f.y, along = warpUp ? f.y : f.x, id = warpUp ? c.x : c.y + 500.0;
    float prof = sqrt(max(0.0, 1.0 - 3.9 * across * across)), hump = 0.5 + 0.5 * cos(along * 6.28318);
    float ply = 0.5 + 0.5 * sin((along * 2.0 + across * 3.0) * 6.28318);
    float slub = h1(vec2(id, 3.0)), hh = prof * (0.5 + 0.5 * hump), fuzz = vn(uv * 512.0, vec2(512.0));
    float vary = kind == 9 ? 0.11 : kind == 10 ? 0.07 : 0.16;
    tint = vec3(0.70 + 0.27 * hh + vary * (slub - 0.5) + 0.05 * (ply - 0.5) + 0.08 * (fuzz - 0.5) + 0.10 * (fbm(uv * 6.0, vec2(6.0), 4) - 0.5));
    h = (hh + ply * 0.10 + fuzz * 0.18) * (metres / n) * (kind == 11 ? 0.42 : 0.24);
#elif KIND == 14 // leaves: four kinds side by side, four shades of each
    vec2 g = uv * 4.0, c = floor(g), q = g - c;
    float x = (q.x - 0.5) / 0.47, y = clamp((q.y - 0.03) / 0.94, 0.0, 1.0), ax = min(abs(x), 1.0), look = c.x, tone = c.y;
    float s = tone * 7.0 + look * 31.0, cl = fbm(uv * 14.0 + s, FREE, 5), fine = fbm(uv * 190.0 + s, FREE, 3);
    vec3 col = vec3(1.0); float vein = 0.0, relief_ = 0.0; rough = 1.0;
    float rib = mix(0.060, 0.012, y), mid = 1.0 - smoothstep(rib * 0.45, rib, ax);
    if (look < 0.5) { // side veins with a fine net between them
      float k = y * 8.5 - ax * (2.3 - 0.9 * ax) + (x > 0.0 ? 0.45 : 0.0) + (cl - 0.5) * 0.35, d = abs(fract(k) - 0.5) * 2.0;
      float side_ = smoothstep(0.90 + 0.05 * ax, 0.985, d) * (1.0 - 0.55 * ax);
      vec2 cell = vec2(x * 9.0 + (cl - 0.5) * 2.0, k * 5.0), ic = floor(cell);
      float a = 9.0, b = 9.0;
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = ic + vec2(i, j); float dd = length(o + vec2(h1(o + s), h1(o + 71.0 + s)) - cell); if (dd < a) { b = a; a = dd; } else b = min(b, dd); }
      float net = 1.0 - smoothstep(0.02, 0.12, b - a);
      vein = max(side_, net * 0.16);
      relief_ = (1.0 - d * d) * 0.0022 * (1.0 - 0.4 * ax) + smoothstep(0.0, 0.4, b - a) * 0.00022;
      col *= 0.84 + 0.22 * (1.0 - d);
    } else if (look < 1.5) { // fine side veins, nearly at right angles
      float k = y * 44.0 - ax * 7.0 + (cl - 0.5) * 0.8, d = abs(fract(k) - 0.5) * 2.0;
      float broad = fbm(vec2(y * 26.0 - ax * 4.0, x * 0.6) + s, FREE, 3);
      vein = smoothstep(0.7, 1.0, d) * 0.22;
      relief_ = (1.0 - d) * 0.00028 + broad * 0.0016;
      col *= 0.82 + 0.34 * broad;
    } else if (look < 2.5) { // snake plant: ragged bands across, a pale edge
      float wob = fbm(vec2(x * 3.0, y * 34.0) + s, FREE, 4), band = smoothstep(0.42, 0.60, fbm(vec2(x * 1.3 + s, y * 30.0 + (wob - 0.5) * 6.0), FREE, 3));
      col = mix(vec3(0.62, 0.70, 0.62), vec3(1.35, 1.42, 1.30), band) * (0.9 + 0.2 * wob);
      float streak = fbm(vec2(x * 26.0, y * 5.0) + s, FREE, 3);
      col *= 0.88 + 0.24 * streak;
      col = mix(col, vec3(2.45, 2.0, 1.0), smoothstep(0.80, 0.86, ax + (wob - 0.5) * 0.05));
      relief_ = streak * 0.0006; mid = 0.0; rough = 0.95;
    } else { // small plain leaves: only the midrib shows
      float k = y * 12.0 - ax * 3.0, d = abs(fract(k) - 0.5) * 2.0;
      vein = smoothstep(0.86, 1.0, d) * 0.12; relief_ = (1.0 - ax) * 0.0006;
      col *= 0.94;
    }
    col = mix(col, vec3(1.75, 1.62, 1.15), clamp(vein * 0.6 + mid * 0.75, 0.0, 1.0));
    col *= 0.80 + 0.42 * cl + 0.12 * (fine - 0.5);
    if (look < 1.5 || look > 2.5) {
      col = mix(col, col * vec3(1.22, 1.12, 0.72), smoothstep(0.86, 1.0, ax) * 0.6);
      if (tone == 1.0) col *= vec3(0.80, 0.86, 0.86);
      if (tone == 2.0) col *= vec3(1.30, 1.20, 0.86);
      if (tone == 3.0) { // an older leaf: yellowing, with a dry tip and a few spots
        float age = smoothstep(0.52, 0.80, cl + 0.25 * ax * y);
        col = mix(col, vec3(1.9, 1.45, 0.55), age * 0.45);
        float dry = smoothstep(0.93, 0.985, y + (cl - 0.5) * 0.08) + smoothstep(0.80, 0.86, vn(uv * 60.0 + s, FREE)) * smoothstep(0.55, 0.7, cl);
        col = mix(col, vec3(1.25, 0.72, 0.38), clamp(dry, 0.0, 1.0) * 0.8); rough += dry * 0.5;
      }
    }
    // Stored at 1 / 2.5 so that veins can be brighter than the leaf; the material makes up for it
    tint = pow(clamp(col / 2.5, 0.0, 1.0), vec3(1.0 / 2.2));
    h = relief_ + (look < 0.5 ? -mid * 0.0014 : -mid * 0.0008);
    rough *= 0.80 + 0.35 * cl + 0.25 * vein + 0.25 * mid;
#elif KIND == 15 // potting soil: crumbs, bark bits and white perlite
    float big = fbm(uv * 14.0, vec2(14.0), 4), mid = vn(uv * 46.0, vec2(46.0)), fine = fbm(uv * 120.0, vec2(120.0), 3);
    float chip = smoothstep(0.74, 0.80, vn(uv * vec2(38.0, 24.0), vec2(38.0, 24.0))), pearl = smoothstep(0.90, 0.93, vn(uv * 52.0 + 0.5, vec2(52.0)));
    tint = vec3(0.45 + 0.55 * mid * fine + 0.35 * (big - 0.3));
    tint = mix(tint, vec3(1.0, 0.80, 0.62) * (0.7 + 0.4 * fine), chip * 0.7);
    tint = mix(tint, vec3(1.0), pearl);
    h = big * 0.006 + mid * 0.0045 + fine * 0.0022 + chip * 0.002;
#elif KIND == 16 // bark: long broken ridges
    float w = fbm(uv * vec2(4.0, 16.0), vec2(4.0, 16.0), 4), r1 = abs(fbm(uv * vec2(6.0, 40.0) + 0.3, vec2(6.0, 40.0), 4) - 0.5) * 2.0, fine = fbm(uv * vec2(40.0, 160.0), vec2(40.0, 160.0), 3);
    float crack = 1.0 - smoothstep(0.0, 0.22, r1), ring = smoothstep(0.86, 0.95, vn(uv * vec2(26.0, 3.0), vec2(26.0, 3.0)));
    tint = vec3(0.70 + 0.5 * (w - 0.3) + 0.35 * (fine - 0.5)) * (1.0 - 0.5 * crack) * (1.0 - 0.25 * ring);
    h = (1.0 - crack) * 0.0016 + fine * 0.0006 + ring * 0.0006; rough = 1.0;
#elif KIND == 17 // boucle: curls of yarn piled over one another
    float n = 40.0, top = 0.0, shade = 0.0; vec2 g = uv * n, c = floor(g);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) for (int k = 0; k < 2; k++) {
      vec2 o = mod(c + vec2(i, j), n), t0 = o + float(k) * 211.0;
      vec2 d = g - c - vec2(i, j) - vec2(h1(t0), h1(t0 + 401.0));
      d.x *= 0.75 + 0.5 * h1(t0 + 33.0);
      float r0 = 0.30 + 0.30 * h1(t0 + 77.0), dist = abs(length(d) - r0) / 0.17, lift = 0.45 + 0.55 * h1(t0 + 99.0);
      float ply = 0.86 + 0.14 * sin(atan(d.y, d.x) * 9.0 + length(d) * 30.0);
      float hh = sqrt(max(0.0, 1.0 - dist * dist)) * lift * ply;
      if (hh > top) { top = hh; shade = h1(t0 + 123.0); }
    }
    float cl = fbm(uv * 7.0, vec2(7.0), 4), fuzz = vn(uv * 400.0, vec2(400.0));
    tint = vec3(0.80 + 0.20 * top + 0.08 * (shade - 0.5) + 0.10 * (cl - 0.5) + 0.05 * (fuzz - 0.5));
    h = top * 0.0019 + cl * 0.002 + fuzz * 0.0003;
#elif KIND == 18 // rattan: three strands over, three under
    vec2 g = uv * 12.0, c = floor(g), f = g - c; bool over = mod(c.x + c.y, 2.0) < 0.5;
    float across = over ? f.y : f.x, len_ = over ? f.x : f.y, k = floor(across * 3.0), a = fract(across * 3.0) - 0.5;
    float id = h1(vec2(over ? c.y : c.x + 50.0, k)), round_ = sqrt(max(0.0, 1.0 - 4.6 * a * a)), hump = sin(len_ * 3.14159);
    float fibre = fbm(over ? uv * vec2(12.0, 420.0) : uv.yx * vec2(12.0, 420.0), vec2(12.0, 420.0), 3);
    float hh = round_ * (0.45 + 0.55 * hump);
    tint = vec3(0.30 + 0.62 * smoothstep(0.0, 0.55, hh) + 0.20 * (id - 0.5) + 0.22 * (fibre - 0.5)) * mix(vec3(1.0), vec3(1.05, 0.96, 0.82), id);
    h = hh * 0.0016 + fibre * 0.0001; rough = 1.05 - 0.25 * round_;
#elif KIND == 19 // metal: brushed, with faint handling marks
    float hair = fbm(uv * vec2(5.0, 760.0), vec2(5.0, 760.0), 3), cl = fbm(uv * 5.0, vec2(5.0), 5);
    tint = vec3(0.93 + 0.10 * (hair - 0.5) + 0.05 * (cl - 0.5));
    h = hair * 0.000022; rough = 0.80 + 0.36 * hair + 0.14 * (cl - 0.35);
#elif KIND == 20 // sprayed and moulded surfaces: the slightest ripple, uneven gloss
    float ripple = fbm(uv * 70.0, vec2(70.0), 3), cl = fbm(uv * 4.0, vec2(4.0), 5), mark = 1.0 - smoothstep(0.0, 0.03, abs(fbm(uv * vec2(9.0, 5.0) + 0.4, vec2(9.0, 5.0), 4) - 0.5));
    h = ripple * 0.00017 + cl * 0.0002; rough = 0.82 + 0.40 * cl + 0.10 * mark;
#else // leather: pebbled cells with fine creases
    vec2 g = (uv + (fbm(uv * 12.0, vec2(12.0), 3) - 0.5) * 0.02) * 84.0, c = floor(g), f = g - c;
    float a = 9.0, b = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(i, j), q = mod(c + o, 84.0), r = o + vec2(h1(q), h1(q + 300.0)) - f;
      float dd = length(r); if (dd < a) { b = a; a = dd; } else b = min(b, dd);
    }
    float cell = smoothstep(0.0, 0.30, b - a), cl = fbm(uv * 5.0, vec2(5.0), 5);
    float crease = 1.0 - smoothstep(0.0, 0.03, abs(fbm(uv * vec2(4.0, 9.0), vec2(4.0, 9.0), 5) - 0.5));
    tint = vec3(0.80 + 0.10 * cell + 0.20 * (cl - 0.3) - 0.10 * crease);
    h = cell * 0.00022 - crease * 0.00022 + fbm(uv * 200.0, vec2(200.0), 2) * 0.00005;
    rough = 1.18 - 0.22 * cell + 0.3 * (cl - 0.5);
#endif
}
void main() {
  vec2 uv = gl_FragCoord.xy / res;
  vec3 t; float h, r;
  if (hasPhoto > 0.5 && kind >= 8 && kind <= 13) { // photographed as it is: cloth, leather, brick
    vec3 c = texture(photo, uv).rgb;
    if (mode == 1) { vec3 n = texture(relief, uv).xyz * 2.0 - 1.0; outColor = vec4(normalize(vec3(n.xy * (kind == 11 ? 3.5 : 2.0), n.z)) * 0.5 + 0.5, 1.0); return; }
    if (mode == 2) { outColor = vec4(1.0, clamp(0.72 - 0.4 * c.r, 0.0, 1.0), 0.0, 1.0); return; }
    outColor = vec4(kind == 8 ? c : clamp(pow(c / 0.588, vec3(kind == 13 ? 3.0 : kind == 11 ? 2.6 : kind == 9 ? 0.75 : 1.3)) * 0.84, 0.0, 1.0), 1.0); return;
  }
  surface(uv, t, h, r);
  if (mode == 0) { outColor = vec4(clamp(t, 0.0, 1.0), 1.0); return; }
  if (mode == 2) { outColor = vec4(1.0, clamp(r * 0.5, 0.0, 1.0), 0.0, 1.0); return; }
  vec2 e = 1.0 / res; vec3 q; float hx, hy, z;
  surface(uv + vec2(e.x, 0.0), q, hx, z); surface(uv + vec2(0.0, e.y), q, hy, z);
  vec3 n = normalize(vec3((h - hx) / (e.x * metres), (h - hy) / (e.y * metres), 1.0));
  outColor = vec4(n * 0.5 + 0.5, 1.0);
}`;

/** The view: sun, high wisps and lit cumulus above; below, a valley with fields, woods, villages and a lake, and mountains round it. */
const SKY = NOISE + `
uniform vec3 sun;
uniform float dusk, grey;
float billow(vec2 p) {
  vec2 w = vec2(fbm(p * 0.8, FREE, 4), fbm(p * 0.8 + 37.0, FREE, 4)) - 0.5;
  p += w * 0.5;
  float s = 0.0, a = 0.5, k = 0.0;
  for (int i = 0; i < 7; i++) { float v = vn(p, FREE); s += a * (i < 2 ? v : 1.0 - abs(v * 2.0 - 1.0)); k += a; p = p * 2.07 + 11.3; a *= 0.5; }
  return s / k;
}
// The land, in units of 100 m, seen from about 75 m up
const float EYE = 0.75;
const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
float land(vec2 p, int oct) {
  float r = length(p), s = 0.0, a = 0.5, k = 0.0; vec2 q = p * 0.030 + 61.0;
  for (int i = 0; i < oct; i++) { float v = vn(q, FREE) * 2.0 - 1.0; v = 1.0 - sqrt(v * v + 0.012); s += a * v * v; k += a; q = ROT * q * 2.03 + 17.7; a *= 0.40; }
  float far = smoothstep(9.0, 62.0, r), roll = vn(p * 0.21 + 33.0, FREE) - 0.42;
  return far * (s / k) * (s / k) * 15.0 + roll * 0.9 * smoothstep(1.0, 9.0, r) - 0.02;
}
float woods(vec2 p) { return smoothstep(0.50, 0.56, fbm(p * 0.33 + 7.0, FREE, 5) + 0.09 * smoothstep(8.0, 34.0, length(p)) + 0.12 * (1.0 - smoothstep(2.0, 7.0, length(p)))); }
const float LAKE = -0.10;
float relief(vec2 p, float wood) {
  // Crowns of many sizes with ragged edges, each a heap of smaller clumps
  float clump = wood > 0.02 ? fbm(p * 62.0, FREE, 4) - 0.5 : 0.0;
  vec2 g = p * 17.0 + vec2(clump, fbm(p * 41.0 + 5.0, FREE, 3) - 0.5) * 1.5, c = floor(g); float top = 0.0;
  if (wood > 0.02) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = c + vec2(i, j); vec2 e = g - o - vec2(h1(o), h1(o + 91.0)); top = max(top, (0.35 + 0.65 * h1(o + 37.0)) * sqrt(max(0.0, 1.0 - dot(e, e) * (1.2 + h1(o + 53.0))))); }
  return land(p, 9) + wood * (0.05 + 0.08 * top + 0.05 * clump);
}
vec4 view(vec3 d, vec3 S, vec3 air, vec3 haze, vec3 lightC, vec3 shade) {
  vec3 o = vec3(0.0, EYE, 0.0);
  float t = 0.25, was = t; bool hit = false;
  for (int i = 0; i < 150 && t < 150.0; i++) {
    float gap = EYE + d.y * t - max(land(d.xz * t, 4), LAKE);
    if (gap < 0.0) { hit = true; break; }
    was = t; t += max(gap * 0.4, t * 0.022);
  }
  if (!hit) return vec4(0.0);
  for (int i = 0; i < 6; i++) { float m = (was + t) * 0.5; if (EYE + d.y * m < max(land(d.xz * m, 4), LAKE)) t = m; else was = m; }
  vec3 p = o + d * t;
  float base = land(p.xz, 4), e = max(0.012, t * 0.0016), far = 1.0 - exp(-t * 0.0135);
  vec3 c; float glow = 0.0;
  float dark = 1.0;
  for (int i = 1; i <= 14; i++) { float s = 0.3 * float(i) * (1.0 + float(i) * 0.25); vec3 q = p + S * s; dark = min(dark, 0.5 + 6.0 * (q.y + 0.05 - land(q.xz, 3)) / s); }
  dark = clamp(dark, 0.0, 1.0);
  vec3 sunC = lightC * mix(1.45, 0.55, dusk), amb = mix(vec3(0.20, 0.25, 0.33), vec3(0.09, 0.10, 0.17), dusk);
  if (base < LAKE + 0.004) {
    // Water: the sky and the far shore, broken by ripples
    float rip = fbm(p.xz * vec2(9.0, 26.0), FREE, 4) - 0.5;
    float fres = 0.10 + 0.90 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 5.0);
    c = mix(vec3(0.05, 0.13, 0.16) * (0.4 + dot(amb, vec3(0.7))), mix(air, haze, 0.5), clamp(fres + rip * 0.12, 0.0, 1.0));
    vec3 R = reflect(d, normalize(vec3(rip * 0.10, 1.0, rip * 0.16)));
    c += lightC * pow(max(dot(R, S), 0.0), 240.0) * 1.5;
  } else {
    float wood = woods(p.xz) * smoothstep(LAKE + 0.01, LAKE + 0.05, base) * (1.0 - smoothstep(4.2, 6.0, p.y));
    float h = relief(p.xz, wood);
    vec3 n = normalize(vec3(h - relief(p.xz + vec2(e, 0.0), wood), e, h - relief(p.xz + vec2(0.0, e), wood)));
    // Fields in strips, each with its crop, hedges between them
    vec2 f = ROT * p.xz * vec2(0.62, 0.95); f += 0.25 * (vec2(vn(p.xz * 0.5, FREE), vn(p.xz * 0.5 + 9.0, FREE)) - 0.5);
    vec2 fc = floor(f), fe = abs(fract(f) - 0.5); float kind_ = h1(fc + 500.0), tone = h1(fc + 811.0);
    vec3 crop = kind_ < 0.42 ? vec3(0.135, 0.185, 0.070) : kind_ < 0.72 ? vec3(0.185, 0.225, 0.090) : kind_ < 0.88 ? vec3(0.36, 0.31, 0.16) : vec3(0.215, 0.165, 0.11);
    crop *= 0.85 + 0.3 * tone + 0.05 * sin(f.y * 330.0) * exp(-t * 0.35) + 0.25 * (vn(p.xz * vec2(60.0, 60.0), FREE) - 0.5) + 0.5 * (fbm(p.xz * 6.0, FREE, 4) - 0.5);
    float hedge = smoothstep(0.455, 0.475, max(fe.x, fe.y) + 0.03 * (vn(p.xz * 13.0, FREE) - 0.5)) * smoothstep(0.36, 0.50, vn(p.xz * 6.0, FREE));
    vec3 tree = mix(vec3(0.045, 0.080, 0.032), vec3(0.125, 0.150, 0.050), clamp(0.45 * vn(p.xz * 17.0 + 3.0, FREE) + 1.1 * fbm(p.xz * 75.0, FREE, 4) - 0.28, 0.0, 1.0)) * (0.65 + 0.7 * vn(p.xz * 0.8 + 4.0, FREE));
    vec3 high = mix(vec3(0.22, 0.27, 0.13), vec3(0.42, 0.40, 0.37), smoothstep(0.86, 0.66, n.y) + smoothstep(4.5, 7.5, p.y + 2.0 * (vn(p.xz * 0.7, FREE) - 0.5)));
    c = mix(crop, high, smoothstep(0.9, 2.4, p.y));
    c = mix(c, tree, max(wood, hedge * (1.0 - smoothstep(0.9, 2.0, p.y))));
    c = mix(c, vec3(0.86, 0.89, 0.93), smoothstep(7.4, 8.6, p.y + 1.6 * (vn(p.xz * 1.1, FREE) - 0.5)) * smoothstep(0.45, 0.75, n.y));
    // Villages: roofs and pale walls, lit windows after dark
    float town = smoothstep(0.60, 0.68, vn(p.xz * 0.17 + 80.0, FREE)) * (1.0 - wood) * (1.0 - smoothstep(0.6, 1.2, p.y)) * smoothstep(3.0, 6.0, t);
    vec2 hg = ROT * p.xz * 4.2, hc = floor(hg), hf = abs(fract(hg) - 0.5);
    if (town > 0.3 && h1(hc + 71.0) < 0.55 && max(hf.x, hf.y * 1.4) < 0.25) { c = mix(h1(hc) < 0.5 ? vec3(0.46, 0.22, 0.15) : vec3(0.33, 0.31, 0.31), vec3(0.80, 0.77, 0.70), step(hf.x, 0.04)); n = normalize(vec3(sign(fract(hg.x) - 0.5) * 0.5, 1.0, 0.1)); glow = step(0.45, h1(hc + 5.0)); }
    c *= sunC * max(dot(n, S), 0.0) * dark + amb * (0.55 + 0.45 * n.y);
    c = pow(max(c, 0.0), vec3(1.0 / 2.2));
    c += dusk * glow * vec3(1.0, 0.70, 0.34) * 0.8;
  }
  float warm = pow(max(dot(d, S), 0.0), 6.0);
  return vec4(mix(c, mix(haze, lightC, warm * 0.25), far), 1.0);
}
void main() {
  vec2 uv = gl_FragCoord.xy / res;
  float th = (uv.x - 0.5) * 6.2831853, el = (uv.y - 0.5) * 3.14159265;
  vec3 d = vec3(cos(el) * cos(th), sin(el), cos(el) * sin(th)), S = normalize(sun);
  float y = abs(d.y), s = max(dot(d, S), 0.0);
  float toSun = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(S.xz));
  // Air: deep above, pale at the horizon, warm around the sun
  vec3 day = mix(vec3(0.77, 0.87, 0.95), vec3(0.16, 0.38, 0.70), pow(smoothstep(0.0, 1.0, y), 0.55));
  day = mix(day, vec3(1.0, 0.95, 0.85), 0.55 * toSun * toSun * exp(-y * 5.0));
  vec3 low = mix(vec3(0.55, 0.42, 0.56), vec3(1.0, 0.58, 0.30), toSun * toSun);
  vec3 eve = mix(low, vec3(0.42, 0.33, 0.50), smoothstep(0.0, 0.28, y));
  eve = mix(eve, vec3(0.055, 0.085, 0.20), smoothstep(0.15, 0.9, y));
  vec3 air = mix(day, eve, dusk), col = air;
  vec2 sc = vec2(uv.x * 1100.0, uv.y * 550.0), si = floor(sc);
  col += dusk * step(0.9965, h1(si)) * smoothstep(0.4, 0.05, length(sc - si - 0.5)) * smoothstep(0.3, 0.7, y) * 0.9;
  vec3 lightC = mix(vec3(1.0, 0.985, 0.95), mix(vec3(0.80, 0.50, 0.50), vec3(1.0, 0.63, 0.38), toSun), dusk);
  vec3 shade = mix(vec3(0.66, 0.74, 0.85), vec3(0.20, 0.19, 0.31), dusk);
  // High, combed wisps
  vec2 hi = d.xz / (y + 0.24);
  float ci = fbm(vec2(hi.x * 0.7 + hi.y * 0.5, hi.y * 3.2 - hi.x * 1.4) + 0.8 * fbm(hi * 0.9 + 9.0, FREE, 4) + 70.0, FREE, 6);
  if (d.y > 0.0) col = mix(col, mix(lightC, air, 0.25), smoothstep(0.50, 0.80, ci) * 0.45 * smoothstep(0.08, 0.4, y));
  // Cumulus: thickness is sampled towards the sun, so clouds shade themselves
  bool under = d.y < 0.0;
  vec2 p = d.xz / (y + 0.11) * (under ? 1.0 : 0.85) + (under ? 140.0 : 40.0);
  vec2 toward = normalize(S.xz) * (under ? 0.11 : 0.085);
  float cut = under ? 0.40 : 0.555, n = billow(p), dens = smoothstep(cut, cut + (under ? 0.12 : 0.10), n);
  float block = 0.0;
  for (int i = 1; i <= 5; i++) block += max(0.0, billow(p + toward * float(i)) - cut) * (1.2 - float(i) * 0.15);
  float lit = exp(-block * (under ? 3.2 : 4.6)), body = clamp((n - cut) * 4.0, 0.0, 1.0);
  vec3 cloud = mix(shade, lightC * 1.03, clamp(lit * 0.95 + 0.12 + (under ? body * 0.25 : -body * 0.16), 0.0, 1.0));
  cloud += lightC * pow(s, 10.0) * (1.0 - body) * 0.45;
  float seen = smoothstep(0.015, under ? 0.16 : 0.20, y);
  col = mix(under ? mix(air, shade, 0.35) : col, mix(air, cloud, mix(0.72, 1.0, seen)), dens * mix(0.35, 1.0, seen));
  // An overcast sky: one layer, with darker folds
  if (grey > 0.0 && d.y > 0.0) {
    vec2 q = d.xz / (y + 0.2);
    float fold = fbm(q * 0.9 + vec2(3.0, 9.0), FREE, 6), fine = fbm(q * vec2(2.2, 3.4) + 30.0, FREE, 5);
    vec3 over = mix(vec3(0.56, 0.61, 0.69), vec3(0.88, 0.90, 0.92), smoothstep(0.28, 0.72, fold * 0.7 + fine * 0.3));
    over = mix(over, vec3(0.86, 0.89, 0.92), exp(-y * 9.0));
    over *= mix(vec3(1.0), vec3(0.22, 0.24, 0.36), dusk);
    col = mix(col, over, grey * mix(0.78, 1.0, smoothstep(0.35, 0.6, fold)));
  }
  // Haze where the two layers meet
  vec3 haze = mix(mix(vec3(0.84, 0.90, 0.95), vec3(1.0, 0.94, 0.83), toSun * toSun * 0.8), low, dusk);
  col = mix(col, haze, exp(-y * 22.0) * 0.8);
  if (d.y < 0.21) {
    vec3 A = normalize(vec3(S.x, max(S.y, 0.12), S.z));
    // Far hills hold more than one dot can show: several looks are averaged there
    int looks = d.y > -0.14 ? 3 : 1;
    vec4 v = vec4(0.0);
    vec3 far_ = mix(mix(vec3(0.70, 0.80, 0.90), low * 0.62, dusk), vec3(1.0, 0.94, 0.83), toSun * toSun * 0.35 * (1.0 - dusk));
    for (int i = 0; i < looks; i++) {
      vec2 j = (fract(vec2(0.7548777, 0.5698403) * float(i) + 0.3) - 0.5) / res;
      float a = th + j.x * 6.2831853, b = el + j.y * 3.14159265;
      v += view(vec3(cos(b) * cos(a), sin(b), cos(b) * sin(a)), A, air, far_, lightC, shade);
    }
    if (v.a > 0.5) { col = mix(col, v.rgb / v.a, v.a / float(looks)); if (v.a > float(looks) - 0.5) { outColor = vec4(clamp(col + (h1(gl_FragCoord.xy) - 0.5) / 180.0, 0.0, 1.0), 1.0); return; } }
  }
  // Sun disc and glow
  vec3 glow = mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.66, 0.36), dusk);
  float hid = under ? 0.0 : 1.0 - dens * 0.75;
  col = mix(col, glow, (pow(s, 14.0) * 0.22 + pow(s, 180.0) * 0.6) * hid);
  col = mix(col, vec3(1.0), smoothstep(0.99945, 0.99975, s) * hid);
  outColor = vec4(clamp(col + (h1(gl_FragCoord.xy) - 0.5) / 180.0, 0.0, 1.0), 1.0);
}`;

let kit; // undefined = not tried, null = no WebGL
function start() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  return { canvas, gl, programs: new Map(), uploads: new Map() };
}

function program(source) {
  const { gl, programs } = kit;
  if (!programs.has(source)) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, '#version 300 es\nlayout(location=0) in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, source]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.warn('Texture painter:', gl.getShaderInfoLog(s));
    }
    gl.linkProgram(p);
    programs.set(source, gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null);
  }
  return programs.get(source);
}

function draw(source, w, h, set, bands = 1) {
  if (kit === undefined || kit?.gl.isContextLost()) kit = start();
  const p = kit && program(source);
  if (!p) return null;
  const { gl, canvas } = kit;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.useProgram(p);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = (n) => gl.getUniformLocation(p, n);
  gl.uniform2f(at('res'), w, h);
  set(gl, at);
  // Long work goes out in bands, so no single one holds the graphics card for long
  if (bands > 1) gl.enable(gl.SCISSOR_TEST);
  for (let i = 0; i < bands; i++) {
    if (bands > 1) gl.scissor(0, Math.floor((i * h) / bands), w, Math.ceil(h / bands) + 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (bands > 1) gl.flush();
  }
  gl.disable(gl.SCISSOR_TEST);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  // Kept in ordinary memory: a canvas left on the graphics card can be overwritten when the card runs short
  out.getContext('2d', { willReadFrequently: true }).drawImage(canvas, 0, 0);
  return out;
}

/** Each surface is a small program of its own, which starts far sooner than one that holds them all. */
const sources = new Map();
const surfaceOf = (kind) => { if (!sources.has(kind)) sources.set(kind, NOISE + `#define KIND ${KINDS.indexOf(kind)}\n` + SURFACES); return sources.get(kind); };

const KINDS = ['wood', 'planks', 'herringbone', 'plaster', 'tile', 'marble', 'concrete', 'stone', 'brick', 'linen', 'cotton', 'rug', 'leather', 'velvet', 'leaf', 'soil', 'bark', 'boucle', 'rattan', 'metal', 'fine', 'strip', 'flake', 'slabs'];
export const canPaint = (kind) => KINDS.includes(kind);

/** layer: 'map' (tint), 'normal' or 'rough' (green channel, 0.5 = the material's own roughness). */
export const paintSurface = (kind, layer, size, metres) => draw(surfaceOf(kind), size, size, (gl, at) => {
  gl.uniform1i(at('mode'), { map: 0, normal: 1, rough: 2 }[layer]);
  gl.uniform1f(at('metres'), metres);
  const [main, relief] = PHOTO[kind] || [];
  gl.uniform1i(at('photo'), 0);
  gl.uniform1i(at('relief'), 1);
  gl.uniform1f(at('hasPhoto'), bindPhoto(0, main) && bindPhoto(1, relief || main) ? 1 : 0);
});

const PHOTO = { wood: ['wood'], planks: ['wood'], strip: ['wood'], herringbone: ['wood'], brick: ['brick', 'brickN'], rug: ['wool', 'woolN'], leather: ['leather', 'leatherN'], velvet: ['velvet', 'velvetN'] };

function bindPhoto(unit, name) {
  const { gl, uploads } = kit;
  const img = photos.get(name);
  gl.activeTexture(gl.TEXTURE0 + unit);
  if (!img) { gl.bindTexture(gl.TEXTURE_2D, null); return false; }
  if (!uploads.has(name)) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    uploads.set(name, t);
  }
  gl.bindTexture(gl.TEXTURE_2D, uploads.get(name));
  return true;
}

export const paintSky = (sun, dusk, width, grey = 0) => draw(SKY, width, width / 2, (gl, at) => {
  gl.uniform3f(at('sun'), sun.x, sun.y, sun.z);
  gl.uniform1f(at('dusk'), dusk ? 1 : 0);
  gl.uniform1f(at('grey'), grey);
}, 32);
