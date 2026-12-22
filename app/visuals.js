"use strict";
/* Everything drawn: task strip · deadline runway · Insights charts · confetti, count-up, card movement, tooltip.
   Loaded before app.js; uses its globals (D, cfs, helpers) only when called. */

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const hoursNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const spentText = m => duration(Math.round(m)) || "0 min";

/* ---------- task strip: one segment per task, as wide as its planned time, filled as it gets done ---------- */
const taskProgress = t => t.done ? 1 : t.sub?.length ? t.sub.filter(s => s.done).length / t.sub.length * .85 : 0;
function strip(iso, dd) {
  const L = ordered(dd).filter(([t]) => t.done || !t.moved); if (!L.length) return "";
  const done = L.filter(([t]) => t.done).length, mins = sum(L, ([t]) => t.mins), areas = [...new Set(L.map(([t]) => t.track))];
  return `<div class="strip"><p class="strip-head"><span>Today, sized by planned time</span><span><b>${done}</b> of ${L.length} done${mins ? ` · ${duration(mins)} planned` : ""}</span></p>
    <div class="strip-row" role="img" aria-label="Today's tasks: ${done} of ${L.length} done">${L.map(([t], n) => { const p = taskProgress(t);
      return `<i class="seg-t" style="--k:${esc(track(t.track).color)};--w:${Math.max(10, t.mins || 15)};--p:${p.toFixed(2)};--n:${n}"
        data-tip="${esc(t.text.replace(CARRIED, ""))}\n${t.done ? "Done" : p ? `${t.sub.filter(s => s.done).length} of ${t.sub.length} steps` : "Not started"}${t.mins ? `, ${duration(t.mins)}` : ""}"></i>`; }).join("")}</div>
    <ul class="strip-keys">${areas.map(k => `<li style="--k:${esc(track(k).color)}">${esc(track(k).name)}</li>`).join("")}</ul></div>`;
}

/* ---------- deadline runway ---------- */
function runway(list) {
  const last = Math.max(14, ...list.map(x => daysUntil(x.date))), span = Math.min(45, last) + 1, seen = {}, today = todayISO();
  const shown = list.filter(x => daysUntil(x.date) < span); if (!shown.length) return "";
  const at = iso => 2 + daysUntil(iso) / span * 96;
  const marks = Array.from({length: span}, (_, i) => addDays(today, i)).filter((d, i) => i && noon(d).getDay() === 1 && i < span - 1);
  const tall = Math.max(...shown.map(x => shown.filter(y => y.date === x.date).length));
  return `<p class="sub">Each dot is a deadline. Point at it to read it, or use the list below.</p><div class="runway" aria-hidden="true" style="--tall:${tall}"><div class="runway-line"></div><span class="runway-now" style="left:${at(today)}%"><i></i>Today</span>${marks.map(d => `<span class="runway-tick" style="left:${at(d)}%">${nice(d, {day: "numeric", month: "short"})}</span>`).join("")}
    ${shown.map((x, n) => { const s = seen[x.date] = (seen[x.date] || 0) + 1, left = countdown(x.date); return `<i class="pin ${left[1]}" style="left:${at(x.date)}%;--s:${s};--n:${n};--k:${esc(track(x.track).color)}" data-tip="${esc(x.text)}\n${nice(x.date, SHORT)}, ${left[0].toLowerCase()}"></i>`; }).join("")}</div>${list.length > shown.length ? `<p class="sub runway-more">${list.length - shown.length} more after ${nice(addDays(today, span - 1), {day: "numeric", month: "short"})}, in the list below.</p>` : ""}`;
}

/* ---------- insights ---------- */
function cfByDay() { const m = {}; (cfs?.solved || []).forEach(t => { const k = isoOf(new Date(t * 1000)); m[k] = (m[k] || 0) + 1; }); return m; }
function streak(active) { let n = 0, d = todayISO(); if (!active(d)) d = addDays(d, -1); while (active(d)) { n++; d = addDays(d, -1); } return n; }
const monthDays = id => { const [y, m] = id.split("-").map(Number); return Array.from({length: new Date(y, m, 0).getDate()}, (_, i) => `${id}-${pad(i + 1)}`); };
const sum = (l, f) => l.reduce((a, x) => a + (f(x) || 0), 0);
const table = (head, rows) => `<details class="tableview"><summary>${ic("down")}View as a table</summary><div class="scroll"><table><thead><tr>${head.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`;

