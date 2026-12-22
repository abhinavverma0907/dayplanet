/* stage.js: the 3D scene behind the planner. It owns the canvas, the loop, bloom, quality and the Effects setting, and connects the
   sky (sky.js), the day core (ring.js) and the Complete particles (moment.js) to the page. It only reads the planner's state.
   · Effects: Cinematic, Balanced or Off, kept in this browser. Without WebGL 2, or on a software renderer, it is Off and the 2D dial shows.
   · Quality drops by itself when the frame rate stays below 50, and the loop stops while the tab is hidden.
   · prefers-reduced-motion: one still frame, drawn again only when something changes.
   · The canvas scrolls with the page and is put back in place each frame, so the ring never lags behind the text around it. */
import * as THREE from "../vendor/three.module.js";
import {createSky} from "./sky.js";
import {createRing} from "./ring.js";
import {createMoment, rollNumber} from "./moment.js";

const root = document.documentElement, PAD = 140, FOV = 35, HOURS = [12, 15, 18, 21, 24, 27, 6, 9], MODES = ["cinematic", "balanced", "off"];
const reduced = matchMedia("(prefers-reduced-motion: reduce)"), clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- can this device do it? ---------- */
function probe() {
  try {
    const g = document.createElement("canvas").getContext("webgl2"); if (!g) return null;
    const x = g.getExtension("WEBGL_debug_renderer_info"), name = String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)), ok = !!g.getExtension("EXT_color_buffer_float") || !!g.getExtension("EXT_color_buffer_half_float");
    g.getExtension("WEBGL_lose_context")?.loseContext(); return {ok, slow: /swiftshader|llvmpipe|software|basic render/i.test(name) || (navigator.hardwareConcurrency || 8) < 4, soft: /swiftshader|llvmpipe|software|basic render/i.test(name)};
  } catch { return null; }
}
const gpu = probe(), can = !!gpu?.ok;
let mode = localStorage.getItem("planner-fx"); if (!MODES.includes(mode)) mode = !can || gpu.soft ? "off" : gpu.slow ? "balanced" : "cinematic";

