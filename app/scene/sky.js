// The living sky: a full-screen nebula plus three star layers, drawn behind everything.
//   1. "nebula" pass, at reduced size: two domain-warped fbm cloud sheets, dust lanes, lights inside the clouds,
//      the pulse waves, both themes, and the WCAG luminance limits (text lies on this, so they are enforced here).
//   2. "sky" pass, at full size: upsamples it and dithers.
//   3. stars: one instanced draw of small quads, so they stay crisp at any quality and can stretch into streaks.
// Controls for the key moments: pulse (a wave), warp (a rush forward), aurora (curtains of light), S.travel and S.depth (the camera).
// Shaders work in linear light and in world pixels (origin at the window centre, +y up).
import * as THREE from "../vendor/three.module.js";

const MAX_PULSES = 3, PULSE_S = 1.6, STILL_T = 40;

// One entry per time of day. void = the gaps, a/b/c = cloud hues from cool to warm, lite = light sources and sun haze.
// fill = how much of the void colour shows. pale* = the light theme. sun = position in half-windows; horizon = how strongly hue follows height; band = galaxy.
const PHASES = {
  dawn:  { void: "#0c2a3c", a: "#14808c", b: "#e0457f", c: "#ff6a68", lite: "#ff8580", paleA: "#a9e2e4", paleB: "#ffc4d6", paleC: "#ffd6b0", sun: [-0.62, -1.0], sunR: 0.95, sunK: 0.9, horizon: 0.95, band: 0, fill: 0.12, stars: 0.4 },
  day:   { void: "#04296e", a: "#0a56cc", b: "#0ea2cf", c: "#4fd0e8", lite: "#ff7d6a", paleA: "#acd2ff", paleB: "#aeeafa", paleC: "#ffe6ac", sun: [0.72, 1.02], sunR: 1.0, sunK: 1.15, horizon: -0.35, band: 0, fill: 0.42, stars: 0.12 },
  dusk:  { void: "#240a45", a: "#6420b4", b: "#d61f78", c: "#ff5a62", lite: "#ff6b7c", paleA: "#d3c2ff", paleB: "#ffbfda", paleC: "#ffd29a", sun: [0.5, -0.98], sunR: 1.05, sunK: 1.1, horizon: 1.15, band: 0, fill: 0.14, stars: 0.5 },
  night: { void: "#050a2c", a: "#2f2fc0", b: "#0b7f8c", c: "#7a35dc", lite: "#86a4ff", paleA: "#bdc8ff", paleB: "#aee6e6", paleC: "#dac4ff", sun: [-0.3, 1.25], sunR: 0.8, sunK: 0.25, horizon: 0, band: 1, fill: 0.1, stars: 1 },
};
// Warm hues lean to rose: at the low luminance that text needs, pure amber turns brown.
// Each phase holds, then blends into the next one over about an hour and a half.
const KEYS = [[4.6, "night"], [6.0, "dawn"], [7.2, "dawn"], [8.8, "day"], [16.3, "day"], [17.9, "dusk"], [19.3, "dusk"], [20.8, "night"], [28.6, "night"]];
const COLOURS = ["void", "a", "b", "c", "lite", "paleA", "paleB", "paleC"], NUMBERS = ["sunR", "sunK", "horizon", "band", "fill", "stars"];

const smooth = x => x * x * (3 - 2 * x);
const lum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