function solveChart(by) {
  const goal = gm().goals.find(g => g.auto === "cfSolvedMonth"); if (!goal) return "";
  const days = monthDays(gm().id), today = todayISO(), target = goal.target, N = days.length; let acc = 0;
  const pts = days.filter(d => d <= today).map(d => acc += by[d] || 0), top = Math.max(target, acc, 1) * 1.06, X = i => (i + .5) / N * 100, Y = v => 100 - v / top * 100;
  if (!pts.length) return "";
  const line = pts.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(2)} ${Y(v).toFixed(2)}`).join(""), i = pts.length - 1, left = N - pts.length, need = Math.max(0, target - acc), due = Math.round(target * (i + 1) / N);
  const ticks = [0, .5, 1].map(f => Math.round(target * f));
  return `<section class="card wide"><header><div><h2>Problems solved this month</h2><p class="sub">${!need ? "Target reached." : left ? `${need} to go. That is ${(need / left).toFixed(1)} a day for the ${plural(left, "day")} after today.` : `${need} short of the target.`}</p></div><ul class="keys"><li><i class="k-line"></i>Solved</li><li><i class="k-dash"></i>Even pace to ${target}</li></ul></header>
    <div class="plot"><div class="plot-in">${ticks.map(v => `<span class="gl" style="top:${Y(v)}%"><small>${v}</small></span>`).join("")}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${line}L${X(i)} 100L${X(0)} 100z"/><path class="pace" d="M${X(0)} ${Y(target / N)}L${X(N - 1)} ${Y(target)}"/><path class="ln" pathLength="1" d="${line}"/></svg>
      <span class="end" style="left:${X(i)}%;top:${Y(acc)}%"><b>${acc}</b></span>
      ${days.map((d, j) => `<span class="hit" style="left:${j / N * 100}%;width:${100 / N}%" data-tip="${nice(d, SHORT)}\n${j <= i ? `${pts[j]} solved in total, ${by[d] || 0} that day\n` : ""}Even pace: ${Math.round(target * (j + 1) / N)}"></span>`).join("")}</div>
      <div class="xs">${days.map((d, j) => `<span class="${d === today ? "now" : ""}">${j % 5 === 0 || d === today ? j + 1 : ""}</span>`).join("")}</div></div>
    ${table(["Day", "Solved", "Total", "Even pace"], pts.map((v, j) => [nice(days[j], SHORT), by[days[j]] || 0, v, Math.round(target * (j + 1) / N)]))}<p class="sr">${acc} solved against an even pace of ${due}.</p></section>`;
}
function loadChart() {
  const days = monthDays(gm().id), today = todayISO(), row = d => { const l = peek(d).tasks; return [sum(l, t => t.mins), sum(l.filter(t => t.done), t => t.mins), sum(l, t => t.spent)]; };
  const R = days.map(row), topH = Math.max(2, Math.ceil(Math.max(...R.map(r => r[0])) / 120) * 2), Y = m => m / 60 / topH * 100;
  return `<section class="card wide"><header><div><h2>Planned and finished time</h2><p class="sub">Select a day to open it.</p></div><ul class="keys"><li><i class="k-plan"></i>Planned</li><li><i class="k-done"></i>Finished</li></ul></header>
    <div class="plot"><div class="plot-in">${[0, topH / 2, topH].map(h => `<span class="gl" style="top:${100 - h / topH * 100}%"><small>${h} h</small></span>`).join("")}
      <div class="colsv">${days.map((d, i) => { const [p, f, s] = R[i]; return `<button class="colv" style="--n:${i}" data-act="open-day" data-iso="${d}" data-tip="${nice(d, SHORT)}\n${p ? `${duration(p)} planned, ${f ? duration(f) : "none"} finished` : "Nothing planned"}${s ? `\n${spentText(s)} on the focus timer` : ""}" aria-label="${nice(d)}: ${p ? duration(p) : "nothing"} planned"><i style="height:${Y(p)}%"><u style="height:${p ? f / p * 100 : 0}%"></u></i></button>`; }).join("")}</div></div>
      <div class="xs">${days.map((d, j) => `<span class="${d === today ? "now" : ""}">${j % 5 === 0 || d === today ? j + 1 : ""}</span>`).join("")}</div></div>
    ${table(["Day", "Planned", "Finished", "Focus timer"], days.map((d, i) => [nice(d, SHORT), ...R[i].map(m => m ? spentText(m) : "–")]).filter((r, i) => R[i][0]))}</section>`;
}
function areaChart() {
  const all = monthDays(gm().id).flatMap(d => peek(d).tasks), L = Object.entries(D.tracks).map(([k, t]) => { const l = all.filter(x => x.track === k); return [k, t, sum(l, x => x.mins), sum(l.filter(x => x.done), x => x.mins)]; }).filter(x => x[2]).sort((a, b) => b[2] - a[2]), top = L[0]?.[2] || 1;
  return `<section class="card"><header><div><h2>Where the month goes</h2><p class="sub">Solid is finished, outlined is still planned.</p></div></header>${L.length ? `<ul class="split">${L.map(([k, t, p, f], n) => `<li style="--k:${esc(t.color)};--n:${n}" data-tip="${esc(t.name)}\n${duration(p)} planned, ${f ? duration(f) : "none"} finished"><span>${esc(t.name)}</span><b>${f ? duration(f) + " of " : ""}${Math.round(p / 60) || "<1"} h</b><div class="split-bar" style="width:${p / top * 100}%"><i style="width:${f / p * 100}%"></i></div></li>`).join("")}</ul>` : empty("Nothing planned", "Tasks with minutes show up here.")}</section>`;
}
function heat(by) {
  const start = weekOf(addDays(todayISO(), -15 * 7))[0], cells = Array.from({length: 16 * 7}, (_, i) => addDays(start, i)), lvl = n => !n ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 6 ? 3 : 4;
  const run = streak(d => by[d]), best = cells.reduce((a, d) => (by[d] || 0) > (by[a] || 0) ? d : a, cells[0]);
  return `<section class="card"><header><div><h2>Codeforces activity</h2><p class="sub">${run ? `${plural(run, "day")} in a row.` : "No current streak."}${by[best] ? ` Best day: ${by[best]} on ${nice(best, {day: "numeric", month: "short"})}.` : ""}</p></div></header>
    <div class="heat-x">${Array.from({length: 16}, (_, w) => { const d = cells[w * 7], prev = w && cells[w * 7 - 7]; return `<small>${!w || d.slice(5, 7) !== prev.slice(5, 7) ? nice(d, {month: "short"}) : ""}</small>`; }).join("")}</div>
    <div class="heat">${cells.map((d, i) => d > todayISO() ? "<i class='off'></i>" : `<i class="l${lvl(by[d])}" style="--n:${Math.floor(i / 7)}" data-tip="${nice(d, SHORT)}\n${by[d] ? plural(by[d], "problem") + " solved" : "None solved"}"></i>`).join("")}</div>
    <p class="heat-key"><small>Less</small>${[0, 1, 2, 3, 4].map(n => `<i class="l${n}"></i>`).join("")}<small>More</small></p></section>`;
}
function reviewChart() {
  const L = monthDays(gm().id).map(d => [d, peek(d).review || {}]);
  const spark = (title, pts, max, unit) => { const top = max || Math.max(...pts.map(p => p[1])) * 1.15, X = i => pts.length < 2 ? 50 : 3 + i / (pts.length - 1) * 94, Y = v => 92 - v / top * 84;
    return `<div class="sparkbox"><p><span>${title}</span><b>${pts.at(-1)[1]}${unit}</b></p><div class="spark"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path class="ln" pathLength="1" d="${pts.map((p, i) => `${i ? "L" : "M"}${X(i)} ${Y(p[1])}`).join("")}"/></svg>${pts.map((p, i) => `<i style="left:${X(i)}%;top:${Y(p[1])}%" data-tip="${nice(p[0], SHORT)}\n${title}: ${p[1]}${unit}"></i>`).join("")}</div></div>`; };
  const en = L.filter(x => x[1].energy).map(([d, r]) => [d, r.energy]), ze = L.map(([d, r]) => [d, parseFloat(r.practice)]).filter(x => x[1] > 0);
  return `<section class="card"><header><h2>From your night reviews</h2></header>${en.length || ze.length ? (en.length ? spark("Energy", en, 5, " of 5") : "") + (ze.length ? spark(`${esc(practice() || "Practice")}, best score`, ze, 0, "") : "") : empty("No reviews yet", "Set your energy in tonight's review, and the trend starts here.")}</section>`;
}
function renderInsights() {
  const by = cfByDay(), all = monthDays(gm().id).flatMap(d => peek(d).tasks), fin = all.filter(t => t.done), run = streak(d => peek(d).tasks.some(t => t.done));
  const st = (icon, n, label, tone, f) => `<div class="stat ${tone}"><span class="stat-ic">${ic(icon)}</span>${num("in:" + label, n, f)}<span>${label}</span></div>`;
  return `<header class="page"><div><p class="date">${esc(gm().title)}</p><h1>Insights</h1></div><div class="row">${monthNav(false)}<button class="btn primary" data-act="open-day" data-iso="${todayISO()}" data-fk="in-day">Open today</button></div></header>
    <section class="stats" aria-label="Summary">${st("check", fin.length, "Tasks finished", "sage")}${st("clock", sum(fin, t => t.mins), "Planned time finished", "lav", "time")}${st("play", sum(Object.values(D.days).flatMap(d => d.tasks), t => t.spent), "On the focus timer", "cream", "time")}${st("spark", run, "Day streak", "blush")}</section>
    <div class="insights">${cfs ? solveChart(by) : `${D.settings.cfHandle ? `<section class="card wide">${empty("Waiting for Codeforces", "Solve charts appear once your stats load.")}</section>` : ""}`}${loadChart()}${areaChart()}<div class="stack">${cfs ? heat(by) : ""}${timesCard()}${reviewChart()}</div></div>`;
}

/* ---------- numbers that count up ---------- */
const fmtNum = (n, f) => f === "time" ? spentText(n) : Math.round(n);
const num = (key, n, f = "") => `<b data-n="${n}" data-nk="${esc(key)}" data-f="${f}">${fmtNum(n, f)}</b>`;
const shown = new Map();           // what is on screen for each number, also halfway through a count
function countUp(root) {
  root.querySelectorAll("[data-nk]").forEach(e => {
    const to = +e.dataset.n, key = e.dataset.nk, from = shown.get(key) ?? 0, put = v => e.textContent = fmtNum(v, e.dataset.f) + (e.dataset.suffix || "");
    if (from === to || calm() || document.documentElement.classList.contains("fx")) return void shown.set(key, to);     // with the 3D scene on, cinema.js rolls the digits
    const t0 = performance.now(), step = t => { if (!e.isConnected) return; const k = Math.min(1, Math.max(0, t - t0) / 400), v = k < 1 ? from + (to - from) * (1 - (1 - k) ** 3) : to; put(v); shown.set(key, v); if (k < 1) requestAnimationFrame(step); };
    put(from); requestAnimationFrame(step);
  });
}

/* ---------- things glide to their new place after a redraw ----------
   render() swaps the markup at once, so the change itself never waits. glideFrom() notes where everything is on screen, halfway
   through an earlier glide too; glideTo() starts the new markup from there. What is gone fades out as a lifeless copy (a ghost). */
const EASE = "cubic-bezier(.2, .8, .2, 1)", T_SMALL = 200, T_LARGE = 320;      // the same as --ease, --t-small and --t-large in cinema.css
const ghosts = new Map();          // key -> the copy that is fading out
function glideKeys(root) {         // [key, element]; deadlines are known by their text, because their number changes when one is deleted
  const n = {}, name = e => e.matches(".tl-b") ? "b|" + e.dataset.b : e.matches(".task") ? "t|" + e.dataset.tid : e.matches(".dl") ? "d|" + e.querySelector("time")?.dateTime + e.querySelector("p")?.textContent
    : "s|" + ([...e.childNodes].find(c => c.nodeType === 3 && c.data.trim())?.data.trim() || e.className);
  return [...root.querySelectorAll(".task[data-tid], .dl[data-tid], .tl-b[data-b], .slot, .review")].map(e => { const k = name(e); n[k] = (n[k] || 0) + 1; return [`${k}|${n[k]}`, e]; });
}
function spot(e) {                 // timeline blocks are measured inside their lane, because a redraw resets the scroll position for a moment
  const r = e.getBoundingClientRect(), p = e.matches(".tl-b") && e.parentElement?.getBoundingClientRect();
  return {e, x: r.left - (p ? p.left : 0), y: r.top - (p ? p.top : 0), w: r.width, top: r.top, bottom: r.bottom, o: +getComputedStyle(e).opacity, seen: e.checkVisibility()};
}
function glideFrom(root) {
  if (calm()) return null;
  const was = new Map(glideKeys(root).map(([k, e]) => [k, spot(e)]));
  ghosts.forEach((g, k) => was.has(k) || was.set(k, {...spot(g), ghost: true}));
  return was;
}
function glideTo(root, was) {
  clearTimeout(glideTo.t);         // the entrance plays once: a redraw during it must not start it again
  if (root.classList.contains("entering")) glideTo.t = setTimeout(() => root.classList.remove("enter"), 560); else root.classList.remove("enter");
  if (document.getElementById("tl")) settleLine();      // before the next frame, so the timeline never flashes at its top
  if (!was) return;
  const now = glideKeys(root).map(([k, e]) => [k, spot(e)]).filter(([, b]) => b.seen), here = new Set(now.map(([k]) => k)), H = innerHeight;
  for (const [k, b] of now) {
    const a = was.get(k), o = b.o;
    if (a?.ghost) { a.e.remove(); ghosts.delete(k); }
    if (!a?.seen) { b.e.animate([{opacity: 0, transform: "translateY(-8px)"}, {opacity: o, transform: "none"}], {duration: T_SMALL, easing: EASE}); continue; }
    const dx = a.x - b.x, dy = a.y - b.y, moved = Math.abs(dx) + Math.abs(dy) > .5 && !(a.top > H && b.top > H) && !(a.bottom < 0 && b.bottom < 0);
    if (moved || Math.abs(a.o - o) > .02) b.e.animate([{opacity: a.o, transform: moved ? `translate(${dx}px, ${dy}px)` : "none"}, {opacity: o, transform: "none"}], {duration: moved ? T_LARGE : T_SMALL, easing: EASE});
  }
  const gone = [...was].filter(([k, a]) => !here.has(k) && a.seen), left = gone.filter(([, a]) => !a.ghost && a.bottom > 0 && a.top < H && a.e.matches(".task, .dl, .tl-b"));
  gone.forEach(([, a]) => a.ghost && a.e.matches(".tl-b") && root.querySelector(".tl-lane")?.append(a.e));
  if (left.length < 7) left.forEach(([k, a]) => ghost(root, k, a));      // more than that is a different page, not a few things leaving
}
function ghost(root, k, {e, x, y, w, o}) {
  const lane = e.matches(".tl-b"), to = lane ? root.querySelector(".tl-lane") : document.body; if (!to) return;
  for (const n of [e, ...e.querySelectorAll("*")]) for (const a of n.getAttributeNames()) if (/^(id|data-(?!fixed).*)$/.test(a)) n.removeAttribute(a);
  e.classList.remove("lit", "just", "dragging"); e.classList.add("ghost"); e.inert = true; e.setAttribute("aria-hidden", "true");
  Object.assign(e.style, {position: lane ? "absolute" : "fixed", left: x + "px", top: y + "px", width: w + "px"}); to.append(e); halt(e); ghosts.set(k, e);
  const m = e.animate([{opacity: o, transform: "none"}, {opacity: 0, transform: "translateX(20px)"}], {duration: T_SMALL, easing: EASE, fill: "forwards"});
  m.onfinish = m.oncancel = () => { e.remove(); if (ghosts.get(k) === e) ghosts.delete(k); };
}
function halt(e) { e.getAnimations().forEach(a => a instanceof CSSAnimation || a instanceof CSSTransition || a.cancel()); }     // stops glides, not the stylesheet's own motion

/* ---------- confetti: a small, quick burst; a gentle fall when the whole day is done ---------- */
function petals(x, y, colors, n = 14, rain = false) {
  if (calm()) return;
  const c = document.createElement("canvas"), g = c.getContext("2d"), dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, H = innerHeight; c.className = "petals"; c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr); (document.querySelector("dialog[open]") || document.body).append(c);
  const P = Array.from({length: n}, (_, i) => { const a = Math.random() * 6.28, v = 1.5 + Math.random() * 3.5; return {x: rain ? Math.random() * W : x, y: rain ? -10 - Math.random() * H * .4 : y, vx: rain ? Math.random() - .5 : Math.cos(a) * v, vy: rain ? 2 + Math.random() * 2 : Math.sin(a) * v - 2, w: 3 + Math.random() * 3, h: 2 + Math.random() * 2, a, s: (Math.random() - .5) * .2, c: colors[i % colors.length]}; });
  const t0 = performance.now(), life = rain ? 2600 : 900; let prev = t0;
  (function draw(t) {
    const k = Math.max(0, t - t0) / life, dt = Math.min(3, Math.max(0, t - prev) / 16.7); prev = t; g.clearRect(0, 0, W, H);
    for (const p of P) { p.vy += (rain ? .02 : .12) * dt; p.vx *= .97 ** dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.s * dt;
      g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.globalAlpha = Math.max(0, Math.min(1, (1 - k) * 2)); g.fillStyle = p.c; g.beginPath(); g.roundRect(-p.w / 2, -p.h / 2, p.w, p.h, 1); g.fill(); g.restore(); }
    k < 1 ? requestAnimationFrame(draw) : c.remove();
  })(t0);
}
const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--acc").trim() || "#5b4fd8";
const PASTELS = ["#a59cff", "#5fe3c0", "#f3c06b", "#ff8a9b", "#8db4ff"];
const dayDone = undo => { petals(0, 0, [accent(), ...PASTELS], 70, true); toast("Everything on today's list is done.", undo); };

/* ---------- tooltip ---------- */
(() => {
  const tip = document.createElement("div"); tip.id = "tip"; tip.setAttribute("role", "tooltip"); document.body.append(tip);
  let on = null;
  const show = e => { const el = e.target.closest?.("[data-tip]"); if (el === on) return; on = el; if (!el) return tip.classList.remove("on");
    const [h, ...rest] = el.dataset.tip.split("\n"); tip.replaceChildren(Object.assign(document.createElement("b"), {textContent: h}), ...rest.filter(Boolean).map(x => Object.assign(document.createElement("span"), {textContent: x})));
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, top = r.top - tip.offsetHeight - 10; tip.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2)) + "px"; tip.style.top = (top < 8 ? Math.min(r.bottom + 10, innerHeight - tip.offsetHeight - 8) : top) + "px"; tip.classList.add("on"); };
  const hide = () => { on = null; tip.classList.remove("on"); };
  document.addEventListener("pointerover", show); document.addEventListener("focusin", e => e.target.matches?.(":focus-visible") && show(e)); document.addEventListener("focusout", hide);
  document.addEventListener("pointerdown", hide); addEventListener("scroll", hide, {passive: true});
})();