/* ---------- bloom: only what is brighter than 1.0, in the area around the ring ---------- */
const QUAD = new THREE.PlaneGeometry(2, 2), VERT = "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }";
const pass = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({vertexShader: VERT, fragmentShader: "varying vec2 v;\n" + frag, uniforms, depthTest: false, depthWrite: false, ...extra});
class Bloom {
  constructor() {
    this.scene = new THREE.Scene(); this.cam = new THREE.Camera(); this.mesh = new THREE.Mesh(QUAD); this.mesh.frustumCulled = false; this.scene.add(this.mesh); this.size = 0; this.mips = [];
    this.bright = pass(`uniform sampler2D t; void main(){ vec4 c = texture2D(t, v); float m = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(min(c.rgb * smoothstep(.9, 1.5, m), vec3(9.)), 1.); }`, {t: {value: null}});
    this.down = pass(`uniform sampler2D t; uniform vec2 px; void main(){ vec4 s = texture2D(t, v) * 4.; s += texture2D(t, v + px) + texture2D(t, v - px) + texture2D(t, v + vec2(px.x, -px.y)) + texture2D(t, v + vec2(-px.x, px.y)); gl_FragColor = s / 8.; }`, {t: {value: null}, px: {value: new THREE.Vector2()}});
    this.up = pass(`uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec4 s = (texture2D(t, v + px) + texture2D(t, v - px) + texture2D(t, v + vec2(px.x, -px.y)) + texture2D(t, v + vec2(-px.x, px.y))) * 2.; s += texture2D(t, v + vec2(px.x * 2., 0.)) + texture2D(t, v - vec2(px.x * 2., 0.)) + texture2D(t, v + vec2(0., px.y * 2.)) + texture2D(t, v - vec2(0., px.y * 2.)); gl_FragColor = vec4(s.rgb / 12. * k, 1.); }`, {t: {value: null}, px: {value: new THREE.Vector2()}, k: {value: 1}}, {blending: THREE.AdditiveBlending, transparent: true});
    // the ring over the sky: a filmic shoulder keeps hot colours from clipping flat, and the edge of the area fades out
    this.out = pass(`uniform sampler2D t, b; uniform float k, dark, a, wide, burn; vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
      void main(){ vec4 c = texture2D(t, v); vec3 g = texture2D(b, v).rgb * k * mix(.18, 1., smoothstep(.5, .655, length(v - .5) * wide));   /* no glow behind the text in the middle */ vec2 e = smoothstep(vec2(0.), vec2(.09), v) * smoothstep(vec2(0.), vec2(.09), 1. - v); float f = e.x * e.y;
        vec3 h = c.rgb + g; h /= 1. + burn * (.35 + 1.1 * max(h.r, max(h.g, h.b))); h = mix(h, 1. - exp(-h * 1.15), smoothstep(.55, 1.6, max(h.r, max(h.g, h.b)))); float al = clamp(max(c.a, dot(g, vec3(.33)) * (1. - dark) * .6), 0., 1.);
        gl_FragColor = vec4(srgb(h) * f, al * f) * a; }`, {t: {value: null}, b: {value: null}, k: {value: .85}, dark: {value: 1}, a: {value: 1}, wide: {value: 3.5}, burn: {value: 0}}, {transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation});
  }
  resize(n, samples) {
    if (n === this.size && samples === this.samples) return; this.free(); this.size = n; this.samples = samples; const o = {type: THREE.HalfFloatType, depthBuffer: false};
    this.src = new THREE.WebGLRenderTarget(n, n, {type: THREE.HalfFloatType, samples}); for (let i = 1, s = n >> 1; i <= 5 && s > 8; i++, s >>= 1) this.mips.push(new THREE.WebGLRenderTarget(s, s, o));
  }
  free() { this.src?.dispose(); this.mips.forEach(m => m.dispose()); this.mips = []; this.size = 0; }
  draw(r, mat, target) { this.mesh.material = mat; r.setRenderTarget(target); r.render(this.scene, this.cam); }
  run(r) {
    const m = this.mips, auto = r.autoClear; r.autoClear = false; this.bright.uniforms.t.value = this.src.texture; this.draw(r, this.bright, m[0]);
    for (let i = 1; i < m.length; i++) { this.down.uniforms.t.value = m[i - 1].texture; this.down.uniforms.px.value.setScalar(.5 / m[i].width); this.draw(r, this.down, m[i]); }
    for (let i = m.length - 1; i > 0; i--) { this.up.uniforms.t.value = m[i].texture; this.up.uniforms.px.value.setScalar(.5 / m[i].width); this.up.uniforms.k.value = .9; this.draw(r, this.up, m[i - 1]); }
    r.autoClear = auto; return m[0].texture;
  }
}

/* ---------- the stage ---------- */
let box, gl, sky, ring, moment, bloom, cam, camR, raf = 0, last = 0, W = 0, H = 0, dpr = 1, quality = 3, slow = 0, count = 0, spent = 0, dialEl = null, labels = [], rect = null, need = false, lost = false;
const S = {t: 0, w: 0, h: 0, dpr: 1, hour: 12, dark: 1, accent: new THREE.Color("#7f9dff"), pointer: new THREE.Vector2(), scroll: 0, quality: 3, still: false}, aim = new THREE.Vector2(), v3 = new THREE.Vector3(), v2 = new THREE.Vector2();
const isDark = () => "dark" in root.dataset;
/* any CSS colour (color-mix, oklch …) as #rrggbb, read back from one pixel */
const cv1 = document.createElement("canvas"); cv1.width = cv1.height = 1; const g1 = cv1.getContext("2d", {willReadFrequently: true}), hexes = new Map();
function hex(css) { if (!hexes.has(css)) { g1.clearRect(0, 0, 1, 1); g1.fillStyle = "#888"; g1.fillStyle = css; g1.fillRect(0, 0, 1, 1); const [r, g, b] = g1.getImageData(0, 0, 1, 1).data; hexes.set(css, "#" + [r, g, b].map(x => x.toString(16).padStart(2, "0")).join("")); } return hexes.get(css); }
const shade = document.createElement("i"); shade.hidden = true; document.body.append(shade);
function colours(k) { const key = k + isDark(); if (!hexes.has(key)) { shade.style.cssText = `--k:${k};color:var(--c);background-color:var(--c-dim)`; shade.hidden = false; const s = getComputedStyle(shade); hexes.set(key, [hex(s.color), hex(s.backgroundColor)]); shade.hidden = true; } return hexes.get(key); }

