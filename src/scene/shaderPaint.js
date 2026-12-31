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
const SURFACES = NOISE + `
uniform int kind;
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
    t = clamp(1.0 - c * 0.6, 0.0, 1.0);
    g = c * 0.00016;
    tint = pow(vec3(c), vec3(0.75, 1.0, 1.3)) * 0.92 * (0.80 + 0.30 * h1(id + 23.0));
  }
  tint *= mix(vec3(1.0), vec3(1.03, 0.98, 0.92), h1(id + 31.0));
  vec2 e = min(l, size - l);
  float d = min(e.x, e.y);
  float edge = smoothstep(0.0, 0.0022, d);
  h = g - (1.0 - edge) * 0.0007;
  tint *= mix(0.34, 1.0, smoothstep(0.0003, 0.0014, d));
  rough = 0.92 + t * 0.35;
}
void surface(vec2 uv, out vec3 tint, out float h, out float rough) {
  vec2 m = uv * metres;
  tint = vec3(1.0); h = 0.0; rough = 1.0;
  if (kind == 0) { // wood
    float t; grain(m, vec2(metres), 0.0, t, h);
    tint = woodTint(t); rough = 0.92 + t * 0.3;
    if (hasPhoto > 0.5) { float c = cut(m); tint = pow(vec3(c), vec3(0.75, 1.0, 1.3)) * 0.88; h = c * 0.00014; rough = 1.25 - c * 0.28; }
  } else if (kind == 1) { // planks
    float rows = 16.0, wide = metres / rows, row = floor(uv.y * rows);
    float x = fract(uv.x - h1(vec2(row, 5.0)));
    float cut = 0.42 + 0.16 * h1(vec2(row, 9.0));
    bool a = x < cut;
    vec2 size = vec2((a ? cut : 1.0 - cut) * metres, wide);
    boardAt(vec2((a ? x : x - cut) * metres, fract(uv.y * rows) * wide), size, vec2(row, a ? 1.0 : 2.0), tint, h, rough);
  } else if (kind == 2) { // herringbone
    float n = 16.0, w = metres / n;
    vec2 g = uv * n, c = floor(g), f = g - c;
    float d = mod(c.x - c.y, 8.0);
    if (d < 4.0) boardAt(vec2(d + f.x, f.y) * w, vec2(4.0, 1.0) * w, vec2(c.y, mod(c.x - d, n)), tint, h, rough);
    else { float k = 7.0 - d; boardAt(vec2(k + f.y, f.x) * w, vec2(4.0, 1.0) * w, vec2(c.x + 40.0, mod(c.y - k, n)), tint, h, rough); }
  } else if (kind == 3) { // plaster
    float roll = fbm(uv * 260.0, vec2(260.0), 3), cloud = fbm(uv * 5.0, vec2(5.0), 4);
    tint = vec3(0.985 + 0.03 * (cloud - 0.5) + 0.02 * (roll - 0.5));
    h = roll * 0.00055 + cloud * 0.0006;
  } else if (kind == 4) { // tile, 60 cm
    vec2 g = uv * 2.0, c = floor(g), l = (g - c) * metres * 0.5;
    vec2 e = min(l, metres * 0.5 - l);
    float d = min(e.x, e.y), s = h1(c + 7.0);
    vec2 q = uv + vec2(s, h1(c + 19.0));
    float cl = fbm(uv * 6.0 + floor(q * 40.0), FREE, 5);
    float vein = 1.0 - smoothstep(0.0, 0.05, abs(fbm(uv * 5.0 + floor(q.yx * 60.0), FREE, 5) - 0.5));
    float sp = vn(uv * 700.0, vec2(700.0));
    tint = vec3(1.0, 0.995, 0.985) * (0.9 + 0.14 * cl + 0.05 * (s - 0.5) + 0.05 * (sp - 0.5) - 0.07 * vein);
    float grout = 1.0 - smoothstep(0.0012, 0.0019, d);
    tint = mix(tint, vec3(0.68, 0.66, 0.63) * (0.9 + 0.2 * sp), grout);
    h = smoothstep(0.0012, 0.0045, d) * 0.0009 + (cl - 0.5) * 0.0002 * (1.0 - grout);
    rough = mix(0.85 + 0.4 * cl, 2.4, grout);
  } else if (kind == 5) { // marble
    vec2 w = vec2(fbm(uv * 3.0, vec2(3.0), 5), fbm(uv * 3.0 + 1.0, vec2(3.0), 5)) - 0.5;
    float a = abs(fbm(uv * 2.0 + w * 1.7, vec2(2.0), 6) - 0.5), b = abs(fbm(uv * 5.0 + w * 2.6, vec2(5.0), 6) - 0.48);
    float big = (1.0 - smoothstep(0.0, 0.035, a)) * 0.55 + (1.0 - smoothstep(0.0, 0.13, a)) * 0.18;
    float fine = (1.0 - smoothstep(0.0, 0.022, b)) * 0.28;
    float cl = fbm(uv * 4.0, vec2(4.0), 5);
    tint = mix(vec3(1.02) - 0.1 * (1.0 - cl), vec3(0.52, 0.53, 0.56), clamp(big + fine * cl * 1.5, 0.0, 0.8));
    rough = 0.9 + 0.5 * big;
  } else if (kind == 6 || kind == 7) { // concrete, stone
    float cl = fbm(uv * 4.0, vec2(4.0), 6), mid = fbm(uv * 30.0, vec2(30.0), 4), sp = vn(uv * 420.0, vec2(420.0));
    float hole = kind == 6 ? smoothstep(0.9, 0.96, vn(uv * 90.0, vec2(90.0))) * smoothstep(0.45, 0.7, vn(uv * 9.0, vec2(9.0))) : 0.0;
    tint = vec3(0.86 + 0.24 * cl + 0.08 * (mid - 0.5) + 0.07 * (sp - 0.5) - hole * 0.28);
    h = -hole * 0.0012 + mid * 0.0004;
    rough = 0.75 + 0.5 * cl;
  } else if (kind == 8) { // brick, coloured itself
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
  } else if (kind <= 11) { // woven: linen, cotton, rug
    float n = kind == 9 ? 160.0 : kind == 10 ? 200.0 : 44.0;
    vec2 wob = (vec2(fbm(uv * 10.0, vec2(10.0), 3), fbm(uv * 10.0 + 0.5, vec2(10.0), 3)) - 0.5) * (kind == 9 ? 1.1 : 0.5);
    vec2 g = uv * n + wob, c = floor(g), f = g - c - 0.5; c = mod(c, n);
    bool warpUp = mod(c.x + c.y, 2.0) < 0.5;
    float across = warpUp ? f.x : f.y, along = warpUp ? f.y : f.x, id = warpUp ? c.x : c.y + 500.0;
    float prof = sqrt(max(0.0, 1.0 - 3.9 * across * across)), hump = 0.5 + 0.5 * cos(along * 6.28318);
    float ply = 0.5 + 0.5 * sin((along * 2.0 + across * 3.0) * 6.28318);
    float slub = h1(vec2(id, 3.0)), hh = prof * (0.5 + 0.5 * hump), fuzz = vn(uv * 512.0, vec2(512.0));
    float vary = kind == 9 ? 0.20 : kind == 10 ? 0.07 : 0.16;
    tint = vec3(0.70 + 0.27 * hh + vary * (slub - 0.5) + 0.05 * (ply - 0.5) + 0.08 * (fuzz - 0.5) + 0.10 * (fbm(uv * 6.0, vec2(6.0), 4) - 0.5));
    h = (hh + ply * 0.10 + fuzz * 0.18) * (metres / n) * (kind == 11 ? 0.42 : 0.24);
  } else { // leather: pebbled cells with fine creases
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
  }
}
void main() {
  vec2 uv = gl_FragCoord.xy / res;
  vec3 t; float h, r;
  if (hasPhoto > 0.5 && kind >= 8) { // photographed as it is: cloth, leather, brick
    vec3 c = texture(photo, uv).rgb;
    if (mode == 1) { vec3 n = texture(relief, uv).xyz * 2.0 - 1.0; outColor = vec4(normalize(vec3(n.xy * (kind == 11 ? 3.5 : 2.0), n.z)) * 0.5 + 0.5, 1.0); return; }
    if (mode == 2) { outColor = vec4(1.0, clamp(0.72 - 0.4 * c.r, 0.0, 1.0), 0.0, 1.0); return; }
    outColor = vec4(kind == 8 ? c : clamp(pow(c / 0.588, vec3(kind == 13 ? 3.0 : kind == 11 ? 2.6 : 1.3)) * 0.84, 0.0, 1.0), 1.0); return;
  }
  surface(uv, t, h, r);
  if (mode == 0) { outColor = vec4(clamp(t, 0.0, 1.0), 1.0); return; }
  if (mode == 2) { outColor = vec4(1.0, clamp(r * 0.5, 0.0, 1.0), 0.0, 1.0); return; }
  vec2 e = 1.0 / res; vec3 q; float hx, hy, z;
  surface(uv + vec2(e.x, 0.0), q, hx, z); surface(uv + vec2(0.0, e.y), q, hy, z);
  vec3 n = normalize(vec3((h - hx) / (e.x * metres), (h - hy) / (e.y * metres), 1.0));
  outColor = vec4(n * 0.5 + 0.5, 1.0);
}`;

