/* scene/ring.js: the 3D day core. A tilted 24-hour ring (noon at the top, clockwise) around an eclipse-like energy core.
   Everything lives in one group in units of the outer radius, so place() only moves and scales it.
   Radii: text disc 0-.61 · corona .62-.72 · rail with the task arcs .755-.945 · hour ticks .955-.985 · contests .992-1.006 · orbiting HUD rings beyond.
   All output is premultiplied: alpha 0 adds light (dark theme), alpha > 0 covers (light theme). Only the core rim, the beam,
   the current, lit or igniting arc and the shockwave exceed 1.0, so only they bloom.
   The moments (intro, scan, alarm, travel, form, focus, nova, dim) are extra uniforms on top of the normal state: at their rest values
   every one of them multiplies by exactly 1 or adds exactly 0, so they can be combined, interrupted or skipped at any time. */
import * as THREE from "../vendor/three.module.js";

const TAU = Math.PI * 2, HOUR = Math.PI / 12, R0 = .776, R1 = .924, MIN_LEN = .17, REST = -27 * Math.PI / 180;
const seg = (p, a, b) => { const k = Math.min(1, Math.max(0, (p - a) / (b - a))); return k * k * (3 - 2 * k); }, lin = (p, a, b) => Math.min(1, Math.max(0, (p - a) / (b - a)));
const back = k => 1 + 2.4 * (k - 1) ** 3 + 1.4 * (k - 1) ** 2, inOut = k => k < .5 ? 4 * k * k * k : 1 - (2 - 2 * k) ** 3 / 2, easeOut = k => 1 - (1 - k) ** 3;      // back: arrives with a small overshoot
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt)), clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* What each state looks like. h height, w share of the lane width, fill solidity, line outline, flow moving energy, hatch, emit light above 1,
   hollow open top (a suggested time: walls of light with nothing in them yet), glow light thrown on the rail and the HUD rings. */
const LOOK = {
  later:  {h: .085, w: 1,   fill: .24, line: 1,   flow: .8, hatch: 0, emit: 0, hollow: 0, glow: .95},
  auto:   {h: .078, w: .84, fill: .1,  line: .95, flow: .5, hatch: 0, emit: 0, hollow: 1, glow: .75},
  now:    {h: .15,  w: 1,   fill: 1,   line: 1,   flow: 1,  hatch: 0, emit: 1, hollow: 0, glow: 1.25},
  done:   {h: .026, w: 1,   fill: .9,  line: .42, flow: 0,  hatch: 0, emit: 0, hollow: 0, glow: .3},
  missed: {h: .045, w: 1,   fill: .22, line: .5,  flow: 0,  hatch: 1, emit: 0, hollow: 0, glow: 0},
};
const KEYS = ["h", "w", "fill", "line", "flow", "hatch", "emit", "hollow", "glow"];

/* ---------- shaders ---------- */
const COMMON = /* glsl */`
precision highp float;
#define PI 3.14159265
#define TAU 6.2831853
uniform float uT, uDark, uPx, uE, uFlash, uNow, uLive;
uniform float uAll, uShow, uLock;    // opacity of everything, opacity of this part, light when a part locks in
uniform vec2 uScan, uFoc;         // scan beam: hour, strength · focus: how far in, time left
uniform vec2 uWave[2];            // radius, strength
uniform vec3 uWaveCol[2], uAcc, uAcc2, uFlashCol;
uniform sampler2D uNoise;
float sq(float x) { return x * x; }
vec4 safe(vec4 c) { return clamp(c * vec4(vec3(1. + uLock * 2.2), 1.), vec4(0.), vec4(12., 12., 12., 1.)) * (uAll * uShow); }          // one NaN pixel would spread through the whole bloom
vec2 dirOf(float h) { float g = (h - 12.) * PI / 12.; return vec2(sin(g), cos(g)); }
float waveAt(float r) { return uWave[0].y * exp(-sq((r - uWave[0].x) / .055)) + uWave[1].y * exp(-sq((r - uWave[1].x) / .055)); }
vec3 waveLight(float r) { return uWaveCol[0] * uWave[0].y * exp(-sq((r - uWave[0].x) / .06)) + uWaveCol[1] * uWave[1].y * exp(-sq((r - uWave[1].x) / .06)); }
uniform vec4 uTask[12]; uniform vec3 uTaskCol[12];      // first hour, last hour, strength
/* The coloured light that the tasks throw on whatever is near them, by hour. */
vec3 taskLight(float h) {
  vec3 c = vec3(0.); for (int i = 0; i < 12; i++) { vec4 t = uTask[i]; if (t.z < .01) continue; float d = max(0., abs(mod(h - (t.x + t.y) * .5 + 36., 24.) - 12.) - (t.y - t.x) * .5); c += uTaskCol[i] * t.z * exp(-d * 4.5); }
  return min(c, vec3(1.2));
}
/* A studio around the ring: a cool overhead softbox and one narrow strip light. It makes edges glint as the ring tilts. */
vec3 studio(vec3 d) { return vec3(.42, .56, .9) * smoothstep(.1, 1., d.y) * .5 + vec3(.9, .95, 1.) * exp(-sq((d.x * .75 + d.y * .55 - .42) / .13)); }
`;
const VARY = /* glsl */`varying vec3 vN, vW, vP, vHalf; varying vec2 vXY; varying float vS;`;

/* One rounded box, bent into an arc on the GPU: moving, growing or restyling a task only changes uniforms. */
const ARC_V = COMMON + VARY + /* glsl */`
uniform vec4 uArc;                // first hour, last hour, inner and outer radius
uniform float uH, uGap, uSeg, uBase, uGrow, uShift, uPush, uLift, uLen;     // the last four: where a moment has carried the arc
void main() {
  float rm = (uArc.z + uArc.w) * .5, toLen = rm * PI / 12., len = (uArc.y - uArc.x) * uGrow * uLen, inset = min(.017 / toLen, len * .15);     // neighbours stay further apart than the pieces of one arc
  float a = uArc.x + inset, id = float(gl_InstanceID); len -= inset * 2.; float piece = len / uSeg;
  float gap = min(uGap, piece * toLen * .34);
  vec3 hs = vec3(max(.004, piece * toLen * .5 - gap * .5 - .0035), (uArc.w - uArc.z) * .5, uH * .5);
  float bev = min(.011, min(hs.x, min(hs.y, hs.z)) * .8);
  vec3 p = position * (hs - bev) + normal * bev;
  float h0 = a + piece * (id + .5) + p.x / toLen, h = h0 + uShift + (uArc.y - uArc.x) * (1. - uLen) * .5, r = rm + p.y + uPush;
  vec2 e = dirOf(h), s = vec2(e.y, -e.x);
  float z = uBase + hs.z + p.z + waveAt(r) * .085 + uLift;
  vP = p; vHalf = hs; vS = (h0 - a) * toLen; vXY = vec2(h, r);
  vec4 w = modelMatrix * vec4(e * r, z, 1.); vW = w.xyz;
  vN = mat3(modelMatrix) * vec3(s * normal.x + e * normal.y, normal.z);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const ARC_F = COMMON + VARY + /* glsl */`