function start() {
  if (!can || gl) return;
  box = document.createElement("div"); box.id = "stage"; box.setAttribute("aria-hidden", "true"); document.body.prepend(box);
  gl = new THREE.WebGLRenderer({antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance"}); gl.autoClear = false; gl.setClearColor(0, 0); gl.outputColorSpace = THREE.SRGBColorSpace; box.append(gl.domElement);
  const mine = gl.domElement; lost = false;
  mine.addEventListener("webglcontextlost", e => { if (gl?.domElement !== mine) return; e.preventDefault(); lost = true; root.classList.remove("fx"); sync(); }); mine.addEventListener("webglcontextrestored", () => { if (gl?.domElement !== mine) return; lost = false; root.classList.add("fx"); sync(); });
  sky = createSky(); ring = createRing(); bloom = new Bloom(); cam = new THREE.PerspectiveCamera(FOV, 1, 10, 8000); camR = cam.clone();
  moment ||= createMoment({getCentre: () => centrePx(), getRadius: () => rect?.r || 0}); (window.requestIdleCallback || setTimeout)(() => moment.warm?.()); S.dark = isDark() ? 1 : 0; quality = mode === "cinematic" ? 3 : 2; slow = 0; resize(); root.classList.add("fx"); sync(); wake();
}
function stop() {
  cancelAnimationFrame(raf); raf = 0; root.classList.remove("fx"); if (!gl) return;
  sky.dispose(); ring.dispose(); bloom.free(); gl.dispose(); gl.forceContextLoss?.(); box.remove(); gl = sky = ring = bloom = null; sync();
}
function resize() {
  if (!gl) return; W = root.clientWidth; H = innerHeight; const h = H + 2 * PAD; dpr = Math.min(devicePixelRatio || 1, mode === "cinematic" ? 1.5 : 1) * (slow > 2 ? .75 : 1);
  gl.setPixelRatio(dpr); gl.setSize(W, h, true); cam.aspect = W / h; cam.position.set(0, 0, h / 2 / Math.tan(FOV * Math.PI / 360)); cam.far = cam.position.z * 3; cam.near = cam.position.z / 20; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); camR.copy(cam);
  Object.assign(S, {w: W, h, dpr}); sky.resize(W, h, dpr); need = true;
}

/* ---------- time: short tweens that run inside the frame loop, so they can be cut short at any moment ---------- */
const ease = {io: k => k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2, out: k => 1 - (1 - k) ** 3, lin: k => k}, tweens = new Set();
function tween(ms, fn, e = ease.io, done, wait = 0) { if (!gl || lost || reduced.matches) { fn(1); done?.(); return null; } const t = {at: performance.now() + wait, ms, fn, e, done}; fn(0); tweens.add(t); wake(); return t; }
function finish_(t) { if (t && tweens.delete(t)) { t.fn(1); t.done?.(); } }
function runTweens(now) { for (const t of [...tweens]) { const k = clamp((now - t.at) / t.ms, 0, 1); if (now < t.at) continue; t.fn(t.e(k)); if (k >= 1) { tweens.delete(t); t.done?.(); } } }

/* ---------- where the ring is: at its dial on Day, far away on other screens, in the middle of the window in Focus and while opening ---------- */
const P = {x: 0, y: 0, r: 200, a: 1}, far = {x: 0, y: 0}; let near_ = 1, mid = 0, midR = .3, side_ = 0, warp = 0, aurora = 0, auroraTo = 0, novaK = 0, opening = false, focusK = 0;
const mix = (a, b, k) => a + (b - a) * k;
function pose() {
  place(); const r0 = rect ? rect.r : Math.min(W, H) * .24, [dx, dy] = rect ? world(rect.cx, rect.cy) : [far.x, far.y], k = rect ? near_ : 0;
  P.x = mix(dx + side_ * W * .7, dx, k); P.y = mix(dy + H * .12, dy, k); P.r = r0 * mix(.22, 1, k); P.a = k;
  if (mid > 0) { const c = midAt(); P.x = mix(P.x, c.x, mid); P.y = mix(P.y, c.y, mid); P.r = mix(P.r, c.r, mid); P.a = Math.max(P.a, Math.min(1, mid * 2)); }
  return P;
}
function midAt() {                // Focus puts the core where the timer's picture is; the opening uses the middle of the window
  const e = focusK > 0 && document.querySelector("#focus[open] .f-stage"), b = e && e.getBoundingClientRect(); if (b?.width) { const [x, y] = world(b.left + b.width / 2, b.top + b.height / 2); return {x, y, r: b.width * .5 * midR / .3}; }
  return {x: 0, y: 0, r: Math.min(W, H) * midR};
}
const toPx = v => { v3.copy(v).project(cam); return {x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * S.h - PAD}; };

/* ---------- one frame ---------- */
let ghost = null;                 // leaving Day: the ring keeps flying from where it was
function place() {                // where the dial is on the page now
  if (!dialEl?.isConnected) return rect = ghost; const b = dialEl.getBoundingClientRect(); if (!b.width) return rect = null;
  const r = b.width * .4; return rect = {left: b.left, top: b.top, w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2, r};
}
const world = (x, y) => [x - W / 2, H / 2 - y];
function centrePx() { place(); return rect ? {x: rect.cx, y: rect.cy} : {x: W / 2, y: -80}; }
function frame(now) {
  raf = 0; if (!gl || lost || document.hidden) return; const dt = clamp((now - last) / 1000, 0, .05), gap = now - last; last = now; S.still = reduced.matches;
  if (!S.still) { S.t += dt; S.pointer.lerp(aim, 1 - Math.exp(-dt * 5)); } S.dark += ((isDark() ? 1 : 0) - S.dark) * (S.still ? 1 : 1 - Math.exp(-dt * 5));
  const d = new Date(); S.hour = Scene.hour ?? d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; S.quality = quality; S.scroll = scrollY;
  gl.domElement.style.transform = `translateY(${scrollY - PAD}px)`; runTweens(now); pose(); aurora += (auroraTo - aurora) * (S.still ? 1 : 1 - Math.exp(-dt * .9)); if (Math.abs(auroraTo - aurora) < .002) aurora = auroraTo;
  S.travel = trav; S.depth = depth; sky.warp?.(warp, P.a > .02 ? P.x : 0, P.a > .02 ? P.y : 0); sky.aurora?.(aurora);
  gl.setRenderTarget(null); gl.setViewport(0, 0, W, S.h); sky.render(gl, S, dt);
  if (P.a > .01 && Math.abs(P.y) < H / 2 + P.r * 2.2) drawRing(dt);
  Scene.frames++; if (S.still) return; tune(gap); raf ||= requestAnimationFrame(frame);     // a tween that ended in this frame may have asked for one already
}
const trav = new THREE.Vector2(); let depth = 0;
function drawRing(dt) {
  const wide = focusK > 0 || novaK > 0 && novaK < 1 ? 5 : 3.5, side = Math.round(P.r * wide), px = Math.min(1400, Math.round(side * dpr / 2) * 2); if (focusK > 0 && F) ring.focus?.(focusK, 1 - elapsed() / F.total);
  ring.place(P.x, P.y, P.r); ring.update(dt, S);
  const left = Math.round(P.x + W / 2 - side / 2), top = Math.round(H / 2 - P.y + PAD - side / 2); camR.setViewOffset(W, S.h, left, top, side, side); bloom.resize(px, quality > 1 ? 4 : 0);
  gl.setRenderTarget(bloom.src); gl.clear(true, true, false); gl.render(ring.scene, camR); const glow = bloom.run(gl);
  gl.setRenderTarget(null); gl.setViewport(left, S.h - top - side, side, side); const u = bloom.out.uniforms; u.t.value = bloom.src.texture; u.b.value = glow; u.dark.value = S.dark; u.burn.value = (W < 700 ? 1.9 : 1) * (novaT ? Math.exp(-(((novaK - .16) / .2) ** 2)) : 0);   /* the supernova keeps its colours instead of turning into a white wall */
  u.a.value = P.a; u.wide.value = wide; bloom.draw(gl, bloom.out, null); gl.setViewport(0, 0, W, S.h);
  if (rect) for (const [h, e] of labels) { const q = toPx(ring.point(h, 1.13)); e.style.transform = `translate(-50%, -50%) translate(${(q.x - rect.left).toFixed(1)}px, ${(q.y - rect.top).toFixed(1)}px)`; }
}
/* Below 50 fps in two 2-second windows in a row: one step down (quality 3, 2, 1, then fewer pixels). The busy first seconds after waking
   don't count. If it then runs at full speed for 20 s, it tries one step up again, once. */
let low = 0, good = 0, retried = false, awake = 0;
function tune(gap) {
  if (gap > 250 || performance.now() - awake < 3000) { count = spent = 0; return; } count++; spent += gap; if (spent < 2000) return; const fps = count / spent * 1000; Scene.fps = Math.round(fps); count = spent = 0;
  if (fps < 50) { good = 0; if (++low > 1 && slow < 3) { low = 0; slow++; quality = Math.max(1, quality - 1); if (slow > 2) resize(); } return; }
  low = 0; if (slow && !retried && ++good >= 10) { retried = true; good = 0; slow--; quality = Math.min(mode === "cinematic" ? 3 : 2, quality + 1); resize(); }
}
function wake() { if (!raf && gl && !lost && !document.hidden) { last = awake = performance.now(); count = spent = low = 0; raf = requestAnimationFrame(frame); } }

/* ---------- what the ring shows ---------- */
let pend = null, shown = null;    // pend: a task just ticked, whose particles haven't reached the core yet
const pctOf = iso => { const [a, b] = count_(iso); return b ? Math.round(100 * a / b) : 0; }, count_ = iso => count_of(peek(iso)), count_of = dd => { const l = dd.tasks.filter(t => t.done || !t.moved); return [l.filter(t => t.done).length, l.length]; };
function dayOf(iso) {
  const p = planOf(iso), live = p.when === "live", [done, total] = count_(iso);
  const blocks = lanes(p.blocks).map(x => { const [c, dim] = colours(track(x.t.track).color), wait = pend && pend.iso === iso && pend.id === x.t.id; return {id: x.t.id, a: wait ? pend.a : x.a, b: Math.max(wait ? pend.b : x.b, (wait ? pend.a : x.a) + .12), state: wait ? pend.state : x.state, auto: !!x.auto, carried: carries(x.t) > 0, lane: x.lane, lanes: x.lanes, color: c, dim}; });
  return {iso, when: p.when, now: live ? p.now : null, end: p.end, open: live ? [p.now, Math.max(p.now, p.end)] : p.when === "future" ? [8, p.end] : null, blocks, contests: groupsOn(iso).map(g => { const a = hoursOn(iso, g.start * 1000); return {a, b: a + g.pick.mins / 60}; }), done: done - (pend?.iso === iso ? 1 : 0), total};
}
function sync() {                 // after every redraw of the page
  document.querySelectorAll("[data-act=fx]").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === mode)); const on = !!gl && !lost; dialEl = view === "day" ? document.querySelector(".dial") : null; labels = []; if (!dialEl) { rect = null; if (on && reduced.matches) wake(); return; }
  dialEl.classList.toggle("in3d", on); dialEl.querySelectorAll(".hls").forEach(e => e.remove()); if (!on) return;
  S.accent.set(hex(getComputedStyle(root).getPropertyValue("--acc").trim().startsWith("light-dark") ? (shade.style.cssText = "color:var(--acc)", getComputedStyle(shade).color) : getComputedStyle(root).getPropertyValue("--acc")));
  const day = dayOf(cur), box = document.createElement("div"); box.className = "hls"; box.setAttribute("aria-hidden", "true");
  for (const h of HOURS) { const near = day.now != null && Math.abs(((h - day.now) % 24 + 36) % 24 - 12) < .9; if (near) continue; const e = document.createElement("span"); e.textContent = h % 6 ? String(h % 12) : `${h % 12 || 12} ${h % 24 < 12 ? "am" : "pm"}`; box.append(e); labels.push([h, e]); }
  dialEl.append(box); if (!hold) { ring.setDay(day); ring.setLit(lit || ""); } if (grow && !grow.on) ring.form?.(grow.id, 0); calmDown(); const el = dialEl.querySelector(".dc-pct"); if (el && pend?.iso === cur) el.textContent = pend.pct + "%";
  need = true; wake();
}

