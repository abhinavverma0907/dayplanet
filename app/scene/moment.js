// moment.js: the moments that fly over the page.
//   complete(): a ticked check flares, shatters, and its pieces stream into the day core.
//   dissolve(): the words just typed turn to dust, from their real glyph pixels, and the dust forms the new arc.
//   comet():    one bright head with a long trail, for a task that moves to another place.
//   nova():     the supernova when the whole day is done.
// Raw WebGL2 on its own overlay canvas above the page. Every position is a pure function of (seed, time) in the vertex shader, so
// the CPU only sets a few uniforms per frame. The canvas exists only from the first use and is hidden, with no loop, when idle.
// Also here: rollNumber(), the 3D odometer for the percentage.

const COUNT = 1400, STRANDS = 26, SEG = 56;   // particles, light threads, pieces per thread
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- shaders ---------- */

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes, uFrom, uTo; uniform float uT, uR, uSide, uDark; uniform vec3 uColor;
const float TAU = 6.2831853;
float hash(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
vec4 clip(vec2 p) { return vec4(p.x / uRes.x * 2. - 1., 1. - p.y / uRes.y * 2., 0., 1.); }
vec3 hue(vec3 c, float a) { const vec3 k = vec3(.57735); float q = cos(a); return max(c * q + cross(k, c) * sin(a) + k * dot(k, c) * (1. - q), 0.); }
vec2 bez(vec2 a, vec2 b, vec2 c, vec2 d, float e) { float i = 1. - e; return i*i*i * a + 3.*i*i*e * b + 3.*i*e*e * c + e*e*e * d; }
// A soft light sprite of radius r whose tail is L px long, against its velocity v. For the fragment shader DUST_F.
#define SPRITE_OUT out vec2 vP; flat out vec2 vL; flat out vec3 vC; flat out float vHot;
#define SPRITE(p, v, r, L) { float sp_ = length(v), pad_ = (r) * 3.4; vec2 d_ = sp_ > 1. ? (v) / sp_ : vec2(1., 0.), k_ = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; vP = k_ * vec2((L) + pad_, pad_); vL = vec2(L, r); gl_Position = vHot < .004 ? vec4(2., 2., 0., 1.) : clip((p) - d_ * (L) + d_ * vP.x + vec2(-d_.y, d_.x) * vP.y); }
`;
// The flight path of COMPLETE, shared by particles and light threads.
const PATH = COMMON + `
// The tick itself, y down, 22 px wide.
vec2 tick(float u) { return 22. * (u < .34 ? mix(vec2(-.5, .02), vec2(-.15, .36), u / .34) : mix(vec2(-.15, .36), vec2(.5, -.36), (u - .34) / .66)); }

struct Seed { float along, ang, reach, go, come, strand, loose; vec2 jit; };

// Position (px, y down) at time t. depth: -1..1, near is bigger. e: progress 0..1 along the stream, above 1 when it circles the core.
vec2 fly(Seed s, float t, out float depth, out float e) {
  vec2 d = uTo - uFrom; float D = max(length(d), 1.), near = clamp(D / 420., .35, 1.);
  // 1. the tick, then a burst with drag; the pieces keep the side of the tick they came from
  vec2 home = tick(s.along) + s.jit * 1.1;
  float tb = max(t - .1, 0.), out1 = 1. - exp(-6.5 * tb);
  vec2 dir = normalize(vec2(cos(s.ang), sin(s.ang)) + home / 22.);
  vec2 p = home * (1. + .16 * smoothstep(0., .1, t)) + dir * s.reach * near * out1;
  float ph = s.ang * 3. + s.along * 5.;
  p += out1 * (10. + .22 * s.reach) * near * vec2(sin(p.y * .021 + t * 4.2 + ph * .3), cos(p.x * .023 - t * 3.7 + ph * .3));   // curl
  p += uFrom; p.y -= 16. * out1 * near;
  depth = sin(ph + t * 3.); e = 0.;
  if (s.loose > .5 || t <= s.go) return p;
  // 2. the stream: a curve that leaves sideways and joins the corona along its tangent
  float side = s.strand > 5.5 ? -uSide : uSide, u = (t - s.go) / (s.come - s.go), h = min(u, 1.);
  e = h * h * (.6 + .4 * h);
  vec2 dn = d / D, n = vec2(-dn.y, dn.x) * side;                                       // the side this stream swings to
  float rad = uR * (1. + s.jit.x * .05), a0 = acos(clamp(rad / D, 0., .95)) * .92;
  vec2 back = rot(-dn, -side * a0);                                                    // from the centre to the joining point
  vec2 tang = vec2(back.y, -back.x) * side; if (dot(tang, dn) < 0.) tang = -tang;
  vec2 E = uTo + back * rad;
  vec2 c1 = uFrom + n * D * .42 + dn * D * .06 + s.jit * 14. * near, c2 = E - tang * D * .36;
  float i = 1. - e; vec2 b = i*i*i * p + 3.*i*i*e * c1 + 3.*i*e*e * c2 + e*e*e * E;
  vec2 v = normalize(3.*i*i*(c1 - p) + 6.*i*e*(c2 - c1) + 3.*e*e*(E - c2) + 1e-4), w = vec2(-v.y, v.x);
  float env = sin(3.14159 * pow(e, .8)), tw = s.strand * TAU / 5. + e * 8.5 + t * 2.;  // strands twist round each other
  b += w * env * near * (sin(tw) * (18. + D * .05) + s.jit.y * 7.);
  depth = mix(depth, cos(tw), smoothstep(0., .25, e));
  // 3. round the corona, slowing down, while the core drinks it
  if (u > 1.) {
    float o = (t - s.come), sw = 2.1 * (1. - exp(-6. * o)), turn = sign(back.x * tang.y - back.y * tang.x);
    b = uTo + rot(back, turn * sw) * rad * (1. - .10 * smoothstep(0., .4, o)); e = 1. + o;
  }
  return b;
}
`;

const DUST_V = PATH + `
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec2 c;
out vec2 vP; flat out vec2 vL; flat out vec3 vC; flat out float vHot;
void main() {
  float kind = b.x < .60 ? 0. : b.x < .93 ? 1. : 2.;                                   // dust, spark, ember
  float late = pow(a.w, 1.7);
  Seed s = Seed(a.x, a.y * TAU, mix(14., kind > 1.5 ? 120. : 215., pow(a.z, 1.7)), .27 + .17 * late + .05 * b.y, .80 + .42 * late + .05 * b.y,
    b.z < .13 ? 6. : floor(b.w * 5.), b.z > .90 ? 1. : 0., c);
  float z, e, z2, e2; vec2 p = fly(s, uT, z, e), q = fly(s, uT - .011, z2, e2), v = (p - q) / .011; float sp = length(v);
  float seen = smoothstep(0., .03, uT) * (e > 1. ? 1. - smoothstep(.02, .34, e - 1.) : 1.);
  if (s.loose > .5) seen *= 1. - smoothstep(.35, 1.05 + .3 * b.y, uT);
  float r = kind < .5 ? mix(.75, 1.35, b.y) : kind < 1.5 ? mix(.8, 1.3, b.y) : mix(2.1, 4.2, b.y);
  r *= 1. + .35 * z; r = mix(min(r, 1.15), r, smoothstep(.06, .2, uT));
  float L = min(sp * (kind < .5 ? .006 : kind < 1.5 ? .024 : .009), kind < 1.5 ? 40. : 16.) * .5;
  float pad = r * 3.4; vec2 dir = sp > 1. ? v / sp : vec2(1., 0.), corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vP = corner * vec2(L + pad, pad); vL = vec2(L, r);
  gl_Position = seen < .004 ? vec4(2., 2., 0., 1.) : clip(p - dir * L + dir * vP.x + vec2(-dir.y, dir.x) * vP.y);
  float cool = smoothstep(.08, .55, uT), white = mix(.6, b.y > .86 ? .7 : .04, cool) * mix(.35, 1., uDark);
  vC = mix(hue(uColor, c.x * mix(.46, .34, uDark)), vec3(1.), white);
  float flare = mix(.07, 1., smoothstep(.10, .30, uT)) * mix(1., .62, smoothstep(.2, .9, e));   // all pieces overlap in the tick and in the stream: keep the sum in range
  vHot = seen * flare * (kind < .5 ? .75 : kind < 1.5 ? 1.05 : 1.35) * (1. + .3 * z) / (1. + L * .035);
}`;
const DUST_F = `#version 300 es
precision highp float; in vec2 vP; flat in vec2 vL; flat in vec3 vC; flat in float vHot; uniform float uDark; out vec4 o;
void main() {
  float d = length(vec2(max(abs(vP.x) - vL.x, 0.), vP.y)) / vL.y, tail = vL.x > 1. ? mix(.12, 1., smoothstep(-vL.x, vL.x, vP.x)) : 1.;
  float core = exp(-d * d * 1.5), halo = .2 * max(exp(-d * 1.15) - .02, 0.);
  o = vec4((vC * (core + halo) + vec3(.38 * uDark) * core * core * core) * vHot * tail, 0.);
}`;

// Threads of light: each is one path drawn as a tapering strip from its head back through the last quarter second.
const THREAD_V = PATH + `
out float vX; flat out vec3 vC; out float vA;
void main() {
  float id = float(gl_InstanceID) + 1., f = float(gl_VertexID >> 1) / ${SEG}., sd = float(gl_VertexID & 1) * 2. - 1.;
  float h1 = hash(id), h2 = hash(id + 40.), h3 = hash(id + 80.), h4 = hash(id + 120.);
  Seed s = Seed(h1, (id / ${STRANDS}. + h2 * .05) * TAU, 40. + 120. * h3, .27 + .10 * h4, .80 + .28 * h4 * h4, mod(id, 9.) < 1. ? 6. : mod(id, 5.), 0., vec2(h2, h3) * 2. - 1.);
  float len = .10 + .15 * h3, t = max(uT - f * len, .1), z, e, z2, e2;
  vec2 p = fly(s, t, z, e), q = fly(s, t - .006, z2, e2), v = p - q; float m = length(v); v = m > .001 ? v / m : vec2(1., 0.);
  float w = mix(3.2, 8.5, h2 * h2) * (1. - .75 * f) * (1. + .4 * z);
  vX = sd; gl_Position = clip(p + vec2(-v.y, v.x) * w * sd);
  float seen = smoothstep(.1, .16, uT) * (e > 1. ? 1. - smoothstep(0., .30, e - 1.) : 1.) * mix(.55, 1., smoothstep(0., .3, e));
  vA = seen * pow(1. - f, 1.4) * mix(.45, 1.15, h4) * (1. + .3 * z) * step(.101, uT - f * len + .02);
  vC = mix(hue(uColor, (h1 - .5) * .75), vec3(1.), (h2 > .75 ? .5 : .08) * mix(.3, 1., uDark));
}`;
const THREAD_F = `#version 300 es
precision highp float; in float vX; flat in vec3 vC; in float vA; uniform float uDark; out vec4 o;
void main() { float x = vX * vX; o = vec4((vC * (exp(-x * 26.) * 1.1 + .16 * exp(-x * 5.) * (1. - x)) + .4 * uDark * exp(-x * 60.)) * vA, 0.); }`;

// Soft light: 0 the flare and the ring at the check, 1 the swell where the stream joins the core.
const GLOW_V = PATH + `
out vec2 vP; flat out float vM;
void main() {
  vM = float(gl_InstanceID); vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float size = vM < .5 ? 130. : max(uR * .9, 60.);
  Seed s = Seed(.5, 0., 0., .3, .8, 0., 0., vec2(0.)); float z, e; vec2 at = vM < .5 ? uFrom : fly(s, .8, z, e);
  vP = k * size; gl_Position = clip(at + vP);
}`;
const GLOW_F = `#version 300 es
precision highp float; in vec2 vP; flat in float vM; uniform float uT, uR, uDark; uniform vec3 uColor; out vec4 o;
float seg(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, l = b - a; return length(q - l * clamp(dot(q, l) / dot(l, l), 0., 1.)); }
void main() {
  float d = length(vP); vec3 c = vec3(0.);
  if (vM < .5) {
    float t = max(uT - .08, 0.), g = 1. - exp(-5. * t), r = 9. + 92. * g, w = 1.2 + 5. * g, x = (d - r) / w, fade = smoothstep(0., .03, t) * pow(max(1. - t / .62, 0.), 1.7);
    c += mix(uColor, vec3(1.), .35 * uDark * (1. - g)) * (exp(-x * x) * 1.1 + .22 * exp(-abs(d - r) / (w * 3.)) * step(d, r + w * 3.)) * fade;
    // the tick itself, white hot, swelling, then cracking into pieces that drift apart
    float cr = smoothstep(.085, .19, uT), f = smoothstep(0., .05, uT) * (1. - cr); vec2 cell = floor((vP + 60.) / 3.6), k = vP / (1. + .35 * smoothstep(0., .1, uT) + .9 * cr);
    k += (fract(sin(cell * mat2(12.9, 78.2, 39.3, 11.1)) * 43758.5) - .5) * 9. * cr;
    float q = min(seg(k, vec2(-11., .5), vec2(-3.3, 7.9)), seg(k, vec2(-3.3, 7.9), vec2(11., -7.9)));
    c += (uColor * (1.5 * exp(-q * q * .16) + .5 * exp(-q * .2)) + vec3(2.6 * uDark) * exp(-q * q * .55)) * f;
    c += uColor * .5 * exp(-d / 15.) * smoothstep(.02, .1, uT) * (1. - smoothstep(.12, .45, uT)) * smoothstep(130., 60., d);
  } else {
    float R = max(uR * .9, 60.), k = d / R, f = smoothstep(.74, 1.0, uT) * (1. - smoothstep(1.05, 1.6, uT));
    c += (uColor * exp(-k * 5.) * .8 + vec3(.25 * uDark) * exp(-k * k * 60.)) * f * smoothstep(1., .5, k);
  }
  o = vec4(c, 0.);
}`;

const FULL_V = `#version 300 es
out vec2 uv; void main() { uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;
const BLUR_F = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D uTex; uniform vec2 uDir; out vec4 o;
void main() { vec4 c = texture(uTex, uv) * .227; c += (texture(uTex, uv + uDir * 1.385) + texture(uTex, uv - uDir * 1.385)) * .316; c += (texture(uTex, uv + uDir * 3.231) + texture(uTex, uv - uDir * 3.231)) * .0703; o = c; }`;
// Light to pixels. Dark page: film curve, added over the page. White page: added light would vanish, so the light becomes
// a saturated ink whose cover grows with the energy.
const OUT_F = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D uTex, uB1, uB2; uniform float uDark, uBloom; out vec4 o;
void main() {
  vec3 c = texture(uTex, uv).rgb + uBloom * mix(.55, 1., uDark) * (texture(uB1, uv).rgb * .5 + texture(uB2, uv).rgb * .5);
  float m = max(c.r, max(c.g, c.b)); if (m < .002) discard;
  float n = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
  if (uDark > .5) { c = mix(c / m, vec3(1.), .9 * smoothstep(1.6, 7., m)) * (1. - exp(-m * 1.25)); c = max(c + n * smoothstep(0., .02, m), 0.); o = vec4(c, .5 * max(c.r, max(c.g, c.b))); }
  else { vec3 h = c / m; float lo = min(h.r, min(h.g, h.b)); h = clamp((h - lo * .75) / (1. - lo * .75 + 1e-3), 0., 1.); h = mix(h * mix(1., .74, dot(h, vec3(.2, .7, .1))), vec3(1.), .72 * smoothstep(1.2, 4., m)); float a = clamp((1. - exp(-m * 1.7)) * .92 + n * 2., 0., 1.); o = vec4(h * a, a); }
}`;

/* ---------- shaders: dissolve ---------- */
// One grain. h: its glyph pixel, from the middle of the text. xn: 0..1 along the words. The front eats the words from left to right.
const WAFT = COMMON + `
uniform vec2 uLand[9]; uniform float uSpread; uniform vec3 uInk;
float leaves(float xn, float rnd) { return .09 + .30 * xn + .08 * rnd; }
vec2 waft(vec2 h, float xn, vec4 b, vec2 c, float t, out float e) {
  float go = leaves(xn, b.x), order = mix(xn, b.y, .4), come = .76 + .36 * order, tb = max(t - go, 0.), o = 1. - exp(-10. * tb * tb), plume = .35 + 1.5 * pow(.5 + .5 * sin(h.x * .061 + uFrom.x), 2.), D = max(distance(uTo, uFrom), 1.), near = clamp(D / 420., .35, 1.);
  // 1. the letter loosens and rises like dust in a draught
  vec2 p = uFrom + h + vec2(sin(h.y * .16 + h.x * .021 + t * 4.) * 13. + c.x * 16., -(8. + 80. * b.z * b.z) * plume + cos(h.x * .035 - t * 3.) * 10. + c.y * 7.) * o * near;
  float u = clamp((t - go) / (come - go), 0., 1.); e = u * u * (.22 + .78 * u); if (u <= 0.) return p;
  // 2. it gathers into a stream, in strands that twist, and lands spread along the new arc
  vec2 E = uTo + c * 5.; if (uSpread > .5) { float k = order * 7.999; int i = int(k); E = mix(uLand[i], uLand[i + 1], fract(k)) + c * 3.5; }
  vec2 dn = (uTo - uFrom) / D, n = vec2(-dn.y, dn.x) * uSide, m = uFrom + vec2(h.x * .30, h.y);
  vec2 c1 = m + n * D * .20 + vec2(0., -70.) * near, c2 = E - dn * D * .26 + n * D * .16, q = bez(p, c1, c2, E, e), v = normalize(bez(p, c1, c2, E, min(e + .02, 1.02)) - q + 1e-4);
  float env = sin(3.14159 * pow(e, .85)), k = floor(b.w * 4.) * TAU / 4. + e * 7. + t * 2.;
  q += vec2(-v.y, v.x) * env * near * (sin(k) * (9. + D * .026) + c.x * 6.);
  return u >= 1. ? q + c * 10. * (t - come) : q;
}
float landed(float xn, vec4 b, float t) { return t - (.76 + .36 * mix(xn, b.y, .4)); }
`;
const GRAIN_V = WAFT + `
layout(location=0) in vec4 a; layout(location=1) in vec4 b; layout(location=2) in vec2 c;
SPRITE_OUT
void main() {
  float e, e2, t0 = leaves(a.z, b.x), age = uT - t0, off = landed(a.z, b, uT); vec2 p = waft(a.xy, a.z, b, c, uT, e), v = (p - waft(a.xy, a.z, b, c, uT - .011, e2)) / .011; float sp = length(v);
  float big = b.z > .94 ? 1. : 0., r = mix(.62, mix(.85, 1.35, b.w) + 1.5 * big, smoothstep(0., .3, age)), L = min(sp * .015, 30.) * .5;
  float hot = step(0., age) * a.w * (off > 0. ? (1. + .8 * exp(-off * 14.)) * (1. - smoothstep(.10, .42, off)) : 1.);
  vHot = hot * mix(.42, .95, smoothstep(.03, .3, age)) * mix(1., .55, smoothstep(.15, .7, e)) / (1. + L * .03);
  vec3 k = hue(uColor, c.x * .36); vC = uDark > .5 ? mix(mix(uInk, k, smoothstep(.02, .24, age)), vec3(1.), b.y > .88 ? .6 : .05) : k;
  SPRITE(p, v, r, L)
}`;
const WISP_V = WAFT + `
out float vX; flat out vec3 vC; out float vA; uniform vec2 uSize, uSpan;
void main() {
  float id = float(gl_InstanceID) + 1., f = float(gl_VertexID >> 1) / ${SEG}., sd = float(gl_VertexID & 1) * 2. - 1., x = hash(id), e, e2; vec4 b = vec4(hash(id + 30.), hash(id + 60.), hash(id + 90.), hash(id + 120.)); vec2 c = vec2(b.z, b.y) - .5, h = vec2((mix(uSpan.x, uSpan.y, x) - .5) * uSize.x, 0.);
  float t = max(uT - f * (.09 + .13 * b.z), leaves(x, b.x)); vec2 p = waft(h, x, b, c, t, e), v = p - waft(h, x, b, c, t - .006, e2); float m = length(v); v = m > .001 ? v / m : vec2(1., 0.);
  vX = sd; gl_Position = clip(p + vec2(-v.y, v.x) * sd * mix(2.6, 6., b.y * b.y) * (1. - .7 * f));
  vA = pow(1. - f, 1.4) * mix(.3, .8, b.w) * smoothstep(.04, .3, e) * (1. - smoothstep(0., .22, landed(x, b, uT))); vC = mix(hue(uColor, (x - .5) * .7), vec3(1.), .12 * uDark);
}`;
// The words themselves, in their own ink, drawn straight on the page until the front has passed.
const WORDS_V = WAFT + `
uniform vec2 uSize; out vec2 vQ; void main() { vQ = vec2(gl_VertexID & 1, gl_VertexID >> 1); gl_Position = clip(uFrom + (vQ - .5) * uSize); }`;
const WORDS_F = `#version 300 es
precision highp float; in vec2 vQ; uniform sampler2D uTex; uniform vec2 uSize, uSpan; uniform float uT, uDark; uniform vec3 uInk, uColor; out vec4 o;
void main() {
  float a = texture(uTex, vQ).a, xn = clamp((vQ.x - uSpan.x) / max(uSpan.y - uSpan.x, .001), 0., 1.), n = fract(sin(dot(floor(vQ * uSize / 1.4), vec2(12.9898, 78.233))) * 43758.5453);
  float left = .09 + .30 * xn + .08 * n - uT, near = exp(-max(left, 0.) * 22.);
  o = vec4(mix(uInk, mix(uColor, vec3(1.), .45 * uDark), near * .9), 1.) * a * smoothstep(-.012, .012, left);
}`;

/* ---------- shaders: comet ---------- */
const ORBIT = COMMON + `
uniform float uMs;
// The curve at time t: it leaves gently, flies fast and arrives almost at full speed.
vec2 comet(float t, out float x) {
  x = clamp(t / uMs, 0., 1.); float e = mix(x * x, x * x * (3. - 2. * x), .55), D = max(distance(uFrom, uTo), 1.); vec2 dn = (uTo - uFrom) / D, n = vec2(-dn.y, dn.x) * uSide;
  return bez(uFrom, uFrom + n * D * .30 + dn * D * .06, uTo + n * D * .24 - dn * D * .30, uTo, e);
}
`;
const TAIL_V = ORBIT + `
out float vX; flat out vec3 vC; out float vA;
void main() {
  float id = float(gl_InstanceID), f = float(gl_VertexID >> 1) / ${SEG}., sd = float(gl_VertexID & 1) * 2. - 1., x, x2, len = uMs * (id < 1. ? .55 : mix(.28, .62, hash(id)));
  float t = max(uT - f * len, 0.); vec2 p = comet(t, x), v = p - comet(t - .004, x2); if (length(v) < .001) v = comet(t + .004, x2) - p; v = normalize(v + 1e-5); vec2 n = vec2(-v.y, v.x);
  // the thin strands wind round the main tail and open up behind the head
  if (id > .5) p += n * sin(id * 1.257 + t * 13. + f * 3.) * (2. + 15. * f) * sin(3.14159 * min(x * 1.05, 1.)) * (.5 + .7 * hash(id + 9.));
  float w = id < 1. ? 15. * pow(1. - f, .8) + 1. : mix(2.6, 5., hash(id + 5.)) * (1. - .6 * f);
  vX = sd; gl_Position = clip(p + n * w * sd); vA = (id < 1. ? 1.15 * pow(1. - f, 1.7) : .62 * pow(1. - f, 1.2)) * smoothstep(0., .08, uT / uMs) * step(.0001, uT - f * len) * (1. - smoothstep(0., len * .95, uT - uMs));
  vC = mix(hue(uColor, id < 1. ? 0. : (hash(id + 3.) - .5) * .8), vec3(1.), .35 * uDark * (id < 1. ? 1. - f : .2));
}`;
const SPARK_V = ORBIT + `
SPRITE_OUT
void main() {
  float id = float(gl_InstanceID) + 1., h1 = hash(id), h2 = hash(id + 300.), h3 = hash(id + 600.), h4 = hash(id + 900.), end = step(.72, h1), born = end > .5 ? uMs : uMs * (.04 + .94 * h2), age = uT - born, life = .22 + .42 * h3, x, x2;
  vec2 p = comet(born, x), v0 = (p - comet(born - .008, x2)) / .008, d = vec2(cos(h4 * TAU), sin(h4 * TAU));                                    // most are shed on the way, the rest burst out where it lands
  vec2 v = (end > .5 ? d * mix(60., 330., h3) - v0 * .05 : v0 * .16 + d * mix(12., 90., h3 * h3)) * exp(-3.6 * max(age, 0.)); p += v * (exp(3.6 * max(age, 0.)) - 1.) / 3.6 + d * 2.;
  vHot = age < 0. ? 0. : (1. - smoothstep(.3 * life, life, age)) * 1.05; vC = mix(hue(uColor, (h2 - .5) * .7), vec3(1.), (h1 > .5 && h1 < .6 ? .6 : .1) * mix(.3, 1., uDark)); SPRITE(p, v, mix(.8, 1.9, h4 * h4), min(length(v) * .03, 18.) * .5)
}`;
const HEAD_V = ORBIT + `
out vec2 vP; flat out vec2 vD; void main() { float x, x2; vec2 p = comet(uT, x), v = p - comet(uT - .008, x2); vD = length(v) > .01 ? normalize(v) : vec2(1., 0.); vP = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.) * 90.; gl_Position = clip(p + vP); }`;
const HEAD_F = `#version 300 es
precision highp float; in vec2 vP; flat in vec2 vD; uniform float uT, uMs, uDark; uniform vec3 uColor; out vec4 o;
void main() {
  float d = length(vP), on = smoothstep(0., .07, uT), out1 = max(uT - uMs, 0.), a = on * (1. - smoothstep(0., .16, out1)); vec2 q = vec2(dot(vP, vD), dot(vP, vec2(-vD.y, vD.x))); q.x *= q.x < 0. ? .45 : 1.; float k = length(q);
  vec3 c = (uColor * (1.5 * exp(-k * k / 46.) + .55 * exp(-k / 11.)) + vec3(1.9 * uDark) * exp(-k * k / 15.)) * a * smoothstep(90., 50., d);
  float g = 1. - exp(-7. * out1), r = 5. + 46. * g, w = 1.3 + 3. * g, y = (d - r) / w; c += uColor * exp(-y * y) * 1.1 * step(.0001, out1) * pow(max(1. - out1 / .5, 0.), 1.6);
  o = vec4(c, 0.);
}`;

/* ---------- shaders: supernova ---------- */
// 0-.22 s: light falls into the core. Then one burst: a fast outer shell, a slow golden one, clumps and rays, all slowing to a drift.
const STAR = COMMON + `
const float BANG = .22;
float rnd(float n) { uint x = uint(n) * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return float((x >> 22u) ^ x) / 4294967295.; }   // sin() hashes show patterns with thousands of pieces
float span() { return length(uRes); }
vec3 gold() { return vec3(1., .80, .46); }
vec3 ball(float a, float b) { float z = a * 2. - 1., q = sqrt(max(1. - z * z, 0.)); return vec3(q * cos(b * TAU), q * sin(b * TAU), z); }
`;
const SHELL_V = STAR + `
SPRITE_OUT
float id, h1, h2, h3, h4, h5, kind;
vec2 at(float t, out float z) {
  vec3 d = ball(h1, h2); float tb = max(t - BANG, 0.), S = span(), lump = 1. + .11 * sin(d.x * 5.3 + d.y * 3.1) + .09 * sin(d.y * 7.7 - d.z * 6.1) + .05 * sin(d.x * 17. + d.z * 13.);
  if (kind > 1.5) { float g = floor(h1 * 34.); d = normalize(ball(rnd(g + 700.), rnd(g + 800.)) + (vec3(h3, h4, h2) - .5) * .16); }        // clumps thrown out in narrow cones
  float R = kind < .5 ? S * .60 * lump * (.90 + .13 * h3 * h3) * (1. - exp(-2.5 * tb)) : kind < 1.5 ? S * .31 * lump * (.62 + .44 * h3) * (1. - exp(-1.9 * tb)) : S * mix(.16, .66, h5) * (1. - exp(-2.1 * tb));
  z = d.z; vec2 p = d.xy * R / (1. - d.z * R / (S * 2.2));
  p = rot(p, .10 * tb * (kind < .5 ? 1. : -1.4)); p += tb * vec2(sin(p.y * .008 + h3 * 4. + t), cos(p.x * .008 + h4 * 4. - t)) * 15.;             // drift
  if (t < BANG) { float k = t / BANG; k *= k; p = rot(normalize(d.xy + .001) * mix(70., 260., h3) * (1. - k), 1.6 * k); }
  return uTo + p;
}
void main() {
  id = float(gl_InstanceID) + 1.; h1 = rnd(id); h2 = rnd(id + 4001.); h3 = rnd(id + 8003.); h4 = rnd(id + 12007.); h5 = rnd(id + 16001.); float pick = rnd(id + 20011.); kind = pick < .38 ? 0. : pick < .78 ? 1. : 2.;
  float z, z2, tb = uT - BANG; vec2 p = at(uT, z), v = (p - at(uT - .011, z2)) / .011; float sp = length(v);
  float dies = mix(1.45, 2.18, h4), glow = tb < 0. ? smoothstep(0., .1, uT) * .5 * step(pick, .3) : (.72 + 1. * exp(-tb * 5.)) * mix(.10, 1., smoothstep(.02, .26, tb)) * (1. - smoothstep(dies * .5, dies, tb));
  // near the core all pieces overlap, and the page must stay readable: thin the light there
  glow *= mix(.25, 1., smoothstep(20., 200., distance(p, uTo)));
  float r = mix(.85, 1.7, h4) + (h5 > .955 ? 2.1 : 0.); r *= 1. + .45 * z;
  vec3 k = kind < .5 ? hue(uColor, (h3 - .5) * .9) : kind < 1.5 ? mix(gold(), uColor, .25 * h3) : mix(gold(), hue(uColor, .5), step(.6, h5));
  vC = mix(k, vec3(1.), (h5 > .9 ? .7 : .08) * mix(.2, 1., uDark)); vHot = glow; SPRITE(p, v, r, min(sp * .022, 46.) * .5)
}`;
const RAY_V = STAR + `
out float vX; flat out vec3 vC; out float vA;
void main() {
  float id = float(gl_InstanceID) + 1., f = float(gl_VertexID >> 1), sd = float(gl_VertexID & 1) * 2. - 1., h1 = rnd(id + 50.), h2 = rnd(id + 150.), h3 = rnd(id + 250.), tb = max(uT - BANG, 0.), S = span();
  float a = (id + h1 * .8) / 84. * TAU + .05 * tb * (h2 - .5), far = S * mix(.14, .66, h2 * h2) * (1. - exp(-4.4 * tb)), near = far * (1. - exp(-1.5 * tb)) * .9 + uR * .6 * smoothstep(0., .2, tb);
  vec2 d = vec2(cos(a), sin(a)), p = uTo + d * mix(min(near, far), far, f / 8.); float w = mix(1.6, 4.2, h3 * h3) * (.35 + .65 * sin(3.14159 * min(f / 8. + .15, 1.)));
  vX = sd; gl_Position = clip(p + vec2(-d.y, d.x) * w * sd); vA = smoothstep(0., .06, tb) * pow(max(1. - tb / mix(.8, 1.5, h1), 0.), 1.5) * sin(3.14159 * clamp(f / 8. * .92 + .08, 0., 1.)) * mix(.8, 1.8, h3);
  vC = mix(mix(gold(), hue(uColor, (h1 - .5) * .7), step(.45, h3)), vec3(1.), .25 * uDark);
}`;
const BLAST_V = COMMON + `
out vec2 vP; void main() { vP = (vec2(gl_VertexID & 1, gl_VertexID >> 1)) * uRes; gl_Position = clip(vP); }`;
const BLAST_F = `#version 300 es
precision highp float; in vec2 vP; uniform vec2 uRes, uTo; uniform float uT, uR, uDark; uniform vec3 uColor; out vec4 o;
float noise(float a) { return .5 + .25 * sin(a * 5. + uT) + .15 * sin(a * 11. - uT * 1.7) + .10 * sin(a * 23. + uT * 2.); }
// A shock front: sharp outside, a soft wake inside.
vec3 front(vec2 p, float R, float w, vec3 a, vec3 b) { float d = length(p), x = (d - R) / w, k = noise(atan(p.y, p.x)); return (mix(b, a, smoothstep(-1.5, .6, x)) * (x > 0. ? exp(-x * x * 3.) : exp(x * .55) * .55 + .45 * exp(-x * x * 2.))) * (.35 + .9 * k); }
void main() {
  vec2 p = vP - uTo; float d = length(p), S = length(uRes), tb = max(uT - .22, 0.), pre = smoothstep(0., .2, uT) * (1. - smoothstep(.2, .3, uT)), q; vec3 c = vec3(0.), g = vec3(1., .80, .46);
  c += (g * exp(-d / 26.) + vec3(uDark) * exp(-d * d / 260.)) * pre;                                                       // the last light before it bursts
  float f = smoothstep(0., .07, tb) * exp(-tb * 5.2); c += (mix(g, uColor, smoothstep(0., 260., d)) * exp(-d / (46. + 330. * tb)) * 1.15 + vec3(.9 * uDark) * exp(-d * d / 2600.)) * f;   // one flash, only round the core
  q = 1. - exp(-2.9 * tb); if (tb > 0.) c += front(p, S * .64 * q, 5. + 30. * q, uColor, g) * .85 * pow(max(1. - tb / 1.35, 0.), 1.6);
  vec2 e = p; float s = sin(-.42), k = cos(-.42); e = vec2(k * e.x - s * e.y, s * e.x + k * e.y); e.y *= 2.7; q = 1. - exp(-2.2 * tb); if (tb > 0.) c += front(e, S * .50 * q, 6. + 24. * q, vec3(1., .93, .8), uColor) * .55 * smoothstep(0., .1, tb) * pow(max(1. - tb / 1.5, 0.), 1.7);   // a second, tilted ring gives depth
  o = vec4(c, 0.);
}`;

/* ---------- colour ---------- */
let probe; const seen = new Map();
/** Any CSS colour (or a THREE.Color) as display RGB 0..1, a little more saturated, because light looks paler than paint. */
function rgb(color, vivid = 1.55) {
  const css = color?.getStyle ? color.getStyle() : String(color || "#7f9dff"), key = css + vivid; if (seen.has(key)) return seen.get(key);
  probe ||= Object.assign(document.createElement("canvas"), {width: 1, height: 1}).getContext("2d", {willReadFrequently: true});
  probe.fillStyle = "#7f9dff"; probe.fillStyle = css; probe.fillRect(0, 0, 1, 1);
  const c = [...probe.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255), l = c[0] * .3 + c[1] * .59 + c[2] * .11;
  const out = c.map(v => Math.min(1, Math.max(0, l + (v - l) * vivid))); seen.set(key, out); return out;
}

/* ---------- the moment ---------- */
/** getCentre() -> {x, y} and getRadius() -> px: the core in CSS px from the window's top left. now() -> seconds is for tests. */
export function createMoment({getCentre, getRadius, now = () => performance.now() / 1000} = {}) {
  let canvas, gl, P, T, vaoDust, vaoNone, half, par, raf = 0, bloom = true, cap = 1.5, slow = 0, last = 0, losses = 0, sleep = 0, broken = false, lift = false; const runs = [];
  // name: [vertex shader, fragment shader]. Each is compiled when a moment first needs it.
  const SOURCES = {dust: [DUST_V, DUST_F], thread: [THREAD_V, THREAD_F], glow: [GLOW_V, GLOW_F], blur: [FULL_V, BLUR_F], out: [FULL_V, OUT_F],
    grain: [GRAIN_V, DUST_F], wisp: [WISP_V, THREAD_F], words: [WORDS_V, WORDS_F], tail: [TAIL_V, THREAD_F], spark: [SPARK_V, DUST_F], head: [HEAD_V, HEAD_F],
    shell: [SHELL_V, DUST_F], ray: [RAY_V, THREAD_F], blast: [BLAST_V, BLAST_F]};

  // Compiling is only started here. ready() asks for the result, once the driver has it, so the page never waits for the compiler.
  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.linkProgram(p); return {p, u: null};
  }
  /** True when these programs can be used. Starts them if needed. */
  function ready(names) {
    const all = names.map(k => P[k] ||= program(...SOURCES[k])).filter(x => !x.u); if (!all.length) return true;
    if (par && !all.every(x => gl.getProgramParameter(x.p, par.COMPLETION_STATUS_KHR)) && !gl.isContextLost()) return false;
    for (const x of all) {
      if (!gl.getProgramParameter(x.p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error("moment shader: " + gl.getProgramInfoLog(x.p) + gl.getAttachedShaders(x.p).map(s => gl.getShaderInfoLog(s)).join(""));
      x.u = {}; for (let i = 0, n = gl.getProgramParameter(x.p, gl.ACTIVE_UNIFORMS) || 0; i < n; i++) { const a = gl.getActiveUniform(x.p, i); if (a) x.u[a.name] = gl.getUniformLocation(x.p, a.name); }
    }
    return true;
  }
  function drop() { canvas?.remove(); canvas = gl = T = null; }
  /** Starts building everything. False when WebGL2 is not there. */
  function build() {
    if (broken) return false; if (gl) return true;
    const c = document.createElement("canvas"); c.setAttribute("aria-hidden", "true"); c.dataset.moment = "";
    c.style.cssText = "position:fixed;left:0;top:0;pointer-events:none;z-index:60;display:none";
    const g = c.getContext("webgl2", {alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false}); if (!g) return false;
    canvas = c; gl = g; half = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    // A lost context only costs one frame: the flight is a function of time, so a new canvas carries on where the old one stopped.
    c.addEventListener("webglcontextlost", e => { e.preventDefault(); if (canvas === c) { losses++; drop(); } }, {once: true});
    par = gl.getExtension("KHR_parallel_shader_compile"); P = {};
    const data = new Float32Array(COUNT * 10); let s = 20261222; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < data.length; i++) data[i] = i % 10 > 7 ? rnd() + rnd() + rnd() - 1.5 : rnd();   // the last two are bell shaped, for jitter
    for (let i = 0; i < COUNT; i++) data[i * 10] = (i + data[i * 10]) / COUNT;                           // an even tick, no holes
    vaoNone = gl.createVertexArray(); vaoDust = grains(data).vao; document.body.append(c); return true;
  }
  /** Ten numbers per particle: vec4, vec4, vec2. */
  function grains(data) {
    const vao = gl.createVertexArray(), buf = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [[4, 0], [4, 16], [2, 32]].forEach(([n, off], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, off); gl.vertexAttribDivisor(i, 1); }); return {vao, buf};
  }
  function target(w, h) {
    const tex = gl.createTexture(), fb = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, half ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return {tex, fb, w, h};
  }
  function free() { if (T && gl) for (const t of T.all) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } T = null; }
  function size() {
    const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, cap), w = Math.max(1, Math.round(W * d)), h = Math.max(1, Math.round(H * d));
    if (T && T.w === w && T.h === h) return;
    free(); canvas.width = w; canvas.height = h; canvas.style.width = W + "px"; canvas.style.height = H + "px";
    const q = k => target(Math.max(1, Math.ceil(w / k)), Math.max(1, Math.ceil(h / k)));
    const main = q(1), a = q(4), a2 = q(4), b = q(12), b2 = q(12); T = {w, h, d, main, a, a2, b, b2, all: [main, a, a2, b, b2]};
  }
  // An open modal dialog covers everything in the page. A popover goes above it, still sized to the window (inside the dialog the
  // canvas would be clipped, and moved by the dialog's own scale).
  function raise() {
    const c = canvas, modal = document.querySelector("dialog[open]"); if (!modal || !c?.showPopover) return;
    try { if (c.matches(":popover-open")) c.hidePopover(); c.popover = "manual"; Object.assign(c.style, {margin: 0, padding: 0, border: 0, background: "none", maxWidth: "none", maxHeight: "none", overflow: "hidden"}); c.showPopover(); } catch { /* the page still works, the light stays below */ }
  }
  const lower = () => { if (canvas?.popover) { if (canvas.matches(":popover-open")) canvas.hidePopover(); canvas.popover = null; } };
  const land = r => { if (r.landed) return; r.landed = true; clearTimeout(r.timer); try { r.onImpact?.(); } catch (e) { console.error(e); } };

  function blur(from, to, dx, dy) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.viewport(0, 0, to.w, to.h); gl.bindTexture(gl.TEXTURE_2D, from.tex);
    gl.uniform2f(P.blur.u.uDir, dx / from.w, dy / from.h); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const point = (v, old) => { try { return (typeof v === "function" ? v() : v) || old; } catch { return old; } };   // a missing or failing target: the last known place
  // from: where it starts, kept on its place in the page while that scrolls.
  function use(name, vao, r, t, dark) {
    const {p, u} = P[name]; gl.useProgram(p); gl.bindVertexArray(vao); gl.uniform2f(u.uRes, innerWidth, innerHeight); gl.uniform2f(u.uFrom, r.x + r.sx - scrollX, r.y + r.sy - scrollY); gl.uniform2f(u.uTo, r.seen.x, r.seen.y);
    gl.uniform1f(u.uT, t); gl.uniform1f(u.uR, Math.max(0, (getRadius?.() || 0) * .67)); gl.uniform1f(u.uSide, r.side); gl.uniform1f(u.uDark, dark); gl.uniform3f(u.uColor, ...r.color); return u;
  }
  const strips = (n, count) => gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, n, count), RIBBON = SEG * 2 + 2;
  // Each kind of moment. need: programs. life and impact in seconds. light(): into the HDR buffer. ink(): straight on the page, before the light.
  const KINDS = {
    done: {need: ["glow", "thread", "dust"], life: 1.75, impact: .85, light(r, t, dark, many) {
      use("glow", vaoNone, r, t, dark); strips(4, 2); use("thread", vaoNone, r, t, dark); strips(RIBBON, STRANDS); use("dust", vaoDust, r, t, dark); strips(4, Math.round(COUNT * many));
    }},
    text: {need: ["words", "grain", "wisp"], life: 1.6, impact: .88, open(r) {
      const g = grains(r.data), tex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, r.image);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return {...g, tex};
    }, close(o) { gl.deleteTexture(o.tex); gl.deleteBuffer(o.buf); gl.deleteVertexArray(o.vao); },
    light(r, t, dark) {
      const pts = point(r.spread), arc = new Float32Array(18); if (pts?.length) for (let i = 0; i < 9; i++) { const k = i / 8 * (pts.length - 1), a = pts[Math.floor(k)], b = pts[Math.ceil(k)]; arc[i * 2] = a.x + (b.x - a.x) * (k % 1); arc[i * 2 + 1] = a.y + (b.y - a.y) * (k % 1); }
      for (const [name, vao, n, count] of [["wisp", vaoNone, RIBBON, 16], ["grain", r.own.vao, 4, r.data.length / 10]]) { const u = use(name, vao, r, t, dark); gl.uniform2fv(u["uLand[0]"], arc); gl.uniform1f(u.uSpread, pts?.length ? 1 : 0); gl.uniform3f(u.uInk, ...r.ink); gl.uniform2f(u.uSize, r.w, r.h); gl.uniform2f(u.uSpan, ...r.span); strips(n, count); }
    }, ink(r, t, dark) {
      if (t > .55) return; const u = use("words", vaoNone, r, t, dark); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, r.own.tex); gl.uniform1i(u.uTex, 0); gl.uniform2f(u.uSize, r.w, r.h); gl.uniform2f(u.uSpan, ...r.span); gl.uniform3f(u.uInk, ...r.ink); strips(4, 1);
    }},
    comet: {need: ["tail", "spark", "head"], light(r, t, dark) {                          // life and impact come with each call
      for (const [name, n, count] of [["tail", RIBBON, 8], ["spark", 4, 170], ["head", 4, 1]]) { gl.uniform1f(use(name, vaoNone, r, t, dark).uMs, r.impact); strips(n, count); }
    }},
    nova: {need: ["shell", "ray", "blast"], life: 2.4, impact: .22, light(r, t, dark) {
      for (const [name, n, count] of [["blast", 4, 1], ["ray", 18, 84], ["shell", 4, Math.round((bloom ? 5200 : 2800) * Math.max(.2, Math.min(1, innerWidth * innerHeight / 1.2e6)))]]) { use(name, vaoNone, r, t, dark); strips(n, count); }
    }}
  };
  const shut = r => { if (r.own && r.ctx === gl && gl) KINDS[r.kind].close(r.own); r.own = null; };

  function draw(t0, list = runs) {
    size(); const dark = "dark" in document.documentElement.dataset ? 1 : 0, many = list.length > 2 ? .7 : 1; list = list.filter(r => r.t0 != null);
    for (const r of list) { const k = KINDS[r.kind]; if (k.open && r.ctx !== gl) { r.own = k.open(r); r.ctx = gl; } r.seen = point(r.to, r.seen); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.main.fb); gl.viewport(0, 0, T.w, T.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (const r of list) KINDS[r.kind].light(r, t0 - r.t0, dark, many);
    gl.disable(gl.BLEND); gl.bindVertexArray(vaoNone); gl.activeTexture(gl.TEXTURE0);
    if (bloom) { gl.useProgram(P.blur.p); gl.uniform1i(P.blur.u.uTex, 0); blur(T.main, T.a2, 1.4, 1.4); blur(T.a2, T.a, 1.2, 0); blur(T.a, T.a2, 0, 1.2); blur(T.a2, T.b2, 1.2, 1.2); blur(T.b2, T.b, 1.2, 0); blur(T.b, T.b2, 0, 1.2); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, T.w, T.h); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const r of list) KINDS[r.kind].ink?.(r, t0 - r.t0, dark);
    gl.bindVertexArray(vaoNone); const {p, u} = P.out; gl.useProgram(p);
    [[T.main, u.uTex], [T.a2, u.uB1], [T.b2, u.uB2]].forEach(([t, loc], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(loc, i); });
    gl.uniform1f(u.uDark, dark); gl.uniform1f(u.uBloom, bloom ? 1 : 0); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
  }
  function rest() {
    raf = 0; last = 0; losses = 0; if (canvas) { lower(); canvas.style.display = "none"; }
    clearTimeout(sleep); sleep = setTimeout(() => { if (!runs.length && gl) { free(); canvas.width = canvas.height = 1; } }, 20000);   // give the memory back
  }
  function frame(stamp) {
    raf = 0; const t = now();
    if (losses > 2 || !build()) { runs.splice(0).forEach(land); return rest(); }
    // Each clock starts at the first frame that can draw it, so compiling the first time never eats the opening.
    try { const base = ready(["blur", "out"]); for (const r of runs) if (r.t0 == null && ready(KINDS[r.kind].need) && base) r.t0 = t; }
    catch (e) { console.error(e); broken = true; drop(); runs.splice(0).forEach(land); return rest(); }
    if (!gl || gl.isContextLost() || !["blur", "out"].every(k => P[k].u) || !runs.some(r => r.t0 != null)) { raf = requestAnimationFrame(frame); return; }
    // Too slow for 50 fps: first a coarser canvas, then no bloom. It stays that way for the session.
    if (last && stamp - last < 200) { slow = stamp - last > 21 ? slow + 1 : Math.max(0, slow - .5); if (slow > 14) { slow = 0; if (cap > 1) cap = 1; else bloom = false; } } last = stamp;
    for (const r of [...runs]) if (r.t0 != null) { if (t - r.t0 >= r.impact) land(r); if (t - r.t0 >= r.life) { shut(r); runs.splice(runs.indexOf(r), 1); } }
    if (!runs.length) return rest();
    if (canvas.style.display !== "block" || lift) { canvas.style.display = "block"; if (lift) raise(); lift = false; }
    if (runs.every(r => P && KINDS[r.kind].need.every(k => P[k]?.u) || r.t0 == null)) draw(t); else ready(runs.flatMap(r => KINDS[r.kind].need));   // after a lost context
    raf = requestAnimationFrame(frame);
  }

  /** Adds a run and wakes the loop. False when it cannot be shown: the caller's callback has then been called already. */
  function start(kind, o) {
    const k = KINDS[kind], r = {kind, life: k.life, impact: k.impact, sx: scrollX, sy: scrollY, side: 1, t0: null, ctx: null, own: null, landed: false, ...o};
    r.seen = point(r.to);
    if (reduced() || document.hidden || !r.seen || r.x == null || runs.length > 23) { land(r); return false; }
    // Swing to the side with more room, so the curve stays in view.
    if (!o.side) { const dx = r.seen.x - r.x, dy = r.seen.y - r.y, mx = (r.x + r.seen.x) / 2, my = (r.y + r.seen.y) / 2, off = s => Math.hypot(mx - dy * s * .4 - innerWidth / 2, my + dx * s * .4 - innerHeight / 2); r.side = off(1) <= off(-1) ? 1 : -1; }
    r.timer = setTimeout(land, r.impact * 1000 + 750, r);                                // frames stop in a hidden tab, the result must not
    runs.push(r); clearTimeout(sleep); lift ||= !!document.querySelector("dialog[open]");
    // After the click has been painted: the first use compiles shaders.
    if (!raf) raf = requestAnimationFrame(gl ? frame : () => setTimeout(() => { raf = 0; if (runs.length) frame(performance.now()); }, 0));
    return true;
  }
  /** The text as a picture, and one grain for a fair sample of its inked pixels. */
  function print({rect, text, font}) {
    const k = 2, w = Math.ceil(rect.width), h = Math.ceil(rect.height), c = Object.assign(document.createElement("canvas"), {width: Math.max(1, w * k), height: Math.max(1, h * k)}), g = c.getContext("2d", {willReadFrequently: true});
    g.scale(k, k); g.font = font; g.fillStyle = "#fff"; g.textBaseline = "alphabetic"; const m = g.measureText(text); g.fillText(text, 0, (h + (m.fontBoundingBoxAscent || 12) - (m.fontBoundingBoxDescent || 4)) / 2);
    const px = g.getImageData(0, 0, c.width, c.height).data, ink = []; let lo = 1e9, hi = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 90) { const n = i >> 2, x = n % c.width; ink.push(n); if (x < lo) lo = x; if (x > hi) hi = x; }
    if (!ink.length) return null; const N = Math.min(2500, Math.max(1500, ink.length)), data = new Float32Array(N * 10), rnd = Math.random, bell = () => rnd() + rnd() + rnd() - 1.5;
    for (let i = 0; i < N; i++) { const n = ink[Math.floor((i + rnd()) / N * ink.length)], x = n % c.width, y = Math.floor(n / c.width); data.set([(x + rnd()) / k - w / 2, (y + rnd()) / k - h / 2, (x - lo) / Math.max(1, hi - lo), px[n * 4 + 3] / 255, rnd(), rnd(), rnd(), rnd(), bell(), bell()], i * 10); }
    return {image: c, data, w, h, span: [lo / c.width, (hi + 1) / c.width]};
  }

  return {
    complete({x, y, color, to = getCentre, onImpact} = {}) { start("done", {x, y, color: rgb(color), to, onImpact}); },
    /** The words at rect turn to dust and fly to `to`, landing along `spread`. Points are {x, y} or functions, read every frame. */
    dissolve({rect, text, font = "16px sans-serif", color, ink = "#eef0f6", to = getCentre, spread, onImpact} = {}) {
      const p = !reduced() && rect?.width > 0 && String(text || "").trim() ? print({rect, text: String(text), font}) : null; if (!p) return void onImpact?.();
      start("text", {...p, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, color: rgb(color), ink: rgb(ink, 1), to, spread, onImpact});
    },
    /** One bright head with a long tail, from one point to another. Each may be a function. */
    comet({from = getCentre, to, color, ms = 800, onArrive} = {}) {
      const a = point(from), s = Math.max(200, ms) / 1000; start("comet", {x: a?.x, y: a?.y, color: rgb(color), to, impact: s, life: s + .62, onImpact: onArrive});
    },
    /** The whole day is done: a supernova over the full window, 2.4 s. It bursts .22 s after the call (onBurst). */
    nova({at = getCentre, color, onBurst} = {}) { const a = point(at); start("nova", {x: a?.x, y: a?.y, to: at, side: 1, color: rgb(color), onImpact: onBurst}); },
    /** Optional: compile ahead of time and draw each moment once on the hidden canvas, one per step, for example in requestIdleCallback. */
    warm() {
      if (reduced() || gl || !build()) return; const todo = Object.keys(KINDS);
      const step = () => {
        if (!gl || !todo.length) return; if (runs.length) return void setTimeout(step, 2000);
        try {
          if (ready(["blur", "out", ...KINDS[todo[0]].need])) {
            const kind = todo.shift(), r = {kind, t0: 0, x: 0, y: 0, sx: 0, sy: 0, side: 1, impact: .8, color: [0, 0, 0], ink: [0, 0, 0], to: {x: 500, y: 0}, ...(kind === "text" ? print({rect: {width: 24, height: 24}, text: "o", font: "16px sans-serif"}) : {})};
            draw(.5, [r]); shut(r); if (!todo.length) rest();
          }
          setTimeout(step, 60);
        } catch { /* the first real use reports it */ }
      };
      setTimeout(step, 60);
    },
    busy: () => runs.length > 0,
    dispose() { cancelAnimationFrame(raf); clearTimeout(sleep); runs.splice(0).forEach(land); raf = 0; if (gl) { const x = gl.getExtension("WEBGL_lose_context"); free(); drop(); x?.loseContext(); } }
  };
}