/** Nothing but sky: sun, high wisps and lit cumulus above, a sea of cloud below the horizon. */
const SKY = NOISE + `
uniform vec3 sun;
uniform float dusk;
float billow(vec2 p) {
  vec2 w = vec2(fbm(p * 0.8, FREE, 4), fbm(p * 0.8 + 37.0, FREE, 4)) - 0.5;
  p += w * 0.5;
  float s = 0.0, a = 0.5, k = 0.0;
  for (int i = 0; i < 7; i++) { float v = vn(p, FREE); s += a * (i < 2 ? v : 1.0 - abs(v * 2.0 - 1.0)); k += a; p = p * 2.07 + 11.3; a *= 0.5; }
  return s / k;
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
  // Haze where the two layers meet
  vec3 haze = mix(mix(vec3(0.84, 0.90, 0.95), vec3(1.0, 0.94, 0.83), toSun * toSun * 0.8), low, dusk);
  col = mix(col, haze, exp(-y * 22.0) * 0.8);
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

function draw(source, w, h, set) {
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
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d').drawImage(canvas, 0, 0);
  return out;
}

const KINDS = ['wood', 'planks', 'herringbone', 'plaster', 'tile', 'marble', 'concrete', 'stone', 'brick', 'linen', 'cotton', 'rug', 'leather', 'velvet'];
export const canPaint = (kind) => KINDS.includes(kind);

/** layer: 'map' (tint), 'normal' or 'rough' (green channel, 0.5 = the material's own roughness). */
export const paintSurface = (kind, layer, size, metres) => draw(SURFACES, size, size, (gl, at) => {
  gl.uniform1i(at('kind'), KINDS.indexOf(kind));
  gl.uniform1i(at('mode'), { map: 0, normal: 1, rough: 2 }[layer]);
  gl.uniform1f(at('metres'), metres);
  const [main, relief] = PHOTO[kind] || [];
  gl.uniform1i(at('photo'), 0);
  gl.uniform1i(at('relief'), 1);
  gl.uniform1f(at('hasPhoto'), bindPhoto(0, main) && bindPhoto(1, relief || main) ? 1 : 0);
});

const PHOTO = { wood: ['wood'], planks: ['wood'], herringbone: ['wood'], brick: ['brick', 'brickN'], rug: ['wool', 'woolN'], leather: ['leather', 'leatherN'], velvet: ['velvet', 'velvetN'] };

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

export const paintSky = (sun, dusk, width) => draw(SKY, width, width / 2, (gl, at) => {
  gl.uniform3f(at('sun'), sun.x, sun.y, sun.z);
  gl.uniform1f(at('dusk'), dusk ? 1 : 0);
});