/* ---------- COMPLETE ---------- */
/* The task is already saved and ticked. Its check bursts, the particles fly to the core, and on arrival the ring, the core and the percentage follow. */
function complete({iso, id, x, y, color}) {
  if (!gl || lost || reduced.matches || view !== "day" || iso !== cur) return false;
  pend && land(); const b = shown?.blocks.find(k => k.id === id), pct = shown?.total ? Math.round(100 * shown.done / shown.total) : 0; pend = {iso, id, a: b?.a ?? 8, b: b?.b ?? 8.5, state: b?.state || "later", pct, color, at: performance.now()}; const me = pend;
  const [k] = colours(color); moment.complete({x, y, color: k, to: () => centrePx(), onImpact: () => pend === me && land()}); setTimeout(() => pend === me && land(), 1600); return true;
}
function land() {
  const {iso, id, pct, color} = pend; pend = null; if (!gl || cur !== iso || view !== "day") return; const day = dayOf(iso), [k] = colours(color); shown = day; ring.setDay(day); ring.impact({id, color: k, strength: day.done === day.total ? 1.6 : 1});
  if (allDone(iso)) nova(k); else calmDown();
  const c = centrePx(), [x, y] = world(c.x, clamp(c.y, -60, H + 60)); sky.pulse(x, y, new THREE.Color(k), day.done === day.total ? 1.6 : 1); const el = dialEl?.querySelector(".dc-pct"); if (el) rollNumber(el, pct, pctOf(iso), {suffix: "%", ms: 800});
}
const syncShown = () => { sync(); if (gl && !opening && !pend && !hold && view === "day") shown = dayOf(cur); };