const QUAD_VS = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const NEBULA_FS = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uNoise;
  uniform vec2 uSize, uPointer, uSun, uTravel, uWarpAt;
  uniform float uTime, uScroll, uDepth, uWarp, uFlow, uAurora, uDark, uSunR, uSunK, uHorizon, uBand, uFill;
  uniform int uOct;
  uniform vec3 uVoid, uA, uB, uC, uLite, uAccent, uPaleA, uPaleB, uPaleC;
  uniform vec4 uPulse[${MAX_PULSES}];     // x, y, age 0..1, strength
  uniform vec3 uPulseCol[${MAX_PULSES}];
  const vec3 LUM = vec3(.2126, .7152, .0722);
  const mat2 ROT = mat2(.8, .6, -.6, .8);

  // Four independent smooth noises in one fetch: the quintic goes into the lookup, the GPU does the lerp.
  vec4 noise(vec2 p) {
    vec2 i = floor(p), f = p - i;
    f = f * f * f * (f * (f * 6. - 15.) + 10.);
    return texture2D(uNoise, (i + f + .5) / 256.);
  }
  // Every octave drifts its own way, so shapes evolve instead of only sliding past.
  // x, y, z are plain fbm; w is ridged, which gives thin bright filaments at every scale.
  vec4 fbm(vec2 p, int oct, float t) {
    vec4 s = vec4(0.); float a = .5, n = 0.; vec2 v = vec2(t, -.6 * t);
    for (int i = 0; i < 7; i++) {
      if (i >= oct) break;
      vec4 x = noise(p + v); x.w = 1. - abs(2. * x.w - 1.); x.w *= x.w;
      s += a * x; n += a;
      p = ROT * p * 2.03 + 17.3; v = vec2(-v.y, v.x) * 1.35; a *= .55;
    }
    return s / n;
  }
  vec3 ramp(vec3 a, vec3 b, vec3 c, float h) { return mix(mix(a, b, smoothstep(.22, .5, h)), c, smoothstep(.56, .88, h)); }
  vec3 soft(vec3 a, vec3 b, vec3 c, float h) { return mix(mix(a, b, smoothstep(.05, .6, h)), c, smoothstep(.45, 1., h)); }
  // Leaves small values alone and never exceeds the limit.
  float knee(float x, float lim) { float k = x / lim; return x / pow(1. + k * k * k, 1. / 3.); }

  // The foot of curtain number id at x: long bends with smaller folds on them.
  float foot(float x, float id, float t) { return (noise(vec2(x * .8 + t * .035, id * 3.7 + t * .025)).x - .5) * .62 + (noise(vec2(x * 2.7 - t * .06, id * 5.3 - t * .04)).y - .5) * .17; }
  // Curtains of light, near to far: a sharp foot, tall vertical rays that fade upward, brighter where the cloth folds
  // edge-on. rgb = colour times brightness, a = brightness.
  vec4 aurora(vec2 px, vec2 cam, float t) {
    vec2 p = px / uSize.y; vec4 sum = vec4(0.); int n = uOct > 6 ? 4 : uOct > 4 ? 3 : 2;
    for (int i = 0; i < 4; i++) {
      if (i >= n) break;
      float id = float(i), z = 1. + .38 * id, x = (p.x * (1. - .2 * (p.y + .5)) + cam.x / z) * z + id * 7.3;   // rays lean together toward the zenith
      float y0 = foot(x, id, t), fold = abs(foot(x + .012, id, t) - y0) / .012, y = p.y + cam.y / z - (y0 / z - .3 + .17 * id);
      if (y < -.03) continue;
      vec4 a = noise(vec2(x * 1.3 + t * .05, id * 2.1 + t * .06));
      float ray = noise(vec2(x * 15. + t * .22, id * 9. + t * .16)).x * .6 + noise(vec2(x * 43. - t * .3, id * 4. + t * .22)).y * .4;
      float v = y / ((.34 + .5 * a.x) / (.7 + .3 * z)) * (1.5 - ray);           // each ray has its own height
      float I = smoothstep(-.012, .022, y) * exp(-v * 1.7) * mix(.3 + .8 * ray, smoothstep(.26, .74, ray) * 1.5, smoothstep(0., .3, v)) * (.25 + 1.2 * smoothstep(.3, .65, a.y)) * (.65 + .55 * min(fold, 2.2)) * pow(.82, id);
      I *= 1. + .9 * exp(-y * y * 900.);
      vec3 c = mix(mix(vec3(.02, 1., .56), vec3(0., .62, 1.), smoothstep(.02, .42, v + (a.z - .5) * .7)), vec3(.56, .1, 1.), smoothstep(.36, .95, v + (a.w - .5) * .8));
      sum += vec4(c, 1.) * I;
    }
    return sum;
  }

  void main() {
    vec2 px = (vUv - .5) * uSize, half_ = uSize * .5, e = px / half_;
    float t = uTime;

    // Pulses push the clouds outward at the crest and pull them back behind it.
    vec4 rough = noise(px / 210. + t * .1) * .65 + noise(px / 88. - t * .1) * .35;   // the front is ragged, not a compass circle
    vec2 push = vec2(0.); vec3 crest = vec3(0.); float trough = 0.;
    for (int i = 0; i < ${MAX_PULSES}; i++) {
      vec4 u = uPulse[i]; if (u.w <= 0.) continue;
      vec2 d = px - u.xy; float r = length(d) + 1e-3;
      float grow = 1. - pow(1. - u.z, 1.5), far = length(half_) * 1.15, w = mix(60., 170., grow);
      float x = (r * (1. + .34 * (rough.x - .5)) - grow * far) / w, fade = u.w * smoothstep(0., .12, u.z) * smoothstep(1., .55, u.z);
      // steep in front, a long soft tail behind
      float ring = exp(-x * x * (x > 0. ? 1.3 : .6)), wake = exp(-pow(x + 2.6, 2.) * .4);
      push += d / r * smoothstep(0., 90., r) * (ring - .5 * wake) * 58. * fade;
      crest += uPulseCol[i] * (ring + .12 * exp(-r * r / 30000.) * (1. - u.z)) * fade;
      trough += wake * fade;
    }
    vec2 q = px - push, o = px - uWarpAt; float or = length(o) + 1.;
    q = uWarpAt + (q - uWarpAt) / (1. + .3 * uWarp);              // a rush forward: the clouds swell from the point we fly to
    // Long rays of light along the flight, from noise read around the point: thin across, slow along.
    float rays = 0.; if (uWarp > .001) rays = smoothstep(.5, .85, noise(o / or * 21. + vec2(7. + log(or) * .5 - uFlow * 1.4)).x * .6 + noise(o / or * 47. - log(or) * .8 + uFlow * 2.).y * .4) * smoothstep(20., 260., or) * uWarp;

    vec2 pf = (q / (1. + .24 * uDepth) + uTravel * .11 + uPointer * 14. - vec2(0., uScroll * .035)) / 620.;   // far sheet
    vec2 pn = (q / (1. + .4 * uDepth) + uTravel * .19 + uPointer * 46. - vec2(0., uScroll * .11)) / 430.;   // near sheet
    pf += vec2(t * .011, t * .004); pn += vec2(-t * .034, t * .012);

    vec4 w = fbm(pf * .8 + 3.1, 2, t * .035) - .5;
    vec4 w2 = fbm(pn * .75 + 41.7 + w.yz, 2, t * .05) - .5;
    vec2 cf = pf * 1.5 + w.xy * 1.15, cn = pn * 1.3 + w2.xy * 1.05;
    vec4 f = fbm(cf, uOct, t * .03), g = fbm(cn, uOct, t * .045);

    // A second look, a little toward the light, gives relief: slopes that face the light are lit, the others fall dark.
    vec2 toSun = normalize(uSun * half_ - px + 1e-3);
    float lf = f.x - fbm(cf + toSun * .09, uOct - 1, t * .03).x, ln = g.x - fbm(cn + toSun * .08, uOct - 1, t * .045).x;

    float df = smoothstep(.36, .7, f.x), dn = smoothstep(.47, .7, g.x);
    float rimF = clamp(.42 + lf * 7., 0., 1.9), rimN = clamp(.36 + ln * 8., 0., 2.2);
    // Dust: dark lanes, broken up so that they do not read as contour lines.
    float lane = smoothstep(.56, .74, f.z) * (.45 + .55 * smoothstep(.35, .6, g.z)); lane = max(lane, smoothstep(.78, .97, 1. - abs(2. * g.z - 1.)) * smoothstep(.45, .62, f.z) * .8);
    float fil = smoothstep(.42, .8, g.w) * (.25 + .75 * dn), filF = smoothstep(.4, .78, f.w);

    // The galaxy band crosses the night sky at a slant, with its own dark rift.
    vec2 b = mat2(.83, -.56, .56, .83) * (q + uPointer * 9.) / 900.;
    float by = b.y + w.y * .28 - .06, band = exp(-by * by * 22.) * uBand, spine = exp(-by * by * 95.) * uBand, rift = exp(-pow(by + w2.z * .3 + .015, 2.) * 700.) * smoothstep(.38, .55, g.z) * uBand;

    float hue = clamp((f.y - .5) * 2.6 + .42 - uHorizon * e.y * .42 + w.z * .7, 0., 1.);
    float hueN = clamp((g.y - .5) * 2.8 + .5 - uHorizon * e.y * .5, 0., 1.);
    vec2 sd = (px - uSun * half_) / (half_.y * 1.5 * uSunR); float sun = exp(-dot(sd, sd) * 1.6) * uSunK;
    // Soft lights buried in the clouds, wandering slowly.
    vec2 l1 = px - half_ * vec2(-.62 + .09 * sin(t * .11), .52 + .1 * cos(t * .09)), l2 = px - half_ * vec2(.66 + .08 * cos(t * .08), -.34 + .12 * sin(t * .1)), l3 = px - half_ * vec2(.08 + .16 * sin(t * .06), .1 + .1 * cos(t * .07));
    float g1 = exp(-dot(l1, l1) / 62000.), g2 = exp(-dot(l2, l2) / 80000.), g3 = exp(-dot(l3, l3) / 52000.);

    vec4 au = vec4(0.); if (uAurora > .001) au = aurora(q, (uTravel * .15 + uPointer * 26.) / uSize.y, t);

    vec3 outC = vec3(0.); float seen = 1.;
    if (uDark > .001) {
      vec3 far = ramp(uA, uB, uC, hue), near = mix(ramp(uA, uB, uC, hueN), uAccent, .16);
      float glow = g1 + g2 * 1.1 + g3 * .8;                      // where the clouds are lit from inside
      vec3 c = uVoid * (uFill + .16 * f.w);
      c *= 1. - .35 * uBand * (1. - band);
      c += far * df * (1. - .45 * uBand * (1. - band)) * (.012 + .085 * rimF) * (.55 + 1.6 * glow + .7 * sun);
      c += far * filF * df * .05;
      c += mix(uA, uC, clamp(.5 + w.y * 2., 0., 1.)) * band * (.03 + .5 * f.x * f.x * (.4 + rimF)) * (1. - .9 * rift);
      c += mix(uLite, vec3(1., .72, .6), clamp(.5 + w2.z * 2.5, 0., 1.)) * spine * (.008 + .09 * f.x * f.x * rimF) * (1. - .92 * rift);
      c = mix(c, uLite * (.02 + .1 * df * rimF), smoothstep(.3, .85, sun) * .9);   // replaces the blue: adding it would only make grey
      c += (mix(uB, uAccent, .2) * g1 + uC * g2 + uA * g3) * (.012 + .16 * df * rimF);
      c *= 1. - .88 * lane;
      dn *= 1. - .55 * band; float an = dn * .85;
      c = c * (1. - an) + near * dn * (.006 + .1 * rimN * rimN) * (.5 + 1.5 * glow + .8 * sun);
      c += mix(near, uLite, .35) * fil * .055 * (.25 + rimN) * (.4 + glow + sun);
      c += uLite * sun * dn * rimN * .07;
      // The wave recolours and lifts what it passes, so the cloud relief stays visible inside it.
      float wave = max(crest.r, max(crest.g, crest.b)), Lc = dot(c, LUM);
      c *= 1. - .5 * clamp(trough, 0., 1.);
      c = mix(c, crest / max(dot(crest, LUM), .05) * (Lc * 2.3 + .004 + .014 * filF), min(wave * .72, .8));
      c = max(mix(vec3(dot(c, LUM)), c, 1.3), 0.);               // overlapping hues go grey; put the colour back
      c = c * (1. + .7 * uWarp) + mix(near, uLite, .4) * rays * (.02 + .05 * dot(e, e));
      if (uAurora > .001) { // the clouds sink back so that the curtains stand out against the dark
        float La = dot(c, LUM);
        c = mix(c, mix(c * .42, La * vec3(.62, .3, 2.6), .62) * (1. - .7 * min(au.a, 1.)), uAurora);   // cooler too: green over red clouds would clash
        c += au.rgb * uAurora * (.012 + .03 * au.a);
        c = max(mix(vec3(dot(c, LUM)), c, 1. + .15 * uAurora), 0.);
      }
      // The limit: 0.031 where text lies, opening up to 0.092 only at the window's rim.
      vec2 m = abs(e); float rim = pow(pow(m.x, 8.) + pow(m.y, 8.), 1. / 8.);
      float lim = mix(.031, .092, smoothstep(.88, 1.07, rim)), L = dot(c, LUM);
      c *= knee(L, lim) / max(L, 1e-5);
      outC += c * uDark;
      seen = (1. - .75 * dn) * (1. - .55 * lane) * (1. - .3 * df);
    }
    if (uDark < .999) {
      // k is how deep the tint is: 0 = a white, sunlit cloud top, 1 = a shaded hollow. Relief lives in k, colour in the hue.
      vec3 sky = soft(uPaleA, uPaleB, uPaleC, hue), cloud = soft(uPaleA, uPaleB, uPaleC, hueN);
      float k = mix(.92, .95 - .75 * rimF, df); k = mix(k, 1., .6 * lane); k = mix(k, 1.08 - .95 * rimN, dn * .92); k = clamp(k - .3 * fil, 0., 1.); k = clamp(mix(k, .25, rays * .9), 0., 1.);
      vec3 tint = 1. - mix(sky, cloud, dn * .9); tint *= .18 / max(dot(tint, LUM), .02);   // every hue gets the same depth
      if (uAurora > .001) { vec3 at = 1. - mix(au.rgb / max(au.a, 1e-3), vec3(.8, .86, 1.), .5); at *= .18 / max(dot(at, LUM), .02); float av = smoothstep(.02, .75, au.a) * uAurora; tint = mix(tint, at, av); k = mix(k * (1. - .45 * uAurora), 1., av); }
      vec3 c = 1. - min(tint, 1.) * k;
      c = mix(c, mix(vec3(1.), uLite, .12), clamp(sun * .4, 0., .6));
      c *= mix(vec3(1.), mix(uAccent / max(max(uAccent.r, uAccent.g), max(uAccent.b, 1e-3)), vec3(1.), .55), .28 * (g1 + g2) + .06);
      c = mix(c, vec3(1.), clamp(trough, 0., 1.) * .75);   // here the wake is a white glow behind a coloured front
      vec3 cr = crest / (1. + crest); c *= 1. - .42 * (max(cr.r, max(cr.g, cr.b)) - cr) * (.55 + .45 * k);
      float D = max(1. - dot(c, LUM), 1e-5);
      c = 1. - (1. - c) * min(1., .182 / D);   // luminance never under 0.818
      outC += c * (1. - uDark);
    }
    gl_FragColor = vec4(outC, seen);
  }`;

const SKY_FS = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform sampler2D uMap;
  uniform vec2 uSize, uWarpAt;
  uniform float uDither, uWarp;
  void main() {
    vec3 col = texture2D(uMap, vUv).rgb;
    if (uWarp > .001) { // zoom blur, always sampled inward so that the brighter rim never bleeds into the text area
      vec2 to = uWarpAt / uSize + .5 - vUv; float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      for (int i = 0; i < 5; i++) col += texture2D(uMap, vUv + to * (float(i) + j) * .046 * uWarp).rgb;
      col /= 6.;
    }
    gl_FragColor = vec4(col, 1.);
    #include <colorspace_fragment>
    // Triangular noise of one 8-bit step hides the banding in the slow dark gradients. Static, so it never shimmers.
    vec2 c = gl_FragCoord.xy; float a = fract(52.9829189 * fract(dot(c, vec2(.06711056, .00583715)))), b = fract(52.9829189 * fract(dot(c + 47.3, vec2(.00583715, .06711056))));
    gl_FragColor.rgb += (a + b - 1.) / 255. * uDither;
  }`;