uniform vec3 uCol, uDimCol; uniform vec4 uArc; uniform float uFill, uLine, uFlow, uHatch, uEmit, uHollow, uDone, uDim, uAlpha, uSeed, uLit, uIgnite, uRed, uForm;
#ifdef FLIP_SIDED
#define FRONT false
#else
#define FRONT true
#endif
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW); if (!FRONT) n = -n;
  float ndv = clamp(dot(n, v), 0., 1.), fres = pow(1. - ndv, 3.), front = FRONT ? 1. : .35;
  // distance to the nearest edge of the box = the middle one of the three distances to its faces
  vec3 d = vHalf - abs(vP); float edge = max(min(d.x, d.y), min(max(d.x, d.y), d.z));
  float line = 1. - smoothstep(uPx * mix(1.1, 1.5, uHollow), uPx * mix(2.3, 2.7, uHollow), edge), top = smoothstep(.5, .95, abs(vP.z) / vHalf.z), up = clamp(vP.z / vHalf.z * .5 + .5, 0., 1.);
  vec2 q = vec2(vS, vP.y);
  float n1 = textureLod(uNoise, vec2(q.x * .55 - uT * .045 + uSeed, q.y * 1.5 + uSeed), 0.).r, n2 = textureLod(uNoise, vec2(q.x * .8 - uT * .11, q.y * 3.1 + n1 * .25 + uSeed), 0.).g;
  float vein = pow(clamp(1. - abs(n2 * 2. - 1.) * 1.5, 0., 1.), 5.), cloud = smoothstep(.3, .75, n1);
  vec3 C = mix(uCol, uDimCol, uDone), grey = mix(vec3(.30, .33, .40), vec3(.34, .36, .42), uDark); C = mix(mix(C, grey, uHatch), mix(vec3(.78, .02, .05), vec3(1., .045, .07), uDark), uRed);
  vec3 ink = mix(C * .5, mix(C, vec3(1.), .1) * 1.08, uDark);                       // outline: deeper on a light page, lighter on a dark one
  float inner = clamp(dot(n.xy, -normalize(vXY.x == 0. ? vec2(0., 1.) : dirOf(vXY.x))), 0., 1.);
  // glass body: denser towards the bottom, light veins drifting along the arc
  vec3 body = C * mix(mix(.95, .16, uDark), mix(.95, .62, uDark), uFill) * mix(.72, 1.12, up) * mix(1., .62 + .34 * smoothstep(-1., 1., -vP.y / vHalf.y) + .10 * n1, uDone * uDark);
  body += C * (cloud * .22 + vein * .85) * uFlow * mix(.18, 1., uDark);
  body += studio(reflect(-v, n)) * mix(.05, .26, uDark) * (1. - .7 * uHatch) * mix(1., .4, uDone) * front;
  body += mix(C, uAcc, .6) * inner * (.12 + .5 * uE + uFlash) * uDark;
  float alpha = mix(mix(.3, .56, uDark), .97, uFill) * front;
  // walls: light rises from the rail and fades upwards; an open top lets you look down at the lit inner walls and floor
  float side = 1. - top, rise = pow(1. - up, 1.4); body += C * side * (.30 + .75 * rise) * (1. - uDone) * (1. - uHatch) * mix(.2, 1., uDark); alpha = mix(alpha, min(1., alpha + .3), side * uDark);
  float lid = uHollow * smoothstep(.9, .97, vP.z / vHalf.z) * smoothstep(uPx * 2., uPx * 3., edge); alpha *= 1. - .94 * lid; if (!FRONT) { body = mix(body, C * mix(.7, mix(.06 + .5 * rise, .10 + .12 * cloud + .35 * vein, top), uDark), uHollow); alpha = mix(alpha, mix(.5, .92, uDark), uHollow); }
  float stripe = smoothstep(-.12, .12, abs(fract((vS + vP.y) / (uPx * 6.5)) - .5) - .3);
  body = mix(body, mix(grey * .9, grey * 1.15, uDark) * (stripe + .1), uHatch); alpha = mix(alpha, mix(.12, .5, uDark) + stripe * .45, uHatch);
  float rim = clamp(line * uLine + fres * .55 * uLine, 0., 1.) * front;
  vec3 col = mix(body * alpha, ink, rim); alpha = mix(alpha, 1., rim);
  // the current arc: lit from inside, with slow breathing; hottest along its spine
  float spine = exp(-sq(vP.y / (vHalf.y * .55))), breathe = .92 + .12 * sin(uT * 1.5), hot = uEmit * breathe + uLit * 1.15 + uIgnite * 1.5 + uRed * .85 + uScan.y * 1.5 * exp(-mod(uScan.x - vXY.x + 48., 24.) * .8);
  if (uForm < 1.) {                    // materialising: fine grains, hot where they have just arrived
    vec3 cell = floor(vec3(vS, vP.yz) / (uPx * 1.7)); float grain = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.5), at = grain * .55 + textureLod(uNoise, vec2(vS * 1.3 + uSeed, vP.y * 2.), 0.).b * .55;
    if (at > uForm * 1.12) discard; hot += smoothstep(.22, 0., uForm * 1.12 - at) * 1.3 * (1. - uForm * uForm) + .5 * (1. - uForm); }
  vec3 white = mix(C, vec3(1.), .5);
  vec3 pure = C * C / max(max(C.r, C.g), max(C.b, .01));               // same hue, more saturated, so it glows in colour and not in white
  vec3 fire = pure * (.42 + .62 * spine * top + .4 * cloud + .3 * up) + mix(C, white, .5) * (vein * .8 + rim * .85) + white * uIgnite * spine * .8;
  vec3 dayFire = pure * (.62 + .2 * up) + C * .28 * (vein + spine * top);
  col = mix(col, mix(dayFire, fire, uDark), clamp(hot, 0., 1.) * mix(1., .85, uLit * (1. - uEmit))); col *= 1. + max(0., hot - 1.) * .7 * uDark; alpha = mix(alpha, 1., clamp(hot, 0., 1.));
  col += waveLight(vXY.y) * (.5 + rim) * mix(.2, 1.1, uDark);
  float cap = .97 + hot * 6. + waveAt(vXY.y) * 2.; col = min(col, vec3(cap));
  gl_FragColor = safe(vec4(col, alpha) * uDim * uAlpha);
}`;

/* The light an arc throws on the rail around it. */
const POOL_V = COMMON + /* glsl */`
uniform vec4 uArc; uniform float uGrow, uShift, uPush, uLen; varying vec2 vQ; varying vec3 vH;
void main() {
  float rm = (uArc.z + uArc.w) * .5, toLen = rm * PI / 12.; vec2 hs = vec2((uArc.y - uArc.x) * uGrow * uLen * toLen * .5, (uArc.w - uArc.z) * .5), m = vec2(.13);
  vec2 p = position.xy * (hs + m); vQ = p; vH = vec3(hs, rm);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(dirOf((uArc.x + uArc.y * uGrow + uArc.x * (1. - uGrow)) * .5 + p.x / toLen + uShift) * (rm + p.y + uPush), .002, 1.);
}`;
const POOL_F = COMMON + /* glsl */`
uniform vec3 uCol; uniform float uGlow, uDim, uAlpha, uIgnite, uLit, uLift, uForm, uRed, uLen; varying vec2 vQ; varying vec3 vH;
void main() {
  vec2 d = max(abs(vQ) - vH.xy, 0.); float k = (.5 * exp(-length(d) / .018) + .22 * exp(-length(d) / .06)) * mix(.45, 1., smoothstep(0., .004, length(d))) * smoothstep(.13, .06, length(d)) * (uGlow + uLit * .5 + uIgnite * 1.4) * uDim * uAlpha * uForm * mix(.1, 1., uLen) / (1. + uLift * 5.);
  vec3 c = mix(uCol, vec3(1., .05, .08), uRed) * k * mix(.4, .6, uDark); gl_FragColor = safe(vec4(min(c, vec3(.9)), k * .4 * (1. - uDark)));
}`;

const RAIL_V = COMMON + /* glsl */`
attribute float part; varying vec3 vN, vW, vL; varying float vPart;
void main() {
  float r = length(position.xy); vec3 p = position; p.z += waveAt(r) * .03; vL = position; vPart = part;
  vec4 w = modelMatrix * vec4(p, 1.); vW = w.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w;
}`;
const RAIL_F = COMMON + /* glsl */`
varying vec3 vN, vW, vL; varying float vPart; uniform vec2 uOpen; uniform float uOpenK, uPast;
float ticks(float h, float n, float r, float w) { float d = abs(fract(h * n + .5) - .5) / n * PI / 12. * r; return 1. - smoothstep(w * uPx, (w + 1.) * uPx, d); }
void main() {
  float r = length(vL.xy), h = mod(atan(vL.x, vL.y) * 12. / PI + 12. - 4. + 48., 24.) + 4.;      // 4..28, like the data
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW); float fres = pow(1. - abs(dot(n, v)), 3.);
  vec2 out2 = vL.xy / r; vec3 en = studio(reflect(-v, n)); vec3 lit; float a;
  vec3 task = taskLight(h);
  float past = 1. - smoothstep(uPast - .01, uPast + .01, h);
  if (vPart < .5) {                                      // floor
    float open = uOpenK * smoothstep(uOpen.x - .015, uOpen.x + .015, h) * (1. - smoothstep(uOpen.y - .015, uOpen.y + .015, h));
    float lines = .5 + .5 * cos((r - .85) * TAU / .0185), k = (r - ${R0}) / ${R1 - R0}, side = smoothstep(.12, .0, min(k, 1. - k));
    float dh = uNow - h, sweep = uLive * step(0., dh) * exp(-dh * .8), grid = ticks(h, 4., r, .1) * smoothstep(.16, .1, min(k, 1. - k)) + ticks(h, 1., r, .1) * .6;
    vec3 night = vec3(.0105, .0155, .034) * (1. - .55 * past) + vec3(.02, .03, .06) * side;
    night += uAcc * open * (.05 + .035 * lines + .06 * side) + uAcc * sweep * (.05 + .3 * pow(lines, 3.)) + vec3(.09, .12, .2) * grid * (1. - .6 * past);
    float ends = uOpenK * (1. - smoothstep(uPx, uPx * 2., abs(h - uOpen.y) * PI / 12. * r)); night += uAcc * ends * .3 + task * (.012 + .03 * lines);
    night += uAcc * exp(-(r - .77) / .045) * (.03 + .16 * uE + .5 * uFlash);     // the core shines into the track
    vec3 day = mix(vec3(.74, .78, .86), vec3(.6, .64, .73), past * .5) - side * .1; day = mix(day, mix(vec3(.8), uAcc, .3) , open * .55); day = mix(day, uAcc, sweep * .28 * lines + ends * .8); day -= grid * .16;
    lit = mix(day, night, uDark); a = mix(.72, .86, uDark);
  } else if (vPart < 1.5) {                              // the two polished lips
    float notch = ticks(h, 2., r, .2);
    vec3 night = vec3(.03, .042, .08) + en * .22 + uAcc * (.05 + .10 * (1. - past)) + uAcc * max(dot(vec3(-out2, 0.), vec3(-out2, 0.)), 0.) * smoothstep(.79, .755, r) * (.1 + .5 * uE + uFlash);
    vec3 day = mix(vec3(.36, .4, .5), vec3(.95), .25 + .4 * en.x); night += task * .5; lit = mix(day, night * (1. - .5 * notch), uDark); a = .96;
  } else {                                               // walls: the inner one faces the core, the outer one carries a light strip
    float inside = step(r, .85), strip = 1. - smoothstep(uPx * .7, uPx * 1.8, abs(vL.z + .045)), gate = smoothstep(.35, .4, abs(fract(h / 1.5) - .5) * 2.) ;
    vec3 night = vec3(.012, .018, .036) + en * .16 + uAcc * fres * .25 + uAcc * inside * (.10 + .75 * uE + uFlash) * smoothstep(-.15, .02, vL.z);
    night += (1. - inside) * uAcc * strip * gate * (.55 + .3 * (1. - past)) * (1. - min(1., dot(task, vec3(.6)))) + task * (strip * gate * .95 + .16 * smoothstep(-.15, 0., vL.z)) + vec3(.05, .07, .12) * ticks(h, 8., r, .1) * (1. - inside);
    vec3 day = mix(vec3(.52, .56, .66), uAcc, .15 + inside * .3 + strip * gate * .5); lit = mix(day, night, uDark); a = .95;
  }
  vec3 c = min(lit * a + waveLight(r) * mix(.25, .5, uDark), vec3(.95)); gl_FragColor = safe(vec4(c, a));
}`;

/* Flat HUD rings: 0 fixed hour ticks and contests, 1 fine ticks, 2 long arcs with brackets, 3 a coded data band. */
const HUD_V = COMMON + /* glsl */`uniform float uZ; varying vec2 vXY; void main() { vXY = position.xy; float r = length(vXY); gl_Position = projectionMatrix * modelViewMatrix * vec4(vXY, uZ + waveAt(r) * .1, 1.); }`;
const HUD_F = COMMON + /* glsl */`
uniform float uKind, uSpin, uIn, uOut, uGain; uniform vec2 uCon[8]; varying vec2 vXY;
float ln(float d, float w) { return 1. - smoothstep(w * uPx, (w + 1.) * uPx, abs(d)); }
float tk(float g, float n, float r, float w) { return ln((fract(g / TAU * n + .5) - .5) / n * TAU * r, w); }
float hash(float x) { return fract(sin(x * 91.7) * 4375.5); }
void main() {
  float band = 0., r = length(vXY), g0 = atan(vXY.x, vXY.y), g = mod(g0 - uSpin + TAU * 2., TAU), k = (r - uIn) / (uOut - uIn), a = 0., hot = 0.;
  if (uKind < .5) {
    float big = tk(g0, 8., r, .55) * step(r, .987), hour = tk(g0, 24., r, .2) * step(r, .975) * .75, q = tk(g0, 96., r, .0) * step(r, .963) * .4;
    a = max(max(big, hour), q); hot = big;
    float h = mod(g0 * 12. / PI + 8. + 48., 24.) + 4., c = 0.; for (int i = 0; i < 8; i++) c = max(c, step(uCon[i].x, h) * step(h, uCon[i].y));
    band = smoothstep(.990, .992, r) * (1. - smoothstep(1.006, 1.008, r)); band *= c; a = max(a, band * 1.15); hot = max(hot, band);
  } else if (uKind < 1.5) {
    float gate = step(.06, fract(g / TAU * 3.)), lng = tk(g, 36., r, .1);
    a = gate * max(tk(g, 180., r, 0.) * step(k, .55) * .65, lng); a = max(a, ln(r - uIn - uPx, .1) * gate * .5);
    float f = fract(g / TAU * 3.); a = max(a, step(f, .06) * step(.015, f) * step(f, .045) * ln(k - .3, 0.)); hot = lng * .4;
  } else if (uKind < 2.5) {
    float f = fract(g / TAU * 3.), len = .62 + .2 * floor(g / TAU * 3.) * .5, on = step(f, len), e = min(f, len - f) / 3. * TAU * r;
    a = on * ln(k - .5, .2) * 0. + on * ln(r - mix(uIn, uOut, .82), .25) * .8; a = max(a, on * step(0., e) * ln(e - uPx, .5) * step(.1, k));       // bracket ends
    a = max(a, on * step(e, .07) * step(0., e) * ln(r - uIn - uPx * 2., .3)); a = max(a, (1. - on) * tk(g, 120., r, .35) * step(.6, k) * step(k, .9) * .8);
    hot = on * step(e, .07);
  } else {
    float cell = g / TAU * 144., id = floor(cell), on = step(.42, hash(id)) * step(.25, fract(g / TAU * 4.)), bar = smoothstep(.08, .16, fract(cell)) * (1. - smoothstep(.72, .8, fract(cell)));
    a = on * bar * step(k, .35 + .6 * hash(id + 7.)) * .7; a = max(a, ln(r - uIn, .0) * .55); hot = on * step(.85, hash(id + 3.));
  }
  vec3 task = uKind > 1.5 && uKind < 2.5 ? vec3(0.) : taskLight(mod(g0 * 12. / PI + 36., 24.));     // not on the outer orbit
  vec3 night = mix(mix(uAcc * .62 + .05, vec3(.72, .82, 1.), hot * .65), task * 1.1, min(.8, dot(task, vec3(.7))) * step(r, uKind < .5 ? .989 : 2.)), day = mix(vec3(.2, .24, .34), uAcc * .55, .35); a = clamp(a * uGain, 0., 1.);
  vec3 c = mix(day, night, uDark) * a + waveLight(r) * a * 2.2 * uDark; gl_FragColor = safe(vec4(c, a * mix(.75, .55, uDark)));
}`;

/* The core. Two quads that face the viewer: the wide flares behind the ring, and the dark disc with its rim, which the near half of the ring covers. */
const CORE_V = /* glsl */`varying vec2 vQ; uniform float uSize; void main() { vQ = position.xy * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(vQ, 0., 1.); }`;
const CORE_F = COMMON + /* glsl */`
uniform float uBack, uSize, uWide, uGold; varying vec2 vQ;
void main() {
  float r = length(vQ); if (r > uSize || (uBack > .5 && r < .6)) discard;
  float mask = 1. - smoothstep(.705, .775, r); if (uBack > .5) mask = 1. - mask; else if (r > .78) discard;
  float a = atan(vQ.x, vQ.y) / TAU, E = uE, d = r - .645; vec3 rgb = vec3(0.); float alpha = 0.;
  if (r > .5) {
    // plasma: polar noise, warped by a slower layer and streaming outwards
    vec4 w = textureLod(uNoise, vec2(a + uT * .004, r * .55 - uT * .018), 0.);
    float reach = textureLod(uNoise, vec2(a * 2. - uT * .006, .31 + uT * .011), 0.).b, gust = mix(smoothstep(.36, .74, reach), .55, uGold * .65);
    vec2 bend = (w.rg - .5);
    float s1 = textureLod(uNoise, vec2(a * 5. + bend.x * .55, r * .9 - uT * .055 + bend.y * .3), 0.).g, s2 = textureLod(uNoise, vec2(a * 11. + bend.y * .9 - uT * .01, r * 1.4 - uT * .12), 0.).r, s3 = textureLod(uNoise, vec2(a * 4. - bend.x * .8, r * 3.2 - uT * .07 + w.b), 0.).b;
    float ray = pow(clamp(1. - abs(s1 * 2. - 1.) * 1.35, 0., 1.), 2.6) * .8 + pow(smoothstep(.32, .8, s2), 1.6) * .75, loop = pow(clamp(1. - abs(s3 * 2. - 1.) * 2.6, 0., 1.), 4.);
    // Focus: the corona is the clock, and the part clockwise from the top is spent. in_ is the distance (in turns) into the lit part, negative
    // outside it. Close to the core the lit part has a clear end with plasma licking over it; further out the glow fades over about 20 degrees.
    float spent = 1. - uFoc.y, act = smoothstep(0., .012, spent) * smoothstep(0., .012, uFoc.y), c01 = fract(a + 1.), turn = c01 - spent, wob = ((w.g - .5) * .05 + (s1 - .5) * .02) * act;
    float in_ = turn > 0. ? min(turn, 1. - c01) : -min(-turn, c01), lit = mix(smoothstep(-.006, .010, in_ + wob) * smoothstep(0., .004, uFoc.y), smoothstep(-.055, .055, in_ + wob * .5) * smoothstep(0., .10, uFoc.y), smoothstep(.03, .17, d));
    float alive = mix(1., mix(1., lit, smoothstep(.03, .10, spent)), uFoc.x), front = 0.;       // nothing is cut during the first 3 per cent
    if (uFoc.x > 0.) { float t = abs(turn), e = (t > .5 ? 1. - t : t) * TAU * r; front = uFoc.x * act * (exp(-e / .009) * 1.5 + exp(-e / .045) * .45) * (d < 0. ? exp(d / .012) : exp(-d / (.12 + .22 * s2)) * smoothstep(1.5, .7, d)); }
    float o = max(d, 0.), L = (mix(.010, .10, E * (.5 + .5 * E)) + uFlash * .04) * (.45 + 1.5 * gust) * (1. + uWide * 1.7);
    float crown = exp(-o / L) * (.10 + 1.3 * ray), halo = exp(-o / (mix(.03, .24, E * E) * (1. + uWide * .9))) * mix(.05, .36, E), arcs = loop * exp(-sq((o - .03) / mix(.018, .045, E))) * smoothstep(.02, .4, E) * 1.1;
    float wid = mix(.0035, .0065, E) * (.7 + .8 * w.b), rim = exp(-sq(d / wid)) * (.7 + .5 * s1), skin = d < 0. ? exp(d / mix(.006, .012, E)) * (.35 + .5 * s2) : 0.;
    if (d < 0.) { crown *= exp(d / .006); halo *= exp(d / .03); arcs *= exp(d / .01); }
    crown *= mix(.05, 1., alive); halo *= mix(.10, 1., alive); arcs *= mix(.12, 1., alive); rim *= mix(.2, 1., alive); skin *= mix(.15, 1., alive);
    float far = smoothstep(mix(1.32, 2.35, uWide), mix(.95, 1.1, uWide), r); crown *= far; halo *= far;
    float power = mix(.34, 1.25, E * (.55 + .45 * E)) + uFlash * .35, sat = mix(.38, 1., smoothstep(0., .55, E));
    vec3 A = mix(vec3(dot(uAcc, vec3(.3, .55, .15))), uAcc, sat), B = mix(A, uAcc2, sat * .85), H = mix(A, vec3(1.), .62); A = mix(A, uFlashCol, min(1., uFlash * .85)); B = mix(B, uFlashCol, uFlash * .6); H = mix(H, uFlashCol * .95 + .05, min(1., uFlash));
    A = mix(A, vec3(1., .56, .17), uGold); B = mix(B, vec3(1., .33, .13), uGold); H = mix(H, vec3(1., .86, .62), uGold);
    float tone = clamp(gust * .8 + (s1 - .5) * 1.2, 0., 1.);
    vec3 night = power * (mix(A, B, tone) * (crown * 1.15 + halo) + B * arcs + H * (rim * 1.7 + pow(crown, 3.) * .32 * E) + A * skin * .6) + H * front * 2.6;
    float ink = clamp(mix(1.4, 1.15, E) * power * (crown * 1.25 + halo * .8 + arcs * .7 + rim * 1.4 + skin * .5) + front, 0., 1.); vec3 day = mix(mix(uAcc, uAcc2, tone), mix(vec3(.80, .36, .02), vec3(.85, .22, .04), tone), uGold) * mix(vec3(1.), vec3(1.15), rim) * mix(1.15, .95, E);
    day = mix(mix(vec3(.4), day, sat), vec3(1.), clamp(crown * crown * .25 * E, 0., .5));
    rgb = mix(day * ink, night, uDark); alpha = mix(ink, 0., uDark);
  }
  if (uBack < .5) {
    float disc = 1. - smoothstep(.632, .646, r), deep = smoothstep(.25, .64, r);
    vec3 night = mix(vec3(.0035, .005, .0125), vec3(.007, .011, .027), deep) + uAcc * .012 * deep * deep * (.4 + E) + uFlashCol * uFlash * .02;
    float ring = (1. - smoothstep(uPx * .4, uPx * 1.4, abs(r - .605))) * step(.12, fract(a * 4. + uT * .004)); night += uAcc * ring * .10;
    vec3 day = mix(vec3(.985, .99, 1.), mix(vec3(.93), uAcc, .10), deep * .7) - ring * .12; float da = mix(.86, .84, uDark) * disc;
    rgb += mix(day, night, uDark) * da * (1. - alpha); alpha += da * (1. - alpha);
    rgb *= mask; alpha *= mask;
  } else { rgb *= mask; alpha *= mask; }
  gl_FragColor = safe(vec4(rgb, alpha));
}`;

/* The now hand: a hot ribbon in the ring's plane and an upright blade of light on it. */
const BEAM_V = COMMON + /* glsl */`varying vec2 vQ; void main() { vQ = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const BEAM_F = COMMON + /* glsl */`
uniform float uBlade; varying vec2 vQ;
void main() {
  float y = vQ.y; vec3 rgb; float k;
  if (uBlade < .5) {                     // vQ: x in ring units, y = radius
    float x = abs(vQ.x), in0 = smoothstep(.64, .70, y), tip = 1.075, body = in0 * (1. - smoothstep(tip - .02, tip, y)), puls = textureLod(uNoise, vec2(.13, y * 1.1 - uT * .5), 0.).r;
    float line = exp(-sq(x / (uPx * 1.25))), glow = exp(-x / .011) * (.5 + .9 * puls), wide = exp(-x / .035) * .16;
    float star = length(vec2(vQ.x, y - tip)), gem = 1. - smoothstep(.012, .012 + uPx * 1.3, abs(vQ.x) + abs(y - tip)), orb = exp(-star / .018) * .9;
    float cross_ = exp(-abs(y - tip) / .004) * exp(-x / .03) * .9;
    k = body * (line * 1.7 + glow * .3 + wide * .5) + gem * 1.4 + (orb * .5 + cross_ * .7) * (.85 + .15 * puls);
    rgb = mix(uAcc, vec3(1.), clamp(line * .85 * body + gem, 0., .9)) * k * 2.;
  } else {                               // blade: vQ.x = radius, vQ.y = height 0..1
    float r = vQ.x, z = y, in0 = smoothstep(.70, .77, r) * (1. - smoothstep(.98, 1.05, r)), n = textureLod(uNoise, vec2(r * 1.6, z * .35 - uT * .09), 0.).g;
    k = in0 * pow(clamp(1. - z, 0., 1.), 2.2) * (.25 + 1.1 * smoothstep(.35, .75, n)); rgb = uAcc * k * .42;
  }
  k *= uLive; rgb *= uLive; float ink = clamp(k, 0., 1.);
  gl_FragColor = safe(mix(vec4(uAcc * .8 * ink, ink), vec4(rgb, 0.), uDark));
}`;

/* Sparks. Mode 0: shed by the beam, drifting back along the ring. Mode 1: thrown out by a shockwave. */
const DOT_V = COMMON + /* glsl */`
attribute vec4 seed; uniform float uMode, uDpr, uScale, uKick; varying float vK; varying vec3 vC;
void main() {
  float h, r, z, size;
  if (uMode < .5) {
    float age = fract(seed.x + uT * mix(.07, .17, seed.y)), back = (.12 * age + pow(age, 1.1)) * (.7 + 3.6 * seed.y * seed.y);
    h = uNow - back; r = mix(.74, 1.05, seed.z) + sin(uT * .7 + seed.w * 40.) * .012 * age + (seed.w - .5) * .1 * age; z = .02 + age * .26 * seed.w * seed.w + .015 * sin(uT * 1.3 + seed.y * 30.) * age;
    vK = pow(1. - age, 1.6) * smoothstep(0., .03, age) * uLive * (.6 + .9 * seed.w); size = mix(1.3, 3.6, seed.w * seed.w) * (1. - .4 * age);
    vC = mix(mix(uAcc, vec3(1.), .7), uAcc2, smoothstep(0., .5, age));
  } else if (uMode > 1.5) {            // embers leaving the drain front in Focus
    float age = fract(seed.x + uT * mix(.25, .6, seed.y)), act = smoothstep(0., .012, 1. - uFoc.y) * smoothstep(0., .012, uFoc.y);
    h = 12. + 24. * (1. - uFoc.y) - age * (.15 + 1.1 * seed.z * seed.z); r = .65 + age * (.06 + .5 * seed.w * seed.w); z = .01; vK = uFoc.x * act * pow(1. - age, 1.5) * (.5 + seed.y); size = mix(1.1, 2.8, seed.w); vC = mix(mix(uAcc, vec3(1.), .75), uAcc2, age);
  } else {
    float p = uWave[0].y > uWave[1].y ? uWave[0].x : uWave[1].x; vec3 c = uWave[0].y > uWave[1].y ? uWaveCol[0] : uWaveCol[1]; float s = max(uWave[0].y, uWave[1].y);
    h = seed.x * 24. + (seed.w - .5) * uKick * .9; r = mix(.66, p, .35 + .65 * sqrt(seed.y)) + .03 * seed.z; z = .02 + sin(PI * clamp(uKick, 0., 1.)) * .34 * seed.w * seed.w;
    vK = s * (.35 + seed.w); size = mix(1.4, 4.2, seed.w * seed.z); vC = mix(c, vec3(1.), .35 * seed.z);
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(dirOf(h) * r, z, 1.); gl_PointSize = max(1., size * 2. * uDpr * uScale);
}`;
const DOT_F = COMMON + /* glsl */`varying float vK; varying vec3 vC; void main() { float d = length(gl_PointCoord - .5) * 2., k = (exp(-d * d * 7.) + .8 * smoothstep(.36, .2, d)) * vK * smoothstep(1., .7, d); float ink = clamp(k, 0., 1.); gl_FragColor = safe(mix(vec4(vC * .75 * ink, ink), vec4(vC * k * 1.35, 0.), uDark)); }`;

const WAVE_F = COMMON + /* glsl */`
varying vec2 vXY;
void main() {
  float r = length(vXY), a = atan(vXY.x, vXY.y) / TAU; vec3 c = vec3(0.); float k = 0.;
  for (int i = 0; i < 2; i++) { vec2 w = uWave[i]; if (w.y < .002 || abs(r - w.x + .21) > .3) continue;     // only the band the wave touches
    vec4 n4 = textureLod(uNoise, vec2(a * 4., r * .8 - uT * .2), 0.); float d = r - w.x - (n4.r - .5) * .03;
    // a hard front, the light it drags along in fine radial streaks, and ripples behind it
    float thick = mix(.016, .007, smoothstep(.64, 1.3, w.x)), edge = exp(-sq(d / thick)), streak = textureLod(uNoise, vec2(a * 23., r * .35 - uT * .3), 0.).g * .6 + n4.b * .4;
    float tail = d < 0. ? exp(d / .13) * (.06 + 1.1 * pow(smoothstep(.36, .72, streak), 2.)) : exp(-d / .016) * .45, rip = d < 0. ? pow(.5 + .5 * cos(d * 120.), 8.) * exp(d / .07) * .55 : 0.;
    float s = w.y * smoothstep(.62, .70, r) * smoothstep(1.62, 1.2, r); k += (edge * 1.1 + (tail + rip) * .55) * s;
    c += (mix(uWaveCol[i], vec3(1.), .4) * edge * mix(1.2, 2.4, smoothstep(.66, .95, w.x)) + uWaveCol[i] * (tail + rip) * .8 + uAcc2 * exp(-sq((d + thick * 2.6) / (thick * 1.6))) * .5) * s; }
  if (k < .003) discard; float ink = clamp(k, 0., .9); gl_FragColor = safe(mix(vec4(c / max(k, .001) * .6 * ink, ink), vec4(c, 0.), uDark));
}`;

/* A light trail between two places on (or above) the ring, given as hour, radius, height. */
const TAIL_V = COMMON + /* glsl */`uniform vec3 uFrom, uTo; varying vec2 vQ; void main() { float t = position.x * .5 + .5; vec3 p = mix(uFrom, uTo, t); vec2 e = dirOf(p.x), s = vec2(e.y, -e.x), run = s * (uTo.x - uFrom.x) * PI / 12. * p.y + e * (uTo.y - uFrom.y); run /= max(length(run), .0001);
  vQ = vec2(t, position.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(e * p.y + vec2(run.y, -run.x) * position.y * .085, p.z, 1.); }`;
const TAIL_F = COMMON + /* glsl */`uniform vec3 uCol; uniform float uK, uSeed; varying vec2 vQ;
void main() {
  float t = vQ.x, y = vQ.y, n = textureLod(uNoise, vec2(t * .35 - uT * .9, y * .22 + uSeed), 0.).g, thread = pow(smoothstep(.45, .8, n), 2.), wide = exp(-sq(y / (.12 + .5 * t)));
  float k = uK * smoothstep(0., .25, t) * (wide * (.22 + 1.5 * thread) * t + exp(-abs(y) / .05) * 1.3 * t * t) * smoothstep(1., .75, abs(y)); float ink = clamp(k, 0., .85);
  gl_FragColor = safe(mix(vec4(uCol * .8 * ink, ink), vec4(mix(uCol, vec3(1.), .35 * t * t) * k * 1.5, 0.), uDark));
}`;

/* The scan: a hot radial edge that drags a wedge of measuring light behind it. */
const SCAN_F = COMMON + /* glsl */`varying vec2 vXY;
void main() {
  float r = length(vXY), h = atan(vXY.x, vXY.y) * 12. / PI + 12., b = mod(uScan.x - h + 48., 24.), f = (b > 12. ? 24. - b : b) * PI / 12. * r, span = smoothstep(.66, .72, r) * smoothstep(1.3, 1.02, r);
  float edge = exp(-sq(f / (uPx * 1.6))) * 1.7 + exp(-f / .016) * .55, wedge = b < 12. ? exp(-b / 1.7) : 0., rings = pow(.5 + .5 * cos((r - .85) * TAU / .037), 8.), rows = pow(.5 + .5 * cos(b * TAU * 4.), 24.);
  float k = uScan.y * span * (edge + wedge * (.16 + .5 * rings + .45 * rows)); if (k < .003) discard; float ink = clamp(k, 0., .9);
  gl_FragColor = safe(mix(vec4(uAcc * .8 * ink, ink), vec4(mix(uAcc, vec3(1.), clamp(edge * .6, 0., .8)) * k * 1.6, 0.), uDark));
}`;

/* The supernova around the core: a point of light, two shells of plasma and long rays. It faces the viewer and stays off the text disc. */
const NOVA_F = COMMON + /* glsl */`uniform vec4 uShell; uniform float uRays, uStar, uGold2; varying vec2 vQ;
void main() {
  float r = length(vQ), a = atan(vQ.x, vQ.y) / TAU; if (r > 2.5) discard; vec3 c = vec3(0.); float k = 0., clear = mix(smoothstep(.62, .70, r), 1., step(.001, uStar)), rim = smoothstep(mix(1.68, 2.48, uGold2), mix(1.0, 1.7, uGold2), r);         // stay inside the area the stage draws
  vec4 n = textureLod(uNoise, vec2(a * 3., r * .30 - uT * .10), 0.), m = textureLod(uNoise, vec2(a * 9. + n.r * .3, r * .55 - uT * .22), 0.); vec3 gold = vec3(1., .60, .22), hot = vec3(1., .90, .74);
  for (int i = 0; i < 2; i++) { vec2 w = i == 0 ? uShell.xy : uShell.zw; if (w.y < .002) continue; float d = r - w.x - (n.r - .5) * .20 - (m.g - .5) * .035, thick = i == 0 ? .014 : .034;
    float edge = exp(-sq(d / thick)), fil = pow(clamp(1. - abs(m.r * 2. - 1.) * 1.7, 0., 1.), 3.), body = d < 0. ? exp(d / (i == 0 ? .30 : .42)) * (.05 + .95 * fil) : exp(-d / .03) * .4; vec3 tint = i == 0 ? mix(uAcc, uAcc2, n.b) : mix(gold, uAcc2, smoothstep(.45, .8, n.b));
    c += (mix(tint, hot, .55) * edge * 1.9 + tint * body * 1.15) * w.y; k += (edge + body * .8) * w.y; }
  float ray = textureLod(uNoise, vec2(a * 7., .37 + uT * .012), 0.).g * .65 + textureLod(uNoise, vec2(a * 19., .81 - uT * .01), 0.).r * .35, far = max(r - .62, 0.), needle = pow(clamp(1. - abs(textureLod(uNoise, vec2(a * 13. + .003 * uT, .52), 0.).b * 2. - 1.) * 2.4, 0., 1.), 9.), beam = (pow(smoothstep(.5, .82, ray), 3.) * exp(-far / .30) * .55 + needle * smoothstep(.40, .62, ray) * exp(-far / .85) * .9) * uRays;
  c += mix(mix(uAcc, uAcc2, n.b), mix(gold, hot, exp(-far / .4)), uGold2) * beam * 2.; k += beam;
  c *= clear * rim; k *= clear * rim;
  if (uStar > .001) { float s = uStar * (exp(-r / .035) * 3. + exp(-abs(vQ.y) / .006) * exp(-abs(vQ.x) / .34) * 1.6 + exp(-r / .10) * .12); c += mix(uAcc, vec3(1.), .55) * s; k += s; }
  float ink = clamp(k, 0., .85); gl_FragColor = safe(mix(vec4(mix(c / max(k, .001), gold * .7, .4) * .75 * ink, ink), vec4(c, 0.), uDark));
}`;

/* ---------- geometry ---------- */
/* A unit box with rounded edges, long side on x. position = which corner region (-1..1), normal = where the bevel points; the shader adds the sizes. */
function roundedBox(long, bevel) {
  const P = [], N = [], I = [], loop = [], rows = [];
  for (let c = 0; c < 4; c++) for (let k = 0; k <= bevel; k++) { const g = (c + k / bevel) * Math.PI / 2; loop.push([c === 0 || c === 3 ? 1 : -1, c < 2 ? 1 : -1, Math.cos(g), Math.sin(g)]); }
  for (let k = 0; k <= bevel; k++) rows.push([-1, (k / bevel - 1) * Math.PI / 2]);
  for (let k = 1; k < long; k++) rows.push([-1 + 2 * k / long, 0]);
  for (let k = 0; k <= bevel; k++) rows.push([1, k / bevel * Math.PI / 2]);
  const m = loop.length;
  for (const [x, g] of rows) for (const [y, z, ny, nz] of loop) { P.push(x, y, z); N.push(Math.sin(g), Math.cos(g) * ny, Math.cos(g) * nz); }
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m; I.push(a, b, a + m, b, b + m, a + m); }
  for (const [x, row] of [[-1, 0], [1, rows.length - 1]]) {      // flat ends
    const c = P.length / 3; P.push(x, 0, 0); N.push(x, 0, 0);
    for (let j = 0; j < m; j++) { const a = row * m + j, b = row * m + (j + 1) % m; x < 0 ? I.push(c, b, a) : I.push(c, a, b); }
  }
  return {P: new THREE.Float32BufferAttribute(P, 3), N: new THREE.Float32BufferAttribute(N, 3), I: new THREE.Uint16BufferAttribute(I, 1)};
}
/* The rail: a machined channel turned around the axis. Each profile edge has its own flat normal. */
function railGeometry(seg) {
  const prof = [[.755, -.15], [.755, .016], [.770, .016], [.776, 0], [.924, 0], [.930, .016], [.945, .016], [.945, -.15]], part = [2, 1, 1, 0, 1, 1, 2], P = [], N = [], K = [], I = [];
  for (let e = 0; e < prof.length - 1; e++) {
    const [r0, z0] = prof[e], [r1, z1] = prof[e + 1], l = Math.hypot(r1 - r0, z1 - z0), nr = -(z1 - z0) / l, nz = (r1 - r0) / l, base = P.length / 3;
    for (let i = 0; i <= seg; i++) { const g = i / seg * Math.PI * 2, s = Math.sin(g), c = Math.cos(g); P.push(s * r0, c * r0, z0, s * r1, c * r1, z1); N.push(s * nr, c * nr, nz, s * nr, c * nr, nz); K.push(part[e], part[e]); }
    for (let i = 0; i < seg; i++) { const a = base + i * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); g.setAttribute("part", new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I); return g;
}
/* Smooth noise that repeats at its borders, four independent channels: cheaper than computing it per pixel. */
function noiseTexture(size = 256) {
  let s = 20261222; const rnd = () => (s = Math.imul(s ^ s >>> 15, 2246822519) + 3266489917 | 0, (s >>> 0) / 4294967296), out = new Uint8Array(size * size * 4), f = new Float32Array(size * size), fade = x => x * x * x * (x * (x * 6 - 15) + 10);
  for (let ch = 0; ch < 4; ch++) {
    f.fill(0); let lo = 9, hi = -9;
    for (let o = 0, n = 5, amp = 1; o < 5; o++, n *= 2, amp *= .52) {
      const gx = new Float32Array(n * n), gy = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { const g = rnd() * 6.2832; gx[i] = Math.cos(g); gy[i] = Math.sin(g); }
      for (let y = 0; y < size; y++) { const v = y / size * n, iy = v | 0, fy = v - iy, ty = fade(fy), jy = (iy + 1) % n;
        for (let x = 0; x < size; x++) { const u = x / size * n, ix = u | 0, fx = u - ix, jx = (ix + 1) % n, tx = fade(fx), a = iy * n + ix, b = iy * n + jx, c = jy * n + ix, d = jy * n + jx;
          const p = gx[a] * fx + gy[a] * fy, q = gx[b] * (fx - 1) + gy[b] * fy, r = gx[c] * fx + gy[c] * (fy - 1), w = gx[d] * (fx - 1) + gy[d] * (fy - 1), top = p + (q - p) * tx; f[y * size + x] += amp * (top + (r + (w - r) * tx - top) * ty); } }
    }
    for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; } for (let i = 0; i < f.length; i++) out[i * 4 + ch] = (f[i] - lo) / (hi - lo) * 255;
  }
  const t = new THREE.DataTexture(out, size, size, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

/* ---------- the ring ---------- */
export function createRing() {
  const scene = new THREE.Scene(), group = new THREE.Group(), core = new THREE.Group(); scene.add(group, core);
  const trash = [], keep = x => (trash.push(x), x), noise = keep(noiseTexture());
  const U = {uT: {value: 0}, uDark: {value: 1}, uPx: {value: 1 / 230}, uE: {value: 0}, uFlash: {value: 0}, uNow: {value: 12}, uLive: {value: 0}, uWave: {value: [new THREE.Vector2(), new THREE.Vector2()]}, uWaveCol: {value: [new THREE.Color(), new THREE.Color()]},
    uAcc: {value: new THREE.Color("#7f9dff")}, uAcc2: {value: new THREE.Color()}, uFlashCol: {value: new THREE.Color()}, uNoise: {value: noise}, uDpr: {value: 1}, uScale: {value: 1}, uKick: {value: 0}, uAll: {value: 1}, uShow: {value: 1}, uLock: {value: 0}, uScan: {value: new THREE.Vector2()}, uFoc: {value: new THREE.Vector2(0, 1)}, uTask: {value: Array.from({length: 12}, () => new THREE.Vector4())}, uTaskCol: {value: Array.from({length: 12}, () => new THREE.Color())}};
  const make = (vertexShader, fragmentShader, uniforms, o = {}) => keep(new THREE.ShaderMaterial({vertexShader, fragmentShader, uniforms: {...U, ...uniforms}, transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false, ...o}));
  const put = (geometry, material, order, parent = group) => { const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; m.renderOrder = order; parent.add(m); return m; };

  const quad = keep(new THREE.PlaneGeometry(2, 2));
  const own = () => ({uShow: {value: 1}, uLock: {value: 0}}), coreU = {uWide: {value: 0}, uGold: {value: 0}, uShow: {value: 1}}, flare = {uSize: {value: 1.34}};      // own: a part with its own opacity
  put(quad, make(CORE_V, CORE_F, {uBack: {value: 1}, ...flare, ...coreU}), 0, core);
  put(quad, make(CORE_V, CORE_F, {uBack: {value: 0}, uSize: {value: .785}, ...coreU}, {depthTest: true}), 6, core);
  const novaU = {uShell: {value: new THREE.Vector4()}, uRays: {value: 0}, uGold2: {value: 0}, uStar: {value: 0}, uSize: {value: 2.5}, uShow: {value: 1}}, burstQ = put(quad, make(CORE_V, NOVA_F, novaU), 12, core); burstQ.visible = false;

  const railU = {...own(), uOpen: {value: new THREE.Vector2(8, 8)}, uOpenK: {value: 0}, uPast: {value: 4}};
  const rail = put(keep(railGeometry(256)), make(RAIL_V, RAIL_F, railU, {depthTest: true, depthWrite: true, side: THREE.DoubleSide}), 2);

  const contests = Array.from({length: 8}, () => new THREE.Vector2(99, 99));
  const hud = [[0, .953, 1.012, .004, 0, 1, 5], [1, .729, .748, .075, .035, .85, 7], [3, .985, 1.012, -.17, -.022, .7, 1], [2, 1.19, 1.222, -.03, .013, .5, 1], [2, .958, .978, .12, -.03, .5, 7]].map(([kind, a, b, z, speed, gain, order]) => {
    const u = {...own(), uKind: {value: kind}, uSpin: {value: kind * 1.3 + z * 9}, uIn: {value: a}, uOut: {value: b}, uGain: {value: gain}, uZ: {value: z}, uCon: {value: contests}};
    const mesh = put(keep(new THREE.RingGeometry(a - .004, b + .004, 192, 1)), make(HUD_V, HUD_F, u, {depthTest: true}), order); return {u, speed, mesh};
  });
  /* How each ring arrives in the opening: [from, to] in p, then distance towards the viewer, turns about x, y, z, and size it starts with. */
  const parts = [{mesh: rail, u: railU, on: [.20, .56], z: -1.5, rx: 1.5, ry: .5, rz: -2.2, s: .5}, ...[[.30, .64, 0, .2, -1.3, 1.6, 1.5], [.24, .58, 1.3, -1.7, .4, 3, .5], [.34, .68, -1.1, 1.1, 1.4, -2.6, 1.5], [.38, .70, 1.0, -.9, -1.5, 2.2, 1.7], [.28, .62, 1.7, 1.4, .8, -3, .6]].map(([a, b, z, rx, ry, rz, s], i) => ({...hud[i], on: [a, b], z, rx, ry, rz, s}))];

  /* now hand */
  const hand = new THREE.Group(); group.add(hand);
  const strip = (pts, uv) => { const g = keep(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex([0, 1, 2, 2, 1, 3]); return g; };
  put(strip([-.14, .62, .03, .14, .62, .03, -.14, 1.2, .03, .14, 1.2, .03], [-.14, .62, .14, .62, -.14, 1.2, .14, 1.2]), make(BEAM_V, BEAM_F, {uBlade: {value: 0}}), 9, hand);
  put(strip([0, .69, .02, 0, 1.06, .02, 0, .69, .36, 0, 1.06, .36], [.69, 0, 1.06, 0, .69, 1, 1.06, 1]), make(BEAM_V, BEAM_F, {uBlade: {value: 1}}, {side: THREE.DoubleSide}), 8, hand);

  /* particles */
  const dots = (n, mode, order) => { const g = keep(new THREE.BufferGeometry()), a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); g.setAttribute("seed", new THREE.BufferAttribute(a, 4)); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const p = new THREE.Points(g, make(DOT_V, DOT_F, {uMode: {value: mode}})); p.frustumCulled = false; p.renderOrder = order; group.add(p); return p; };
  const trail = dots(900, 0, 10), burst = dots(420, 1, 11), embers = dots(170, 2, 7); group.remove(embers); core.add(embers); embers.material.uniforms.uShow = {value: 1}; embers.visible = false;
  const wave = put(keep(new THREE.RingGeometry(.6, 1.64, 96, 1)), make(HUD_V, WAVE_F, {uZ: {value: .02}}), 10); wave.visible = burst.visible = false;
  const scanFan = put(wave.geometry, make(HUD_V, SCAN_F, {uZ: {value: .16}}), 9), tailGeo = keep(new THREE.PlaneGeometry(2, 2, 40, 1)); scanFan.visible = false;

  /* task arcs */
  const boxes = {3: roundedBox(64, 3), 2: roundedBox(40, 2), 1: roundedBox(24, 1)}, arcs = new Map(); let detail = 3, lit = "", seedN = 0, day = null, energy = 0;
  const bend = q => { const b = boxes[q], g = new THREE.InstancedBufferGeometry(); g.setAttribute("position", b.P); g.setAttribute("normal", b.N); g.setIndex(b.I); g.instanceCount = 1; return g; };
  function newArc(x, wait) {
    const u = {uArc: {value: new THREE.Vector4(x.a, x.b, R0, R1)}, uH: {value: .01}, uGap: {value: 0}, uSeg: {value: 1}, uBase: {value: .001}, uGrow: {value: .02}, uCol: {value: new THREE.Color(x.color)}, uDimCol: {value: new THREE.Color(x.dim || x.color)}, uDone: {value: 0}, uDim: {value: 1}, uAlpha: {value: 0}, uSeed: {value: (seedN++ * .37) % 1}, uLit: {value: 0}, uIgnite: {value: 0}, uFill: {value: 0}, uLine: {value: 1}, uFlow: {value: 0}, uHatch: {value: 0}, uHollow: {value: 0}, uEmit: {value: 0}, uGlow: {value: 0}, uShift: {value: 0}, uPush: {value: 0}, uLift: {value: 0}, uLen: {value: 1}, uRed: {value: 0}, uForm: {value: 1}, uShow: {value: 1}};
    const glass = side => new THREE.ShaderMaterial({vertexShader: ARC_V, fragmentShader: ARC_F, uniforms: {...U, ...u}, transparent: true, premultipliedAlpha: true, side}), poolMat = new THREE.ShaderMaterial({vertexShader: POOL_V, fragmentShader: POOL_F, uniforms: {...U, ...u}, transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false});
    const mesh = put(bend(detail), glass(THREE.FrontSide), 4), inside = put(mesh.geometry, glass(THREE.BackSide), 3.5), pool = put(poolGeo, poolMat, 3);
    const tailU = {uFrom: {value: new THREE.Vector3()}, uTo: {value: new THREE.Vector3()}, uK: {value: 0}, uCol: {value: new THREE.Color()}, uSeed: u.uSeed}, tail = put(tailGeo, new THREE.ShaderMaterial({vertexShader: TAIL_V, fragmentShader: TAIL_F, uniforms: {...U, ...tailU}, transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide}), 8); tail.visible = false;
    return {id: x.id, u, mesh, inside, pool, tail, tailU, fly: null, red: 0, redTo: 0, fireS: 1, look: {...LOOK.later, h: .01, w: .6, emit: 0}, to: LOOK.later, col: new THREE.Color(), dim: new THREE.Color(), a: x.a, b: x.b, r0: R0, r1: R1, gap: 0, done: 0, wait, dead: false, fire: -1};
  }
  const vivid = c => { c.getHSL(hsl); return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.3 + .06), Math.min(.6, hsl.l * .97)); };      // app colours are softened for text: light needs them purer
  const poolGeo = keep(new THREE.PlaneGeometry(2, 2, 24, 1));
  function drop(o) { rest.set(o.id, spot(o)); group.remove(o.mesh, o.inside, o.pool, o.tail); o.tail.material.dispose(); o.mesh.geometry.dispose(); o.mesh.material.dispose(); o.inside.material.dispose(); o.pool.material.dispose(); arcs.delete(o.id); }
  /* where an arc is seen now: [hour, radius, height]; `rest` remembers it for arcs that are gone */
  const rest = new Map(), spot = o => { const u = o.u, v = u.uArc.value; return [(v.x + v.y) / 2 + u.uShift.value, (v.z + v.w) / 2 + u.uPush.value, u.uLift.value + u.uH.value]; };
  const forms = new Map(), fx = {intro: 1, scan: -1, focus: 0, left: 1, nova: 0, gold: 0};
  function aim(o, x) {
    const w = (R1 - R0) / (x.lanes || 1), look = x.state === "later" && x.auto ? LOOK.auto : LOOK[x.state] || LOOK.later, r0 = R0 + (x.lane || 0) * w, mid = r0 + w / 2, half = (w - (x.lanes > 1 ? .012 : 0)) * look.w / 2, len = Math.max(x.b - x.a, MIN_LEN);
    o.state = x.state; o.to = look; o.a = x.a; o.b = x.a + Math.min(len, 23.9); o.r0 = mid - half; o.r1 = mid + half; o.done = x.state === "done" ? 1 : 0; o.dead = false; if (o.fly?.kind === "leave") o.fly = null; vivid(o.col.set(x.color)); o.dim.set(x.dim || x.color);
    const cut = x.carried && x.state !== "done"; o.gap = cut ? .015 : 0; if (cut) { const n = len < 1 ? 2 : clamp(Math.round(len / .45), 3, 5); if (o.u.uSeg.value !== n) { o.u.uSeg.value = n; o.mesh.geometry.instanceCount = n; } }
  }

  /* impact: up to two waves at a time, so quick completions overlap instead of restarting */
  const waves = [{t: -1, s: 1, id: ""}, {t: -1, s: 1, id: ""}]; let turn = 0, flash = -1, flashS = 1, still = false;
  const RED = new THREE.Color(1, .05, .08), order = []; let live = 0;
  /* One arc's part of the moments. Everything here is a function of the current values, written to uniforms the normal state never touches. */
  function carry(o, dt, i, n) {
    const u = o.u, v = u.uArc.value, T = o.tailU; let shift = 0, push = 0, lift = 0, len = 1, show = 1, hot = 0, tk = 0, h0 = 0, r0 = 0, z0 = 0; const mid = (v.x + v.y) / 2, rm = (v.z + v.w) / 2;
    if (o.fly) {
      const f = o.fly; f.t += dt; const k = clamp((f.t - f.wait) / f.dur, 0, 1);
      if (f.kind === "move") {
        const at = q => inOut(lin(q, .14, .88)), e = at(k), up = seg(k, 0, .22) * (1 - seg(k, .74, 1)); shift = (f.from - v.x) * (1 - e); lift = .26 * up; hot = .55 * up;
        tk = Math.sin(Math.PI * lin(k, .16, 1)) * 2.7; h0 = mid + (f.from - v.x) * (1 - at(k - .34)); r0 = rm; z0 = lift * .6;
      } else if (f.kind === "leave") { const go = lin(k, .42, 1); lift = .26 * seg(k, 0, .3); len = 1 - .97 * seg(k, .15, .5); push = 1.05 * go * go; show = 1 - seg(k, .84, 1); hot = seg(k, 0, .3); tk = 1.6 * seg(go, 0, .25) * show; h0 = mid; r0 = rm + 1.05 * Math.max(0, go - .34) ** 2; z0 = lift;
      } else { const e = easeOut(lin(k, .08, .84)); lift = .8 * (1 - e); show = seg(k, .05, .35); len = .3 + .7 * e; hot = 1.1 * (1 - seg(k, .4, 1)); }
      if (k >= 1) { o.fly = null; if (f.kind === "leave") { u.uPush.value = push; drop(o); return false; } o.fire = 0; o.fireS = .7; }
    }
    if (fx.intro < 1) {            // one after another in time order: fly in along the ring from behind, bright head first, then settle
      const a = .5 + .26 * (n > 1 ? i / (n - 1) : 0), k = lin(fx.intro, a, a + .16), e = easeOut(k), gone = -7 * (1 - e); shift += gone; show *= seg(k, 0, .15); len *= .25 + .75 * e; lift += .16 * (1 - e); hot += (1 - lin(fx.intro, a + .12, a + .24)) * (k > 0 ? .5 : 0);
      if (k > 0 && k < 1) { tk = 1.15 * (1 - k * k); h0 = mid - 7 * (1 - easeOut(lin(k, .0, 1.35))) - 2.2 * (1 - k) ; r0 = rm; z0 = lift; }
    }
    if (fx.focus > 0) { const f = fx.focus; push += .5 * f; lift += .7 * f * f; show *= 1 - seg(f, .08 + .02 * i, .55 + .02 * i); }
    const form = forms.get(o.id) ?? 1; if (form < 1) { lift += .1 * (1 - form); }
    o.red += (o.redTo - o.red) * (still ? 1 : 1 - Math.exp(-(o.redTo ? 14 : 3.2) * dt)); if (o.red < .004 && !o.redTo) o.red = 0;
    if (o.red && !still && !o.fly) { const w = clock * TAU, q = o.red * o.redTo; shift += (Math.sin(w * 7 + i * 2.1) + .5 * Math.sin(w * 4.3 + i)) * .05 * q; push += Math.sin(w * 6.3 + i * 1.7 + 1) * .008 * q; lift += .06 * q; }
    if (fx.novaHot) hot += fx.novaHot * .8;
    u.uShift.value = shift; u.uPush.value = push; u.uLift.value = lift; u.uLen.value = len; u.uShow.value = show; u.uForm.value = form; u.uRed.value = o.red; u.uIgnite.value += hot;
    const seen = show > .004 && form > 0; o.mesh.visible = o.inside.visible = o.pool.visible = seen; o.tail.visible = tk > .01 && seen;
    if (o.tail.visible) { T.uK.value = tk; T.uCol.value.copy(u.uCol.value).lerp(RED, o.red); T.uFrom.value.set(h0, r0, z0); T.uTo.value.set(mid + shift, rm + push, lift + u.uH.value * .5); }
    return true;
  }
  /* The moments that move whole parts: rings, core, beam. */
  function stageParts(dt) {
    const p = fx.intro, f = fx.focus, away = 1 - seg(f, .08, .62);
    parts.forEach((o, i) => {
      const k = lin(p, o.on[0], o.on[1]), q = k < 1 ? 1 - back(k) : 0, m = o.mesh; m.position.z = q * o.z + f * f * (.5 + .22 * i); m.rotation.set(q * o.rx, q * o.ry, q * o.rz + f * (i % 2 ? .7 : -.7)); m.scale.setScalar((1 + q * (o.s - 1)) * (1 + f * (.7 + .16 * i)));
      o.u.uShow.value = seg(k, 0, .2) * away; o.u.uLock.value = p < 1 ? seg(p, o.on[1] - .09, o.on[1] - .01) * (1 - lin(p, o.on[1], o.on[1] + .22)) : 0; m.visible = o.u.uShow.value > .004;
    });
    const x = fx.nova, gone = x > 0 && x < 1, up = p < 1 ? lin(p, 0, .1) * (1 - seg(p, .42, .95)) : 0, blow = gone ? seg(x, .07, .13) * (1 - seg(x, .13, .6)) : 0, press = gone ? seg(x, 0, .08) * (1 - seg(x, .08, .13)) : 0;
    fx.novaHot = blow; novaU.uGold2.value = gone ? 1 : 0; fx.gold = gone ? seg(x, .12, .7) : still ? x : damp(fx.gold, x, 3, dt); if (Math.abs(fx.gold - x) < .003) fx.gold = x; coreU.uGold.value = fx.gold;
    const big = p < .35 ? .02 + .98 * back(lin(p, .03, .35) ** 1.7) : 1; core.scale.setScalar(place3[2] * big * (1 - .22 * press + .1 * blow)); group.scale.setScalar(place3[2] * (1 - .05 * press));
    const E = Math.max(energy, up), E2 = E + (.9 - E) * f, E3 = E2 + (.72 - E2) * fx.gold * (1 - f); U.uE.value = gone ? E3 + (1.02 - E3) * Math.max(blow, press) : E3; coreU.uWide.value = Math.max(f, blow * .8); flare.uSize.value = coreU.uWide.value > 0 ? 2.5 : 1.34;
    novaU.uStar.value = p < 1 ? lin(p, 0, .05) * (1 - seg(p, .1, .3)) * 1.2 : 0; novaU.uRays.value = gone ? seg(x, .08, .16) * (1 - seg(x, .22, .95)) * .95 : p < 1 ? seg(p, .12, .28) * (1 - seg(p, .3, .62)) * .7 : 0;
    const s1 = lin(x, .09, .55), s2 = lin(x, .16, 1); gone ? novaU.uShell.value.set(.6 + 1.9 * easeOut(s1), s1 > 0 ? (1 - s1) ** 1.2 * 1.05 : 0, .6 + 1.25 * easeOut(s2), s2 > 0 ? seg(s2, 0, .12) * (1 - s2) ** 1.25 * .85 : 0) : novaU.uShell.value.set(0, 0, 0, 0);
    burstQ.visible = gone || novaU.uStar.value > 0 || novaU.uRays.value > 0; burstQ.scale.setScalar(1 / Math.max(.02, big));
    U.uShow.value = away; U.uLive.value = live * seg(p, .62, .78); U.uFoc.value.set(f, fx.left); embers.visible = f > .3;
    const sc = fx.scan; U.uScan.value.set((day?.now ?? 12) + 24 * clamp(sc, 0, 1), sc >= 0 ? Math.min(1, sc * 9) * Math.min(1, (1 - sc) * 9) : 0); scanFan.visible = U.uScan.value.y > .003;
  }
  const WAVE_S = .9, radiusAt = k => .64 + .92 * (1 - Math.pow(1 - k, 1.6));
  const hsl = {}, tmp = new THREE.Vector3(), ray = new THREE.Raycaster(), inv = new THREE.Matrix4(), O = new THREE.Vector3(), D = new THREE.Vector3(), tilt = {x: REST, y: 0}; let place3 = [0, 0, 230], quality = 3, clock = 0;

  const api = {
    scene, group,
    setDay(d) {
      const fresh = !day || day.iso !== d.iso; day = d; let n = 0;
      for (const o of arcs.values()) if (!d.blocks.some(x => x.id === o.id)) o.dead = true;
      for (const x of d.blocks) { let o = arcs.get(x.id); if (!o) { o = newArc(x, fresh ? n++ * .06 : 0); arcs.set(x.id, o); aim(o, x); o.u.uCol.value.copy(o.col); o.u.uArc.value.set(o.a, o.b, o.r0, o.r1); } else aim(o, x); }
      for (let i = 0; i < 8; i++) { const c = d.contests?.[i]; c ? contests[i].set(c.a, c.b) : contests[i].set(99, 99); }
    },
    setLit(id) { lit = id || ""; },
    place(x, y, r) { place3[0] = x; place3[1] = y; place3[2] = r; group.position.set(x, y, 0); core.position.set(x, y, 0); group.scale.setScalar(r); core.scale.setScalar(r); U.uPx.value = 1 / r; },
    update(dt, S) {
      still = S.still; const k = r => still || fx.intro < 1 ? 1 : 1 - Math.exp(-r * dt), go = (o, key, to, rate) => { o[key] += (to - o[key]) * k(rate); };
      if (!still) clock += dt; U.uT.value = still ? 12 : clock; U.uDark.value = S.dark; U.uDpr.value = S.dpr || 1; U.uScale.value = clamp(place3[2] / 230, .6, 1.4); U.uAcc.value.copy(S.accent);
      S.accent.getHSL(hsl); U.uAcc2.value.setHSL((hsl.h + .1) % 1, Math.min(1, hsl.s * 1.05), clamp(hsl.l, .42, .62));
      if (S.quality !== quality) { quality = S.quality; trail.geometry.setDrawRange(0, [0, 260, 520, 900][quality]); burst.geometry.setDrawRange(0, [0, 120, 240, 420][quality]); }
      if (quality !== detail) { detail = quality; for (const o of arcs.values()) { const c = o.mesh.geometry.instanceCount; o.mesh.geometry.dispose(); o.inside.geometry = o.mesh.geometry = bend(detail); o.mesh.geometry.instanceCount = c; } }

      const sway = still ? 0 : 1; tilt.x = damp(tilt.x, REST - S.pointer.y * .115 * sway + Math.sin(clock * .31) * .016 * sway, still ? 1e6 : 5, dt || .016); tilt.y = damp(tilt.y, S.pointer.x * .3 * sway + Math.sin(clock * .23 + 1) * .022 * sway, still ? 1e6 : 5, dt || .016);
      group.rotation.set(tilt.x, tilt.y, 0); for (const h of hud) if (!still) h.u.uSpin.value += h.speed * dt;

      if (day) {
        const on = day.now != null, op = day.open; live += ((on ? 1 : 0) - live) * k(5); if (on) { live < .02 || Math.abs(U.uNow.value - day.now) > 12 ? U.uNow.value = day.now : go(U.uNow, "value", day.now, 5); }
        hand.rotation.z = -(U.uNow.value - 12) * HOUR; hand.visible = trail.visible = live > .01 && fx.intro > .6 && fx.focus < .62;
        go(railU.uOpenK, "value", op ? 1 : 0, 5); if (op) { go(railU.uOpen.value, "x", op[0], 6); go(railU.uOpen.value, "y", op[1], 6); } go(railU.uPast, "value", on ? day.now : day.when === "past" ? 28.1 : 3.9, 5);
        energy += ((day.total ? clamp(day.done / day.total, 0, 1) : 0) - energy) * k(2.4);
      }
      stageParts(dt); group.rotation.x -= fx.intro < 1 ? .75 * (1 - easeOut(lin(fx.intro, .1, .8))) : 0;

      /* waves and flash */
      let kick = 0; for (let i = 0; i < 2; i++) { const w = waves[i], v = U.uWave.value[i]; if (w.t < 0) { v.y = 0; continue; } w.t += dt; const p = w.t / WAVE_S; if (p >= 1) { w.t = -1; v.y = 0; continue; } v.x = radiusAt(p); v.y = w.s * Math.min(1, p * 9) * Math.pow(1 - p, .75); kick = Math.max(kick, p); }
      wave.visible = burst.visible = U.uWave.value[0].y + U.uWave.value[1].y > .002; U.uKick.value = kick;
      if (flash >= 0) { flash += dt; U.uFlash.value = flashS * (flash < .2 ? Math.sin(flash / .2 * Math.PI / 2) : Math.exp(-(flash - .2) * 3.2)); if (flash > 2) { flash = -1; U.uFlash.value = 0; } }

      if (fx.intro < 1) { order.length = 0; for (const o of arcs.values()) order.push(o); order.sort((a, b) => a.a - b.a); }
      let slot = 0, nth = 0; for (const o of arcs.values()) {
        const u = o.u, L = o.look, v = u.uArc.value, gone = o.dead && !o.fly; if (o.wait > 0 && !still && fx.intro >= 1) { o.wait -= dt; continue; }
        for (const key of KEYS) L[key] += (o.to[key] - L[key]) * k(key === "h" ? 7 : 5);
        const on = lit === o.id ? 1 : 0; go(u.uLit, "value", on, 11); go(u.uDim, "value", lit && !on ? .42 : 1, 9); go(u.uDone, "value", o.done, 5);
        v.x += (o.a - v.x) * k(7); v.y += (o.b - v.y) * k(7); v.z += (o.r0 - v.z) * k(7); v.w += (o.r1 - v.w) * k(7); u.uCol.value.lerp(o.col, k(6)); u.uDimCol.value.lerp(o.dim, k(6));
        go(u.uGrow, "value", gone ? 0 : 1, gone ? 9 : 6); go(u.uAlpha, "value", gone ? 0 : 1, gone ? 9 : 8); go(u.uGap, "value", o.gap, 7); if (!o.gap && u.uSeg.value > 1 && u.uGap.value < .0015) { u.uSeg.value = 1; o.mesh.geometry.instanceCount = 1; }
        let ig = 0; if (o.fire >= -.5) { o.fire += dt; const t = o.fire; ig = t < 0 ? 0 : t < .14 ? t / .14 : Math.exp(-(t - .14) * 2.6); ig *= o.fireS; if (t > 2.2) { o.fire = -1; o.fireS = 1; ig = 0; } }
        u.uIgnite.value = ig; u.uFill.value = L.fill; u.uLine.value = L.line; u.uFlow.value = L.flow; u.uHatch.value = L.hatch; u.uEmit.value = L.emit; u.uHollow.value = L.hollow; u.uGlow.value = L.glow; u.uH.value = L.h + u.uLit.value * .05 + ig * .11;
        if (!carry(o, dt, fx.intro < 1 ? order.indexOf(o) : nth++, arcs.size)) continue;
        if (slot < 12) { const near = u.uShow.value * u.uForm.value / (1 + u.uLift.value * 4); U.uTask.value[slot].set(v.x + u.uShift.value, v.x + (v.y - v.x) * u.uGrow.value + u.uShift.value, (L.glow + u.uLit.value * .5 + u.uIgnite.value + o.red * .6) * u.uAlpha.value * u.uDim.value * near, 0); U.uTaskCol.value[slot++].copy(u.uCol.value).lerp(RED, o.red); }
        if (gone && u.uAlpha.value < .02) drop(o);
      }
      while (slot < 12) U.uTask.value[slot++].z = 0;
      group.updateMatrixWorld(); core.updateMatrixWorld();
    },
    /* The task under the pointer. Thin arcs get at least 8 px of slack on each side. Takes normalised device coordinates or a ready Raycaster. */
    pick(at, camera) {
      let r = at; if (!at.isRaycaster && !at.ray) { ray.setFromCamera(at, camera); r = ray; } group.updateMatrixWorld(); inv.copy(group.matrixWorld).invert(); O.copy(r.ray.origin).applyMatrix4(inv); D.copy(r.ray.direction).transformDirection(inv);
      let best = "", far = 8 / place3[2];
      for (const o of arcs.values()) { if (o.dead || Math.abs(D.z) < 1e-4) continue; const t = (o.u.uH.value - O.z) / D.z, x = O.x + D.x * t, y = O.y + D.y * t, rad = Math.hypot(x, y); if (t < 0 || rad < .5) continue;
        const mid = (o.a + o.b) / 2; let dh = Math.atan2(x, y) / HOUR + 12 - mid; dh -= Math.round(dh / 24) * 24; const along = Math.max(0, Math.abs(dh) - (o.b - o.a) / 2) * HOUR * rad, across = Math.max(0, o.r0 - rad, rad - o.r1), d = Math.hypot(along, across);
        if (d < far || d === 0 && far === 0 && o.id === lit) { far = d; best = o.id; } }
      return best;
    },
    /* World position of an hour on the tilted ring. Pass `out` to avoid an allocation. */
    point(hour, k = 1, out = new THREE.Vector3()) { const g = (hour - 12) * HOUR; return out.set(Math.sin(g) * k, Math.cos(g) * k, 0).applyEuler(group.rotation).multiplyScalar(place3[2]).add(group.position); },
    impact({id = "", color = "#ffffff", strength = 1} = {}) {
      const o = arcs.get(id); if (o) { o.to = LOOK.done; o.done = 1; o.gap = 0; } if (still) return;
      const w = waves[turn]; U.uWaveCol.value[turn].set(color); w.t = 0; w.s = clamp(strength, .2, 1.6); turn = 1 - turn; U.uFlashCol.value.set(color); flash = flash >= 0 && flash < .25 ? flash : 0; flashS = clamp(strength, .2, 1.3); if (o) { o.fire = -.12; o.fireS = 1; }
    },
    /* ---- the moments ---- */
    /* Opening, 0..1: the core ignites, the rings fly in and lock, the arcs shoot into place. 1 is the normal look. */
    intro(p) { fx.intro = clamp(p, 0, 1); },
    /* One turn of the measuring beam from now, 0..1. Below 0 it is off. */
    scan(p) { fx.scan = p; },
    /* These arcs turn red and tremble, k 0..1. The colour fades by itself after alarm([], 0), so it carries over into travel(). */
    alarm(ids, k) { for (const o of arcs.values()) o.redTo = k > 0 && ids.includes(o.id) ? Math.min(1, k) : 0; },
    /* Like setDay, but what changed its time flies there; what is gone leaves outwards; what is new lands from above. */
    travel(d, ms = 900) {
      if (still || !day || day.iso !== d.iso) return api.setDay(d); if (rest.size > 60) rest.clear();
      const was = new Map(); for (const o of arcs.values()) was.set(o.id, [o.u.uArc.value.x + o.u.uShift.value, o.u.uArc.value.y - o.u.uArc.value.x, o.dead]);
      api.setDay(d); const list = [];
      for (const o of [...arcs.values()].sort((a, b) => a.a - b.a)) { const w = was.get(o.id), v = o.u.uArc.value;
        if (!w) { o.wait = 0; o.u.uGrow.value = o.u.uAlpha.value = 1; Object.assign(o.look, o.to); list.push([o, "land"]); } else if (o.dead) { if (o.fly?.kind !== "leave") list.push([o, "leave"]); } else if (Math.abs(w[0] - o.a) > .02) { v.x = o.a; v.y = o.a + w[1]; list.push([o, "move", w[0]]); } }
      const gap = list.length > 1 ? Math.min(.13, ms * .00045 / (list.length - 1)) : 0; list.forEach(([o, kind, from], i) => { o.fly = {kind, from, t: 0, wait: i * gap, dur: ms / 1000 - gap * (list.length - 1)}; o.fire = -1; if (kind === "move") o.u.uShift.value = from - o.a; });
    },
    /* World position of an arc's middle, also after it has gone. */
    centreOf(id, out = new THREE.Vector3()) { const o = arcs.get(id), s = o ? spot(o) : rest.get(id); if (!s) return out.copy(group.position); const g = (s[0] - 12) * HOUR; return out.set(Math.sin(g) * s[1], Math.cos(g) * s[1], s[2]).applyEuler(group.rotation).multiplyScalar(place3[2]).add(group.position); },
    /* The arc materialises out of grains, 0 (invisible) .. 1 (normal). It may be called before the arc exists. */
    form(id, k) { if (k >= 1) { forms.delete(id); return; } forms.set(id, Math.max(0, k)); const o = arcs.get(id); if (o && !o.dead) { o.wait = 0; o.u.uGrow.value = o.u.uAlpha.value = 1; } },
    /* Inside the core, k 0..1: only the corona is left, and it is the clock: `left` 1..0 drains it clockwise from the top. */
    focus(k, left = 1) { fx.focus = clamp(k, 0, 1); fx.left = clamp(left, 0, 1); },
    /* All done, 0..1: collapse, two shells, rays. 1 is the calm golden corona that stays. */
    nova(p) { fx.nova = clamp(p, 0, 1); },
    dim(a) { U.uAll.value = clamp(a, 0, 1); },
    centre(out = new THREE.Vector3()) { return out.copy(group.position); },
    dispose() { for (const o of [...arcs.values()]) drop(o); for (const x of trash) x.dispose(); scene.clear(); },
  };
  return api;
}