/* ---------- ALL DONE: a supernova, then an aurora for the rest of the day ---------- */
const allDone = iso => { const [a, b] = count_(iso); return b > 0 && a === b; };
function calmDown() { if (pend) return; auroraTo = allDone(logicalDay()) ? 1 : 0; const want = view === "day" && allDone(cur) ? 1 : 0; if (!novaT && novaK !== want) ring?.nova?.(novaK = want); }
let novaT = null;
function nova(color) { const c = centrePx(); moment.nova?.({at: {x: c.x, y: clamp(c.y, -40, H + 40)}, color}); auroraTo = 1; novaT = tween(2400, k => ring?.nova?.(novaK = Math.max(.001, k)), ease.lin, () => novaT = null); tween(2000, k => warp = .5 * Math.sin(k * Math.PI), ease.out); }

/* ---------- RESCUE: scan, alarm, then the arcs fly to their new places. The new plan is already saved and on the page. ---------- */
let hold = false, before = null, rescueT = [];
new MutationObserver(() => { const d = document.getElementById("rescue"); if (d.open && gl && R) before = dayOf(R.iso); }).observe(document.getElementById("rescue"), {attributes: true, attributeFilter: ["open"]});
function rescueMoment({iso, rows}) {
  if (!gl || lost || reduced.matches || !before || !ring.travel) return; const old = before, bad = rows.filter(r => r.kind !== "keep"), ids = bad.map(r => r.id); hold = true; ring.setDay(old);
  const end = () => { hold = false; ring.scan?.(-1); ring.alarm?.([], 0); if (view === "day" && cur === iso) ring.travel(shown = dayOf(iso), 1000); else sync(); };
  rescueT = [tween(800, k => ring?.scan?.(k), ease.lin), tween(560, k => ring?.alarm?.(ids, Math.min(1, k * 2.4)), ease.lin, () => {
    const from = bad.filter(r => r.to).map(r => [r, toPx(ring.centreOf?.(r.id) || ring.centre())]); end();
    from.forEach(([r, p], i) => setTimeout(() => { const b = () => document.querySelector(`.dd[data-iso="${r.to}"]`), at = () => { const q = b()?.getBoundingClientRect(); return q ? {x: q.left + q.width / 2, y: q.top + q.height / 2} : {x: W * .6, y: -40}; }; moment.comet?.({from: p, to: at, color: colours(r.color)[0], ms: 850, onArrive: () => { const e = b(); e?.classList.add("hit"); setTimeout(() => e?.classList.remove("hit"), 700); }}); }, 120 + i * 110));
  }, 480)];
}