const STAR_VS = /* glsl */`
  attribute vec4 aStar;   // u, v in 0..1, layer 0..2 (3 = galaxy dust, 4 = only seen in a warp), seed
  attribute vec2 aLook;   // size px, glint 0|1
  uniform sampler2D uMap;
  uniform vec2 uSize, uPointer, uTravel, uWarpAt;
  uniform float uTime, uScroll, uDepth, uWarp, uFlow, uDpr, uStars, uBand, uDark;
  uniform vec3 uB, uC;
  varying vec4 vCol; varying vec2 vPx, vSpike; varying vec3 vShape;   // vShape: radius px, streak length px, glint
  void main() {
    float l = min(aStar.z, 2.), seed = aStar.w, vis = uStars, hue = fract(seed * 13.7), len = 0., size = aLook.x * (aLook.y > .5 ? .5 : .36), cover = 0.;
    vec3 col = mix(vec3(.62, .76, 1.), hue > .75 ? vec3(1., .78, .58) : vec3(1.), smoothstep(.3, .8, hue));
    vec2 p, tail;
    if (aStar.z > 3.5) {  // the rush: real depth, z runs from 1 (far) to 0 (past us)
      float z = fract(seed - uFlow * (.7 + .5 * hue)), turn = aStar.x * 6.2831853, reach = length(uSize) * (.1 + .62 * sqrt(aStar.y));
      vec2 ray = vec2(cos(turn), sin(turn)) * reach * .2;
      p = uWarpAt + ray / (z + .015); tail = uWarpAt + ray / (z + .015 + .24 * uWarp);
      vis = smoothstep(.1, .85, uWarp) * smoothstep(1., .72, z) * smoothstep(.0, .08, z); size = .55 + .9 * (1. - z);
      vec3 tint = hue < .5 ? uB : uC; col = mix(col, tint / max(max(tint.r, tint.g), max(tint.b, .01)), .45) * (.45 + .55 * fract(seed * 5.3));
      cover = (1. - uDark) * vis * .5; col = mix(mix(uC, uB, hue) * cover, col * vis, uDark);   // on the pale sky a streak is a tinted line, not a light
    } else {
      vec2 k = l < .5 ? vec2(7., .04) : l < 1.5 ? vec2(24., .13) : vec2(60., .3);   // pointer px, scroll factor
      float go = l < .5 ? .25 : l < 1.5 ? .5 : .9;                                  // share of the camera's travel
      vec2 box = uSize + 160., move = -uPointer * k.x + vec2(0., uScroll * k.y) - uTravel * go + vec2(1.2, .35) * (l * l * 1.6 + .5) * uTime;
      if (aStar.z > 2.5) {  // along the band: same slant as in the nebula, and travel only slides it along itself
        float bl = max(2340., length(uSize) * 1.1);
        vec2 b = vec2((fract(aStar.x - dot(uTravel, vec2(.83, .56)) * .2 / bl) - .5) * bl, 54. + (aStar.y - .5) * 450. * (.5 + seed));
        p = mat2(.83, .56, -.56, .83) * b - uPointer * 9.; vis *= uBand; go = .2;
      } else p = (fract(aStar.xy + move / box) - .5) * box;
      p *= 1. + uDepth * go;
      vec2 e = abs(p / uSize * 2.);
      if (l < 1.5 || aStar.z > 2.5) vis *= mix(1., mix(.36, 1., smoothstep(.76, 1., max(e.x, e.y))), 1. - uWarp);   // quiet behind text
      vis *= .82 + .18 * sin(uTime * (.7 + .8 * fract(seed * 7.1)) + seed * 40.);  // 4 to 9 s: breathing, not twinkling
      vis *= mix(1., texture2D(uMap, p / uSize + .5).a, l < 1.5 ? 1. : .4);
      col *= vis * (l < .5 ? .3 + .3 * fract(seed * 3.3) : l < 1.5 ? .6 : .95);
      vec2 out_ = (p - uWarpAt) * uWarp * (.5 + .5 * go); tail = p - out_ * .42; p += out_ * .2;
      col *= (1. - (aStar.z > 2.5 ? .88 : .6) * smoothstep(.1, .8, uWarp)) / (1. + .05 * length(out_));   // the same light, spread over a longer line
    }
    vec2 d = p - tail; len = length(d); d = len > .01 ? d / len : vec2(1., 0.);
    float pad = size + 1. / uDpr; vec2 c = position.xy;
    vec2 at = (c.x > 0. ? p : tail) + d * c.x * pad + vec2(-d.y, d.x) * c.y * pad;
    vPx = vec2(c.x > 0. ? pad : -len - pad, c.y * pad); vSpike = (d * c.x + vec2(-d.y, d.x) * c.y) * pad / size;
    vShape = vec3(size, len, aLook.y * (1. - smoothstep(0., .1, uWarp))); vCol = vec4(col, cover);
    gl_Position = vec4(at / uSize * 2., 0., vis < .01 ? -9. : 1.);
  }`;