/* ---------- the odometer ---------- */
const rolling = new WeakMap();
const EASE = "cubic-bezier(.16, .84, .24, 1)";
/** Rolls the number in el from one whole number to another on 3D digit drums, then leaves plain text behind. */
export function rollNumber(el, from, to, {suffix = "", ms = 700} = {}) {
  if (!el) return; from = Math.round(from); to = Math.round(to);
  const old = rolling.get(el);
  if (old) { clearTimeout(old.timer); rolling.delete(el); if (old.box.parentNode === el) from = old.at(); }   // go on from what is showing
  const text = `${to}${suffix}`;
  if (from === to || !el.animate || reduced() || from < 0 || to < 0) { el.textContent = text; return; }
  const a = String(from), b = String(to), n = Math.max(a.length, b.length), up = to > from, make = (tag, css, txt) => { const e = document.createElement(tag); e.style.cssText = css; if (txt != null) e.textContent = txt; return e; };
  const box = make("span", "white-space:nowrap;font-variant-numeric:tabular-nums");
  box.append(make("span", "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)", text));          // for screen readers
  const row = make("span", ""); row.setAttribute("aria-hidden", "true"); box.append(row); el.replaceChildren(box);
  for (let i = 0; i < n; i++) {
    const c0 = a[a.length - n + i], c1 = b[b.length - n + i];                                                            // undefined: no digit there
    if (c0 === c1) { row.append(make("span", "", c1)); continue; }
    // The hidden digit keeps the line's width and baseline, the drum turns on top of it.
    const col = make("span", "display:inline-block;position:relative;perspective:3.2em"), ghost = make("span", "visibility:hidden", c1 ?? c0); col.append(ghost); row.append(col);
    const h = col.offsetHeight || 20, w = ghost.offsetWidth, face = h * .92, rad = face / 2 / Math.tan(Math.PI / 10);
    col.style.cssText += `;-webkit-mask-image:linear-gradient(transparent 2%,#000 26%,#000 74%,transparent 98%);mask-image:linear-gradient(transparent 2%,#000 26%,#000 74%,transparent 98%)`;
    const drum = make("span", `position:absolute;inset:0;transform-style:preserve-3d`), d0 = +(c0 ?? 0), d1 = +(c1 ?? 0), blank = (c0 ?? c1) !== "0" && (c0 == null || c1 == null);   // a column that appears or leaves has no 0 before its digit
    for (let k = 0; k < 10; k++) drum.append(make("span", `position:absolute;inset:0;text-align:center;backface-visibility:hidden;transform:rotateX(${-36 * k}deg) translateZ(${rad}px)`, !k && blank ? "" : k));
    col.append(drum);
    const steps = up ? (d1 - d0 + 10) % 10 : -((d0 - d1 + 10) % 10), turn = d => `translateZ(${-rad}px) rotateX(${36 * d}deg)`, delay = (n - 1 - i) * ms * .07, opt = {duration: ms - (n - 1) * ms * .07, delay, easing: EASE, fill: "both"};
    drum.animate({transform: [turn(d0), turn(d0 + steps)]}, opt);
    if (c0 == null || c1 == null) { const show = c0 == null; col.animate({width: show ? ["0px", w + "px"] : [w + "px", "0px"], opacity: show ? [0, 1] : [1, 0]}, {...opt, duration: opt.duration * .6}); }
    else col.animate({opacity: [1, .55, .8, 1], offset: [0, .12, .4, 1]}, {...opt, easing: "linear"});                 // fast digits are fainter, like motion blur
  }
  if (suffix) row.append(document.createTextNode(suffix));
  const t0 = performance.now(), job = {box, at: () => { const k = Math.min(1, (performance.now() - t0) / ms); return Math.round(from + (to - from) * (1 - (1 - k) ** 4)); }};
  job.timer = setTimeout(() => { rolling.delete(el); if (box.parentNode === el) el.textContent = text; }, ms + 60);      // someone else's newer text stays
  rolling.set(el, job);
}