/* ---------- ADD: the typed words turn to dust and form the arc ---------- */
let grow = null;
function add({iso, id, text, el, color}) {
  if (!gl || lost || reduced.matches || view !== "day" || !moment.dissolve || !el) return; const b = el.getBoundingClientRect(), s = getComputedStyle(el), padL = parseFloat(s.paddingLeft) || 0, me = {id, on: false}; if (iso === cur) grow = me;
  const block = () => ring?.centreOf && shownNow()?.blocks.find(x => x.id === id), dayBtn = () => { const q = document.querySelector(`.dd[data-iso="${iso}"]`)?.getBoundingClientRect(); return q ? {x: q.left + q.width / 2, y: q.top + q.height / 2} : null; };
  const to = () => iso !== cur ? dayBtn() || {x: W / 2, y: -40} : block() ? toPx(ring.centreOf(id)) : centrePx(), spread = () => { const x = iso === cur && block(); return x ? Array.from({length: 9}, (_, i) => toPx(ring.point(mix(x.a, x.b, i / 8), .87))) : null; };
  const land = () => { if (me.on) return; me.on = true; if (iso === cur && gl) tween(650, k => ring?.form?.(id, k), ease.out, () => grow === me && (grow = null)); };
  moment.dissolve({rect: {left: b.left + padL, top: b.top, width: b.width - padL, height: b.height}, text, font: `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`, ink: hex(s.color), color: colours(color)[0], to, spread, onImpact: land}); setTimeout(land, 1700);
}
const shownNow = () => gl && view === "day" ? dayOf(cur) : null;