const STAR_FS = /* glsl */`
  precision highp float;
  uniform float uDpr;
  varying vec4 vCol; varying vec2 vPx, vSpike; varying vec3 vShape;
  void main() {
    float r = length(vec2(max(vPx.x, 0.) + min(vPx.x + vShape.y, 0.), vPx.y)), soft = .6 / uDpr, a;   // distance to the streak's spine
    if (vShape.z > .01) { // a small core, a faint halo and four soft spikes
      vec2 s = abs(vSpike); float q = length(vSpike), edge = 1. - smoothstep(.55, 1., q);
      a = (exp(-q * q * 90.) * 1.2 + exp(-q * q * 9.) * .1 + (exp(-s.x * 38.) * exp(-s.y * 4.5) + exp(-s.y * 38.) * exp(-s.x * 4.5)) * .38) * edge * vShape.z;
    } else { float w = min(vShape.x, 1.9); a = 1. - smoothstep(w - soft, w + soft, r); }
    a *= mix(1., clamp(1. + vPx.x / max(vShape.y, 1.), 0., 1.), smoothstep(3., 30., vShape.y));   // the tail fades
    gl_FragColor = vec4(vCol.rgb * a, 1.);
    #include <colorspace_fragment>
    gl_FragColor.a = vCol.a * a;
  }`;

