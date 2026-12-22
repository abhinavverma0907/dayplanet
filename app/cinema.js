"use strict";
/* cinema.js: the motion layer. Loaded after app.js; it only adds to the page and never changes data.
   · background: sparse, slow stars on one canvas, dark themes only, about 20 fps, paused when the tab is hidden
   · buttons: a ripple from the press point
   · sections open and close, switches, ticks and the pill of a segmented control move from where they were, also across a redraw
     (tasks, deadlines and timeline blocks: see glideFrom and glideTo in visuals.js)
   · with the 3D scene on: a light along panel edges, rolling numbers, cards that lean towards the pointer
   · month: the grid slides in the direction you moved
   · sidebar: collapses to an icon rail (remembered)
   Every action has already happened when its motion starts. Durations and the easing are at the top of cinema.css. */
(() => {
  const root = document.documentElement, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- stars ---------- */
  const cv = document.createElement("canvas"); cv.id = "ambient"; cv.setAttribute("aria-hidden", "true"); document.body.prepend(cv);
  const g = cv.getContext("2d"); let W = 0, H = 0, stars = [], raf = 0, last = 0;
  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 1.5); W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    stars = Array.from({length: W < 760 ? 16 : 40}, () => ({x: Math.random() * W, y: Math.random() * H, r: Math.random() * .7 + .3, v: Math.random() * .08 + .02, a: Math.random() * .22 + .06, tw: Math.random() * 6.28}));
  }
  function frame(t) {
    g.clearRect(0, 0, W, H); g.fillStyle = "#dfe5f5";
    for (const s of stars) { s.y -= s.v; if (s.y < -2) { s.y = H + 2; s.x = Math.random() * W; } g.globalAlpha = s.a * (.7 + .3 * Math.sin(t * .001 + s.tw)); g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill(); }
  }
  function loop(t) { raf = requestAnimationFrame(loop); if (t - last < 50) return; last = t; frame(t); }
  function start() { cancelAnimationFrame(raf); if (document.hidden || !("dark" in root.dataset) || root.classList.contains("fx")) return; if (still()) frame(0); else raf = requestAnimationFrame(loop); }
  size(); start(); requestAnimationFrame(() => cv.classList.add("on"));
  let rs; addEventListener("resize", () => { clearTimeout(rs); rs = setTimeout(() => { size(); start(); }, 150); });
  document.addEventListener("visibilitychange", start);
  new MutationObserver(start).observe(root, {attributes: true, attributeFilter: ["data-dark", "class"]});
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", start);

  /* ---------- ripple ---------- */
  document.addEventListener("pointerdown", e => {
    const b = e.target.closest?.(".btn, .ibtn, .go, .side-btn, nav button"); if (!b || still()) return;
    const r = b.getBoundingClientRect(), s = document.createElement("span"); s.className = "rip";
    s.style.left = e.clientX - r.left + "px"; s.style.top = e.clientY - r.top + "px"; s.style.setProperty("--s", Math.ceil(Math.hypot(r.width, r.height) / 6));
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.style.overflow = "hidden"; b.append(s); s.addEventListener("animationend", () => s.remove());
  }, {passive: true});

  const app = document.getElementById("app");

  /* ---------- opening and closing a section: what is below glides, the content is uncovered at the same pace ---------- */
  addEventListener("click", e => {
    const d = e.target.closest?.("summary")?.parentElement; if (!d?.matches("details") || e.defaultPrevented || still()) return;
    const below = []; for (let n = d; n && !n.matches("#app, .r-list, .p-box, dialog, body"); n = n.parentElement) for (let s = n.nextElementSibling; s; s = s.nextElementSibling) below.push([s, s.getBoundingClientRect().top]);
    requestAnimationFrame(() => {                          // the browser has opened or closed it by now, but not painted it
      if (!d.isConnected) return; below.forEach(([s]) => halt(s));
      const moves = below.map(([s, y]) => [s, y - s.getBoundingClientRect().top, y]).filter(([, by, y]) => Math.abs(by) > .5 && Math.min(y, y - by) < innerHeight), o = {duration: T_SMALL, easing: EASE};
      moves.forEach(([s, by]) => s.animate([{transform: `translateY(${by}px)`}, {transform: "none"}], o));
      if (d.open) d.animate([{clipPath: "inset(0 -20px 100% -20px)"}, {clipPath: "inset(0 -20px 0 -20px)"}], {...o, pseudoElement: "::details-content"});
    });
  });

  /* ---------- controls: a redraw replaces the one you just used, so the new one starts from how the old one looked ---------- */
  let box = null, pill = null;
  const twin = b => b.isConnected ? b : b.dataset.fk && (document.querySelector("dialog[open]") || document).querySelector(`[data-fk="${CSS.escape(b.dataset.fk)}"]`);
  document.addEventListener("change", e => { const b = e.target; box = b.type === "checkbox" && !still() ? {b, from: getComputedStyle(b, "::before").transform, bg: getComputedStyle(b).backgroundColor} : null; }, true);
  addEventListener("change", () => {
    const c = box; box = null; if (!c || c.b.isConnected) return; const n = twin(c.b), o = {duration: T_SMALL, easing: EASE}; if (!n) return;
    n.animate([{transform: c.from}, {}], {...o, pseudoElement: "::before"}); n.animate([{backgroundColor: c.bg}, {}], o);
  });
  document.addEventListener("click", e => {
    const b = e.target.closest?.(".seg button"), on = b?.closest(".seg").querySelector("[aria-pressed=true]"); pill = null; if (!on || still()) return;
    const m = new DOMMatrix(getComputedStyle(on, "::before").transform); pill = {b, x: on.offsetLeft + m.e, y: on.offsetTop + m.f};
  }, true);
  addEventListener("click", () => {
    const c = pill; pill = null; const n = c && twin(c.b); if (n?.getAttribute("aria-pressed") !== "true") return;
    const x = c.x - n.offsetLeft, y = c.y - n.offsetTop; if (Math.abs(x) + Math.abs(y) < 1) return;
    n.getAnimations({subtree: true}).forEach(a => a.effect.pseudoElement === "::before" && a.cancel());
    n.animate([{transform: `translate(${x}px, ${y}px)`}, {transform: "none"}], {duration: T_SMALL, easing: EASE, pseudoElement: "::before"});
  });

  /* reduced motion switched on while something moves: finish it now */
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", e => e.matches && document.getAnimations().forEach(a => { try { a.finish(); } catch { a.cancel(); } }));

  /* ---------- HUD details, only while the 3D scene is on (html.fx) ---------- */
  const fx = () => root.classList.contains("fx") && !still();
  /* a light that travels along the edge of the big panels; every new copy joins at the same angle, so a redraw doesn't restart it */
  function edges() {
    if (!fx()) return;
    for (const p of document.querySelectorAll("#app .cockpit, #app .hero, dialog[open]:not(#focus)")) {
      if (p.querySelector(":scope > .edge") || p.matches("dialog") && !p.querySelector(".p-box")) continue;
      const s = document.createElement("span"); s.className = "edge"; s.setAttribute("aria-hidden", "true"); s.style.setProperty("--at", `-${Math.round(document.timeline.currentTime % 14000)}ms`); p.append(s);
    }
  }
  /* numbers roll like a counter. The text is the real number all the time; the moving digits are drawn over it by ::before */
  const said = new Map();                                 // key -> {text, rolls: {place of the digit: [animation, from, to]}}
  function numbers() {
    const n = {}, here = `${view}|${cur}|${mon}|`;
    app.querySelectorAll("[data-nk], .ring b, .dc em, .dc > b, .load strong, .slot small").forEach(e => {
      if (e.childElementCount) return; const kind = e.closest(".dc, .load, .slot, .ring")?.className.split(" ")[0] + e.localName; n[kind] = (n[kind] || 0) + 1;
      const key = e.dataset.nk ? "nk|" + e.dataset.nk : here + (e.closest("[data-meter]")?.dataset.meter || kind + n[kind]), text = e.textContent, old = said.get(key) || (e.dataset.nk ? {text: text.replace(/\d/g, "0"), rolls: {}} : null), now = {text, rolls: {}};
      said.set(key, now); if (!old || !fx() || old.text === text && !Object.values(old.rolls).some(([a]) => a.playState === "running")) return;
      const were = old.text.match(/\d+/g) || []; let i = -1; const parts = [];
      for (const m of text.split(/(\d+)/)) {
        if (!/^\d/.test(m)) { parts.push(m); continue; }
        i++; const was = (were[i] ?? m).padStart(m.length, "0").slice(-m.length), up = +m >= +(were[i] ?? m);
        [...m].forEach((d, j) => {
          const place = `${i}.${m.length - j}`, run = old.rolls[place], k = run?.[0].playState === "running" ? run[0].effect.getComputedTiming().progress ?? 1 : 1;
          let from = run ? run[1] + (run[2] - run[1]) * k : +was[j], to = +d; from = (from % 10 + 10) % 10; if (up && to < from) to += 10; else if (!up && to > from) from += 10;
          if (Math.abs(from - to) < .01) return parts.push(d); const s = document.createElement("span"); s.className = "digit"; s.textContent = d; parts.push(s); now.rolls[place] = [s, from, to];
        });
      }
      const runs = Object.values(now.rolls); if (!runs.length) return; e.replaceChildren(...parts);
      for (const r of runs) r[0] = r[0].animate([{transform: `translateY(calc(${-r[1]} * 1lh))`}, {transform: `translateY(calc(${-r[2]} * 1lh))`}], {duration: 450, easing: EASE, fill: "both", pseudoElement: "::before"});
      runs[0][0].onfinish = () => { if (e.isConnected && e.textContent === text) e.textContent = text; };
    });
  }
  /* cards tilt towards the pointer. Only a plate behind the text turns, so the text itself is never resampled */
  const CARDS = ".task, .goal, .alert, .card.panel", fine = matchMedia("(hover: hover) and (pointer: fine)"), LEAN = 3;
  let card = null, aim = null, tilting = 0; const plates = new Set();
  const typing = () => document.activeElement?.matches("input:not([type=checkbox]), textarea, select, [contenteditable]");
  function lift(el) {
    const s = getComputedStyle(el), row = el.matches(".task"), i = document.createElement("i"), p = {el, i, x: 0, y: 0, gx: .5, gy: .5}; i.className = "plate"; i.setAttribute("aria-hidden", "true");
    Object.assign(i.style, {inset: `-${s.borderTopWidth}`, border: `${s.borderTopWidth} solid ${s.borderTopColor}`, borderRadius: s.borderRadius, boxShadow: s.boxShadow, backgroundColor: row ? "var(--hover)" : s.backgroundColor});
    const last = [...plates].find(q => !q.el.isConnected); if (last) Object.assign(p, {x: last.x, y: last.y, gx: last.gx, gy: last.gy});      // the same card after a redraw
    el.prepend(i); el.classList.add("tilt"); plates.add(p); return p;
  }
  function tilt() {
    tilting = 0; if (card && (!fx() || typing() || drag?.moved || !card.el.isConnected)) card = null;
    for (const p of plates) {
      let x = 0, y = 0; if (!p.el.isConnected) { plates.delete(p); continue; }
      if (p === card) {                                    // wide cards turn less: no edge comes more than 10 px closer
        const r = p.el.getBoundingClientRect(), most = d => Math.min(LEAN, Math.asin(Math.min(1, 20 / d)) * 180 / Math.PI); p.gx = clamp01((aim.x - r.left) / r.width); p.gy = clamp01((aim.y - r.top) / r.height);
        x = (.5 - p.gy) * 2 * most(r.height); y = (p.gx - .5) * 2 * most(r.width); const k = LEAN / Math.max(LEAN, Math.hypot(x, y)); x *= k; y *= k;
      }
      p.x += (x - p.x) * .16; p.y += (y - p.y) * .16; const rest = Math.abs(x - p.x) + Math.abs(y - p.y) < .02;
      if (p !== card && (rest || still())) { p.i.remove(); p.el.classList.remove("tilt"); plates.delete(p); continue; }
      p.i.style.transform = `perspective(900px) rotateX(${p.x.toFixed(3)}deg) rotateY(${p.y.toFixed(3)}deg)`; p.i.style.setProperty("--gx", (p.gx * 100).toFixed(1) + "%"); p.i.style.setProperty("--gy", (p.gy * 100).toFixed(1) + "%"); p.i.classList.toggle("on", p === card);
      if (!rest) tilting ||= requestAnimationFrame(tilt);
    }
  }
  const clamp01 = v => Math.min(1, Math.max(0, v));
  document.addEventListener("pointermove", e => {
    const el = e.pointerType === "mouse" && !e.buttons && fine.matches && fx() && !typing() && e.target.closest?.(CARDS); aim = {x: e.clientX, y: e.clientY};
    if (el ? card?.el !== el : card) card = el && el.closest("#app") ? [...plates].find(p => p.el === el) || lift(el) : null;
    if (plates.size) tilting ||= requestAnimationFrame(tilt);
  }, {passive: true});
  const drop = () => { card = null; if (plates.size) tilting ||= requestAnimationFrame(tilt); };
  document.addEventListener("pointerdown", drop, {passive: true}); document.addEventListener("focusin", () => typing() && drop()); root.addEventListener("pointerleave", drop);

  new MutationObserver(() => { edges(); numbers(); }).observe(app, {childList: true});
  document.querySelectorAll("dialog").forEach(d => new MutationObserver(edges).observe(d, {childList: true, attributes: true, attributeFilter: ["open"]}));
  let was3d = false, look = ""; new MutationObserver(() => {
    const on = fx(), now = [root.dataset.theme, root.dataset.palette, "dark" in root.dataset].join(); if (on !== was3d) { was3d = on; on ? edges() : drop(); }
    if (now !== look) { look = now; card = null; for (const p of plates) { p.i.remove(); p.el.classList.remove("tilt"); } plates.clear(); }      // a plate copies its card's colours, so it can't outlive a theme
  }).observe(root, {attributes: true, attributeFilter: ["class", "data-theme", "data-palette", "data-dark"]});

  /* ---------- month slides the way you moved ---------- */
  document.addEventListener("click", e => { const b = e.target.closest?.('button[data-act="mon"]'); if (!b) return; root.dataset.mdir = Math.sign(+b.dataset.n) || 1; clearTimeout(root._md); root._md = setTimeout(() => delete root.dataset.mdir, 900); }, true);

  /* ---------- collapsible sidebar ---------- */
  const side = document.querySelector(".side");
  if (side) {
    const t = document.createElement("button"); t.className = "side-toggle"; t.type = "button"; t.setAttribute("aria-label", "Collapse the sidebar"); t.title = "Collapse the sidebar";
    t.innerHTML = '<svg class="ic"><use href="#i-left"/></svg>'; side.append(t);
    const set = on => { root.classList.toggle("rail", on); localStorage.setItem("planner-rail", on ? "1" : ""); t.setAttribute("aria-label", on ? "Expand the sidebar" : "Collapse the sidebar"); t.title = t.getAttribute("aria-label"); placeInk(); };
    if (localStorage.getItem("planner-rail")) set(true);
    t.addEventListener("click", () => {                    // the page takes its new width at once, then slides over from where it was
      const m = document.querySelector("main"), x = m.getBoundingClientRect().left; set(!root.classList.contains("rail")); if (still()) return;
      halt(m); const by = x - m.getBoundingClientRect().left; root.style.overflowX = "clip";
      const a = m.animate([{transform: `translateX(${by}px)`}, {transform: "none"}], {duration: T_LARGE, easing: EASE}); a.onfinish = () => root.style.overflowX = "";
    });
  }
})();