/* ---------- FOCUS: the camera flies into the core, the page steps back, and the core becomes the timer ---------- */
const fd = document.getElementById("focus"); let focusT = [];
setInterval(() => { if (gl && reduced.matches && focusK > 0 && F) wake(); }, 2000);     // without motion the core still shows the time that is left
new MutationObserver(() => focusMode(fd.open)).observe(fd, {attributes: true, attributeFilter: ["open"]});
function focusMode(on) {
  const go = on && !!gl && !lost; if (root.classList.contains("focusing") === go && !focusT.length) return; focusT.forEach(t => tweens.delete(t)); root.classList.toggle("focusing", go); if (!gl) return;
  const k0 = focusK, m0 = mid, d0 = depth, end = go ? 1 : 0; if (go && !shown) ring.setDay(dayOf(logicalDay()));
  focusT = [tween(go ? 1200 : 700, k => { focusK = mix(k0, end, k); mid = mix(m0, end, k); depth = mix(d0, end * .9, k); midR = .3 * (1 + (go ? 1.1 : .5) * Math.sin(k * Math.PI)); warp = (go ? .7 : .35) * Math.sin(k * Math.PI); if (!go) ring?.focus?.(focusK, F ? 1 - elapsed() / F.total : 1); }, ease.io, () => { focusT = []; midR = .3; warp = 0; if (!go) { ring?.focus?.(0, 1); sync(); } })];
}