export function createSky() {
  const camera = new THREE.Camera(), quad = new THREE.PlaneGeometry(2, 2);
  let W = 0, H = 0, D = 1, target = null, key = "";

  // White noise, the same on every load so that captures are comparable.
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const bytes = new Uint8Array(256 * 256 * 4).map(() => rnd() * 256);
  const noise = new THREE.DataTexture(bytes, 256, 256);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.minFilter = noise.magFilter = THREE.LinearFilter; noise.needsUpdate = true;

  const shared = { uSize: { value: new THREE.Vector2(1, 1) }, uPointer: { value: new THREE.Vector2() }, uTime: { value: 0 }, uScroll: { value: 0 }, uBand: { value: 0 }, uMap: { value: null }, uTravel: { value: new THREE.Vector2() }, uDepth: { value: 0 }, uWarp: { value: 0 }, uWarpAt: { value: new THREE.Vector2() }, uFlow: { value: 0 }, uDark: { value: 1 } };
  const uni = { ...shared, uNoise: { value: noise }, uAurora: { value: 0 }, uSun: { value: new THREE.Vector2() }, uSunR: { value: 1 }, uSunK: { value: 1 }, uHorizon: { value: 0 }, uFill: { value: 0 }, uOct: { value: 5 }, uAccent: { value: new THREE.Color() },
    uPulse: { value: Array.from({ length: MAX_PULSES }, () => new THREE.Vector4()) }, uPulseCol: { value: Array.from({ length: MAX_PULSES }, () => new THREE.Color()) } };
  for (const c of COLOURS) uni["u" + c[0].toUpperCase() + c.slice(1)] = { value: new THREE.Color() };
  const flat = { depthTest: false, depthWrite: false, toneMapped: false };
  const mat = new THREE.ShaderMaterial({ ...flat, uniforms: uni, vertexShader: QUAD_VS, fragmentShader: NEBULA_FS });
  const skyMat = new THREE.ShaderMaterial({ ...flat, uniforms: { ...shared, uDither: { value: 1 } }, vertexShader: QUAD_VS, fragmentShader: SKY_FS });

  // Counts are for a 1440x900 window; larger windows draw more of the buffer.
  const stars = [], looks = [], layers = [[0, 520], [3, 820], [1, 190], [2, 64]], RUSH = 440, CAP = 3600;
  const total = layers.reduce((n, l) => n + l[1], 0);
  for (let i = 0; i < RUSH; i++) { stars.push(rnd(), rnd(), 4, rnd()); looks.push(1, 0); }   // first, so they are always in the drawn range
  for (let i = RUSH; i < CAP; i++) {
    let r = rnd() * total, layer = 0; for (const [l, n] of layers) { layer = l; if ((r -= n) < 0) break; }
    const glint = layer === 2 && rnd() < 0.14;
    stars.push(rnd(), layer === 3 ? (rnd() + rnd() + rnd()) / 3 : rnd(), layer, rnd());
    looks.push(glint ? 20 + rnd() * 20 : layer === 0 ? 1.5 + rnd() * 0.5 : layer === 3 ? 1.2 + rnd() * 0.6 : layer === 1 ? 2.1 + rnd() * 0.6 : 2.9 + rnd() * 0.9, glint ? 1 : 0);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute("aStar", new THREE.InstancedBufferAttribute(new Float32Array(stars), 4));
  geo.setAttribute("aLook", new THREE.InstancedBufferAttribute(new Float32Array(looks), 2));
  const starUni = { ...shared, uB: uni.uB, uC: uni.uC, uDpr: { value: 1 }, uStars: { value: 1 } };
  // Adds light (or, on the pale sky, covers a little) but leaves the target's alpha at 1.
  const starMat = new THREE.ShaderMaterial({ ...flat, uniforms: starUni, vertexShader: STAR_VS, fragmentShader: STAR_FS, transparent: true, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const points = new THREE.Mesh(geo, starMat);

  const nebula = new THREE.Scene(), sky = new THREE.Scene(), full = new THREE.Mesh(quad, skyMat), cloud = new THREE.Mesh(quad, mat);
  for (const o of [full, cloud, points]) o.frustumCulled = false;
  points.renderOrder = 1; nebula.add(cloud); sky.add(full, points);

  // Palette, blended from the clock.
  const pal = {}; for (const [n, p] of Object.entries(PHASES)) { pal[n] = { ...p }; for (const c of COLOURS) pal[n][c] = new THREE.Color(p[c]); }
  function setHour(hour, accent) {
    const h = (((hour % 24) + 24) % 24) < KEYS[0][0] ? ((hour % 24) + 24) % 24 + 24 : ((hour % 24) + 24) % 24;
    let i = 0; while (i < KEYS.length - 2 && h >= KEYS[i + 1][0]) i++;
    const A = pal[KEYS[i][1]], B = pal[KEYS[i + 1][1]], k = smooth(Math.min(1, Math.max(0, (h - KEYS[i][0]) / (KEYS[i + 1][0] - KEYS[i][0]))));
    for (const c of COLOURS) uni["u" + c[0].toUpperCase() + c.slice(1)].value.lerpColors(A[c], B[c], k);
    const n = {}; for (const c of NUMBERS) n[c] = A[c] + (B[c] - A[c]) * k;
    uni.uSun.value.set(A.sun[0] + (B.sun[0] - A.sun[0]) * k, A.sun[1] + (B.sun[1] - A.sun[1]) * k);
    uni.uSunR.value = n.sunR; uni.uSunK.value = n.sunK; uni.uHorizon.value = n.horizon; uni.uFill.value = n.fill; shared.uBand.value = n.band;
    // Brought to the brightness of the mid cloud hue, so a pale accent does not wash the sky out.
    uni.uAccent.value.copy(accent).multiplyScalar(lum(uni.uB.value) / Math.max(lum(accent), 0.02));
    return n.stars;
  }

  const pulses = []; let warpK = 0, auroraK = 0;
  return {
    points,   // for the harness: lets it measure the sky with and without stars
    resize(w, h, dpr = 1) { W = w; H = h; D = dpr; },
    pulse(x, y, color, strength = 1) {
      if (pulses.length >= MAX_PULSES) pulses.shift();
      const c = new THREE.Color(color ?? "#8fb4ff"), m = Math.max(c.r, c.g, c.b, 0.01); c.multiplyScalar(1 / m); c.setRGB(c.r ** 1.6, c.g ** 1.6, c.b ** 1.6);   // purer hue: it has to read against busy clouds
      pulses.push({ x, y, c, strength, age: 0 });
    },
    // Both are plain levels, 0 = the normal sky. warp: a rush out of the world point (x, y). aurora: curtains of light.
    warp(k, x = 0, y = 0) { warpK = Math.min(1, Math.max(0, k || 0)); if (warpK > 0) shared.uWarpAt.value.set(x, y); },
    aurora(k) { auroraK = Math.min(1, Math.max(0, k || 0)); },
    render(renderer, S, dt) {
      if (S.w !== W || S.h !== H || S.dpr !== D) this.resize(S.w, S.h, S.dpr);
      const q = S.quality ?? 3, div = q >= 3 ? 2 : q === 2 ? 3 : 4, scale = Math.min(D, 1.25) / div;   // clouds are soft: more pixels than this are wasted
      const rw = Math.max(2, Math.ceil(W * scale)), rh = Math.max(2, Math.ceil(H * scale));
      if (key !== rw + "x" + rh) {
        key = rw + "x" + rh; target?.dispose();
        target = new THREE.WebGLRenderTarget(rw, rh, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
        shared.uMap.value = target.texture;
      }
      shared.uSize.value.set(W, H); shared.uTime.value = S.still ? STILL_T : STILL_T + S.t;
      if (S.still) { shared.uPointer.value.set(0, 0); shared.uScroll.value = 0; } else { shared.uPointer.value.copy(S.pointer); shared.uScroll.value = S.scroll; }
      shared.uWarp.value = S.still ? 0 : warpK; shared.uFlow.value = (shared.uFlow.value + (S.still ? 0 : dt * warpK * 1.15)) % 4096; uni.uAurora.value = auroraK;
      if (S.travel && !S.still) shared.uTravel.value.copy(S.travel); else shared.uTravel.value.set(0, 0);
      shared.uDepth.value = S.still ? 0 : S.depth || 0;
      uni.uDark.value = S.dark; uni.uOct.value = q >= 3 ? 7 : q === 2 ? 5 : 4;
      starUni.uDpr.value = D; starUni.uStars.value = setHour(S.hour, S.accent) * S.dark * S.dark;
      points.visible = starUni.uStars.value > 0.01 || shared.uWarp.value > 0.1; geo.instanceCount = RUSH + Math.min(CAP - RUSH, Math.round(total * (W * H) / 1296000 * (q === 1 ? 0.6 : 1)));

      for (const p of pulses) p.age += dt / PULSE_S;
      while (pulses.length && pulses[0].age >= 1) pulses.shift();
      if (S.still) pulses.length = 0;
      for (let i = 0; i < MAX_PULSES; i++) {
        const p = pulses[i]; if (!p) { uni.uPulse.value[i].w = 0; continue; }
        uni.uPulse.value[i].set(p.x, p.y, p.age, p.strength); uni.uPulseCol.value[i].copy(p.c);
      }

      const out = renderer.getRenderTarget(), auto = renderer.autoClear; renderer.autoClear = false;
      renderer.setRenderTarget(target); renderer.render(nebula, camera);
      skyMat.uniforms.uDither.value = out && out.texture.type !== THREE.UnsignedByteType ? 0 : 1;   // a float target holds linear light and has no steps to hide
      renderer.setRenderTarget(out); renderer.render(sky, camera);
      renderer.autoClear = auto;
    },
    dispose() { target?.dispose(); noise.dispose(); quad.dispose(); geo.dispose(); mat.dispose(); skyMat.dispose(); starMat.dispose(); },
  };
}