/* ---------- CHANGE SCREEN: one long flight through the same sky ---------- */
let goT = null, travelTo = 0;
function go(v, from) {
  if (!gl || v === from) return; const a = ["home", "day", "month", "goals", "insights"], dir = Math.sign(a.indexOf(v) - a.indexOf(from)) || 1; tweens.delete(goT); const x0 = trav.x, n0 = near_, w0 = warp; travelTo += dir * 900; side_ = v === "day" ? dir : -dir;
  if (v === "day" && from !== "day") near_ = 0; const n1 = v === "day" ? 0 : n0; ghost = from === "day" && rect ? {...rect, top0: scrollY} : null;
  goT = tween(850, k => { trav.x = mix(x0, travelTo, k); near_ = v === "day" ? mix(n1, 1, k) : ghost ? mix(n0, 0, k) : 0; warp = Math.max(w0 * (1 - k), .4 * Math.sin(k * Math.PI)); depth = focusK ? depth : .25 * Math.sin(k * Math.PI); }, ease.io, () => { ghost = null; warp = 0; });
}

/* ---------- OPEN: once a day, 1.8 s, any key or press skips it ---------- */
function open() {
  const today = logicalDay(); if (!gl || reduced.matches || !ring.intro || localStorage.getItem("planner-open") === today && !Scene.replay) return; localStorage.setItem("planner-open", today); opening = true; root.classList.add("opening"); ring.setDay(shown = dayOf(today)); mid = 1; midR = .34;
  const list = [tween(1000, k => warp = 1 - ease.io(k), ease.lin), tween(1500, k => ring?.intro?.(k), ease.lin, null, 150), tween(700, k => { mid = 1 - k; }, ease.io, () => { mid = 0; midR = .3; opening = false; done(); }, 1250)], timer = setTimeout(() => root.classList.remove("opening"), 1350);
  const skip = () => { clearTimeout(timer); list.forEach(finish_); warp = 0; done(); }, done = () => { root.classList.remove("opening"); removeEventListener("pointerdown", skip, true); removeEventListener("keydown", skip, true); removeEventListener("wheel", skip, true); syncShown(); };
  for (const t of ["pointerdown", "keydown", "wheel"]) addEventListener(t, skip, {capture: true, passive: true});
}

/* ---------- pointer ---------- */
addEventListener("pointermove", e => {
  if (!gl) return; if (e.pointerType !== "touch") aim.set(e.clientX / W * 2 - 1, 1 - e.clientY / H * 2); if (e.pointerType === "mouse" && dialEl && e.target.closest?.(".dial")) pickAt(e);
}, {passive: true});
function pickAt(e) { v2.set(e.clientX / W * 2 - 1, 1 - (e.clientY + PAD) / S.h * 2); const id = e.target.closest(".dc button") ? "" : ring.pick(v2, cam) || ""; dialEl.style.cursor = id ? "pointer" : ""; light(id); }
document.addEventListener("click", e => { if (gl && dialEl && e.target.closest?.(".dial") && !e.target.closest("button")) pickAt(e); });

/* ---------- the setting, and when to run ---------- */
function set(v) { if (!MODES.includes(v)) return; if (v !== "off" && !can) return toast("3D effects need WebGL 2, which this browser doesn't offer. The 2D dial stays."); mode = v; localStorage.setItem("planner-fx", v); stop(); if (v !== "off") start(); syncShown(); }
let rs; addEventListener("resize", () => { clearTimeout(rs); rs = setTimeout(() => { resize(); wake(); }, 120); });
document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else wake(); });
addEventListener("scroll", () => reduced.matches && wake(), {passive: true}); reduced.addEventListener("change", wake);
new MutationObserver(() => { S.dark = reduced.matches ? +isDark() : S.dark; if (D) syncShown(); }).observe(root, {attributes: true, attributeFilter: ["data-dark", "data-palette"]});
const Scene = window.Scene = {get on() { return !!gl && !lost; }, get mode() { return mode; }, get quality() { return quality; }, can, fps: 0, frames: 0, sync: syncShown, lit: id => ring?.setLit(id), complete, set, ring: () => ring, hour: null, replay: false, add, rescue: rescueMoment, focus() {}, go, open};
if (mode !== "off") start();
const ready = () => { if (!D) return setTimeout(ready, 30); near_ = view === "day" ? 1 : 0; syncShown(); open(); window.READY = true; }; ready();
