"use strict";
/* Focus timer · command palette · keyboard shortcuts. Loaded before app.js, like visuals.js. */

/* ---------- focus timer ----------
   F survives reloads in localStorage: {iso, id, total, acc, since}. acc = ms counted so far, since = when the clock last started (0 = paused).
   Time spent is added to the task as `spent` (minutes) when a session ends. */
const FKEY = "planner-focus";
let F = null, focusTimer = null, audio = null;
try { F = JSON.parse(localStorage.getItem(FKEY)); } catch { /* unreadable: start without a session */ }
const keepF = () => F ? localStorage.setItem(FKEY, JSON.stringify(F)) : localStorage.removeItem(FKEY);
const elapsed = () => F ? Math.min(F.total, F.acc + (F.since ? Date.now() - F.since : 0)) : 0;
const findTask = (iso, id) => D?.days[iso]?.tasks.find(t => t.id === id);
const mmss = ms => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600); return (h ? h + ":" : "") + pad(Math.floor(s / 60) % 60) + ":" + pad(s % 60); };
const fdlg = () => document.getElementById("focus"), fpill = () => document.getElementById("focus-pill");

async function startFocus(iso, id) {
  const t = findTask(iso, id); if (!t) return;
  if (F && F.id !== id) await endFocus(false);
  audio ||= new (window.AudioContext || window.webkitAudioContext)();     // allowed now, because this is a click
  if (!F) { const left = (t.mins || 25) - (t.spent || 0); F = {iso, id, total: Math.max(5, Math.min(90, left > 0 ? Math.round(left) : 25)) * 6e4, acc: 0, since: Date.now()}; keepF(); const steps = startHere(iso, t); openFocus(); if (steps) toast(`Its time is now ${hm(startOf(t)[0])}, when you started`, undoing(steps)); return; }
  openFocus();
}
/* Starting a task gives it the time it really started, unless it is already on. */
function startHere(iso, t) {
  const h = hoursOn(iso, Date.now()), s = startOf(t); if (h < DAY_START || h >= DAY_START + 24 || s && s[0] <= h && h < s[1]) return void render();
  const [, steps] = act(() => { t.start = hhmm(h); t.slot = slotOf(h); if (statedTime(t.text, t.mins)) t.text = CARRIED.test(t.text) ? markCarried(bare(t.text)) : bare(t.text); }); save(); render(); return steps;
}
function openFocus() { drawFocus(); if (!fdlg().open) fdlg().showModal(); runFocus(); }
function runFocus() { clearInterval(focusTimer); if (!F) return; focusTimer = setInterval(tickFocus, 500); tickFocus(); }
function drawFocus() {
  const t = F && findTask(F.iso, F.id), d = fdlg(); if (!t) return;
  const steps = t.sub || []; d.className = ""; d.style.setProperty("--k", track(t.track).color);
  d.innerHTML = `${iconBtn("down", "Back to the planner. The timer keeps running", {act: "focus-hide"}, "lg f-hide", "Back to the planner")}
    <div class="f-stage"><svg class="f-ring" viewBox="0 0 300 300" aria-hidden="true">${Array.from({length: 60}, (_, n) => { const g = n * Math.PI / 30, r1 = n % 5 ? 124 : 120; return `<line class="f-ticks" x1="${(150 + Math.sin(g) * r1).toFixed(1)}" y1="${(150 - Math.cos(g) * r1).toFixed(1)}" x2="${(150 + Math.sin(g) * 128).toFixed(1)}" y2="${(150 - Math.cos(g) * 128).toFixed(1)}"/>`; }).join("")}<circle class="rail" cx="150" cy="150" r="140"/><circle class="val" cx="150" cy="150" r="140" pathLength="1"/></svg>
      <div class="f-in"><i></i><b>${F.since ? "Focusing" : "Paused"}</b><span>${Math.round(F.total / 6e4)} min session</span></div></div>
    <div class="f-side"><p class="f-track">${badge(t.track)}</p><h2 id="f-title">${soft(t.text.replace(CARRIED, ""))}</h2><p class="f-time" role="timer"></p>
      <div class="row"><button class="btn primary" data-act="focus-toggle" data-fk="ft">${F.since ? "Pause" : "Resume"}</button><button class="btn" data-act="focus-add">Add 5 min</button><button class="btn" data-act="focus-done">${ic("check")}Task done</button><button class="btn quiet" data-act="focus-stop">Stop and save time</button></div>
      <div class="row f-len" role="group" aria-label="Session length"><span>Session</span>${[15, 25, 50, 90].map(n => `<button data-act="focus-len" data-n="${n}" aria-pressed="${F.total === n * 6e4}">${n} min</button>`).join("")}</div>
      ${steps.length ? `<ul class="items one">${steps.map((s, j) => item(s, s.text, {act: "focus-step", j})).join("")}</ul>` : ""}</div>`;
}
function tickFocus() {
  const p = fpill(), t = F && findTask(F.iso, F.id);
  if (!t) { clearInterval(focusTimer); p.classList.remove("on"); document.title = "Dayplanet"; if (F && D) { F = null; keepF(); fdlg().close(); } return; }
  const e = elapsed(), k = e / F.total, left = mmss(F.total - e), d = fdlg();
  d.style.setProperty("--open", k.toFixed(4)); d.classList.toggle("paused", !F.since);
  const time = d.querySelector(".f-time"); if (time) time.textContent = left;
  p.style.setProperty("--k", k.toFixed(4)); p.classList.toggle("on", !d.open); p.classList.toggle("paused", !F.since); p.querySelector("b").textContent = left; p.querySelector("span").textContent = t.text.replace(CARRIED, "");
  document.querySelectorAll("[data-focus-left]").forEach(x => x.textContent = left);
  document.title = `${F.since ? "" : "Paused "}${left} · Dayplanet`;
  if (e >= F.total) endFocus(true);
}
async function endFocus(ring) {
  if (!F) return;
  const f = F, mins = Math.round(elapsed() / 6e3) / 10; F = null; keepF(); clearInterval(focusTimer); document.title = "Dayplanet"; fpill().classList.remove("on");
  if (ring && autoOn("remind") && canNotify() && document.hidden) notify("", "Focus session finished", "Take a short break.", null);
  if (ring) { chime(); petals(innerWidth / 2, innerHeight / 2, [accent(), ...PASTELS], 30); }
  if (fdlg().open) setTimeout(() => { if (!F) fdlg().close(); }, ring && !calm() ? 1400 : 0);
  if (mins < .5) return render();
  // data.json may have been edited elsewhere during the session; take the newest copy before adding to it
  if (!dirty) try { await pull(); } catch { /* offline: use what we have */ }
  const t = findTask(f.iso, f.id); if (!t) return;
  const [, steps] = act(() => t.spent = Math.round(((t.spent || 0) + mins) * 10) / 10); save(); render();
  toast(`${spentText(Math.max(1, mins))} saved${ring ? ". Take a short break." : ""}`, undoing(steps));
}
function chime() {
  if (!audio) return;
  [523.25, 659.25, 783.99].forEach((hz, i) => { const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + i * .22; o.frequency.value = hz; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(.16, at + .03); g.gain.exponentialRampToValueAtTime(.0001, at + 1.6); o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 1.7); });
}
const FOCUS_CLICK = {
  "focus-start": d => startFocus(d.iso, d.id), "focus-open": openFocus, "focus-hide": () => { fdlg().close(); tickFocus(); }, "focus-stop": () => endFocus(false),
  "focus-toggle": () => { if (!F) return; if (F.since) { F.acc = elapsed(); F.since = 0; } else F.since = Date.now(); keepF(); drawFocus(); tickFocus(); render(); fdlg().querySelector("[data-fk=ft]").focus(); },
  "focus-add": () => { if (F) { F.total += 3e5; keepF(); drawFocus(); tickFocus(); } },
  "focus-len": d => { if (!F) return; if (d.n * 6e4 <= elapsed()) return toast("You have already gone past " + d.n + " min"); F.total = d.n * 6e4; keepF(); drawFocus(); tickFocus(); },
  "focus-done": async () => { if (!F) return; const {iso, id} = F; await endFocus(false); fdlg().close(); const i = day(iso).tasks.findIndex(t => t.id === id); if (i >= 0) { tick(iso, i, true); petals(innerWidth / 2, innerHeight / 2, [accent(), ...PASTELS], 24); } },
};
function focusStep(j, v) { const i = day(F.iso).tasks.findIndex(t => t.id === F.id); if (i < 0) return; subTick(F.iso, i, j, v); drawFocus(); tickFocus(); toastHome(); fdlg().querySelectorAll(".items input")[j]?.focus(); }

/* ---------- command palette ---------- */
let hits = [], at = 0;
const pal = () => document.getElementById("palette");
function commands() {
  const iso = todayISO(), next = nextTask(iso), go = (v, icon, key) => ({icon, text: v[0].toUpperCase() + v.slice(1), note: "Go to page", key, run: () => setView(v)});
  return [go("home", "home", "1"), go("day", "list", "2"), go("month", "cal", "3"), go("goals", "target", "4"), go("insights", "chart", "5"),
    ...(next ? [{icon: "play", text: "Focus on the next task", note: next.text.replace(CARRIED, ""), key: "F", run: () => startFocus(iso, next.id)}] : []),
    ...(overNow() ? [{icon: "spark", text: "Rescue my day", note: "There is more work than time left", run: openRescue}] : []),
    ...(peek(logicalDay()).tasks.length ? [{icon: "moon", text: "Evening review", note: "Ends today and drafts tomorrow", run: openReview}] : []),
    {icon: "plus", text: "New task", note: "Goes to the add box", key: "N", run: () => newTask("")}, {icon: "spark", text: "Show the guide", note: "Three short steps", run: () => startGuide()},
    {icon: "next", text: "Open tomorrow", note: nice(addDays(iso, 1), SHORT), run: () => openDay(addDays(iso, 1))},
    ...[["light", "sun"], ["dark", "moon"], ["auto", "auto"]].map(([v, icon]) => ({icon, text: v === "auto" ? "Theme: match the system" : `Theme: ${v}`, note: "Appearance", run: () => setTheme(v)})),
    ...PALETTES.map(v => ({icon: "moon", text: `Dark colours: ${v[0].toUpperCase() + v.slice(1)}`, note: "Appearance", run: () => setPalette(v)})),
    ...["cinematic", "balanced", "off"].map(v => ({icon: "spark", text: `Effects: ${v}`, note: "Appearance", run: () => window.Scene?.set(v)})),
    {icon: "bolt", text: "Automations", note: "Choose what runs by itself", run: () => CLICK["auto-open"]()},
    {icon: "edit", text: "Fill in today's review", note: "From what got done", run: () => { openDay(todayISO()); CLICK.draft(); }}];
}
function search(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), ok = s => { s = s.toLowerCase(); return words.every(w => s.includes(w)); }, iso = todayISO();
  const cmd = commands().filter(c => ok(c.text)); if (!words.length) return cmd;
  const near = Object.keys(D.days).sort((a, b) => Math.abs(daysUntil(a)) - Math.abs(daysUntil(b)) || a.localeCompare(b)), tasks = [], links = [], seen = new Set();
  for (const k of near) for (const t of D.days[k].tasks) {
    if (ok(`${t.text} ${track(t.track).name}`) || (t.sub || []).some(s => ok(s.text))) tasks.push({icon: t.done ? "check" : "list", text: t.text.replace(CARRIED, ""), note: `${k === iso ? "Today" : nice(k, SHORT)}, ${track(t.track).name}`, c: track(t.track).color, run: () => findOnDay(k, t.id)});
    for (const r of [...(t.res || []), ...(t.sub || [])]) if (r.link && !seen.has(r.link) && ok(r.text)) { seen.add(r.link); links.push({icon: r.link.startsWith("/files/") ? "file" : "link", text: r.text, note: "Opens in a new tab", run: () => window.open(r.link, "_blank", "noopener")}); }
  }
  const dls = D.deadlines.map((x, k) => [x, k]).filter(([x]) => ok(x.text)).map(([x, k]) => ({icon: "flag", text: x.text, note: "Deadline, " + nice(x.date, SHORT), c: track(x.track).color, run: () => findDeadline(k)}));
  return [...cmd.slice(0, 4), ...tasks.slice(0, 7), ...dls.slice(0, 4), ...links.slice(0, 5), {icon: "plus", text: `Add “${q.trim()}” to today`, note: "Choose its area and time next", run: () => newTask(q.trim())}];
}
function drawHits() {
  hits = search(document.getElementById("pq").value); at = Math.min(at, hits.length - 1);
  document.getElementById("pl").innerHTML = hits.map((h, i) => `<li id="ph${i}" role="option" aria-selected="${i === at}" data-hit="${i}" style="--k:${esc(h.c || "var(--acc)")}"><span class="p-ic">${ic(h.icon)}</span><span class="p-t"><b>${esc(h.text)}</b><small>${esc(h.note)}</small></span>${h.key ? `<kbd>${h.key}</kbd>` : ""}</li>`).join("");
  document.getElementById("pq").setAttribute("aria-activedescendant", "ph" + at); document.getElementById("ph" + at)?.scrollIntoView({block: "nearest"});
}
function openPalette() { if (!D || document.querySelector("dialog[open]")) return; at = 0; document.getElementById("pq").value = ""; pal().showModal(); drawHits(); }
function runHit(i) { const h = hits[i]; if (!h) return; pal().close(); h.run(); }
function newTask(text) { if (view !== "home" && (view !== "day" || text)) openDay(todayISO()); const e = document.getElementById("nt"); if (!e) return; if (text) { e.value = text; addHint(); } e.scrollIntoView({block: "center"}); e.focus({preventScroll: true}); }
function flash(el) { if (!el) return; const box = el.closest("details"); if (box) box.open = true; el.scrollIntoView({behavior: calm() ? "auto" : "smooth", block: "center"}); el.classList.add("found"); setTimeout(() => el.classList.remove("found"), 1800); }
function findOnDay(iso, id) { if (view !== "day" || cur !== iso) openDay(iso); flash(document.querySelector(`.task[data-tid="${CSS.escape(id)}"]`)); }
function findDeadline(k) { const x = D.deadlines[k]; fold.set(x.done ? "dl:done" : daysUntil(x.date) < 0 ? "dl:past" : "dl:up", true); if (view !== "goals") setView("goals"); else render(); flash(document.querySelector(`[data-tid="dl${k}"]`)); }

/* ---------- wiring ---------- */
(() => {
  const p = pal(), f = fdlg();
  p.addEventListener("input", () => { at = 0; drawHits(); });
  p.addEventListener("keydown", e => { const n = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (n) { e.preventDefault(); at = (at + n + hits.length) % hits.length; drawHits(); } else if (e.key === "Enter") { e.preventDefault(); runHit(at); } });
  p.addEventListener("click", e => { if (e.target === p) return p.close(); const h = e.target.closest("[data-hit]"); if (h) runHit(+h.dataset.hit); });
  f.addEventListener("close", tickFocus);
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); return p.open ? p.close() : openPalette(); }
    if (!D || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || menuOpen() || e.target.closest?.("input:not([type=checkbox]), textarea, select, [contenteditable]")) return;
    const k = e.key.toLowerCase(), v = VIEWS[+k - 1], step = {arrowleft: -1, arrowright: 1}[k];
    if (v) setView(v);
    else if (k === "/") openPalette();
    else if (k === "n") newTask("");
    else if (k === "t") openDay(todayISO());
    else if (k === "f") { if (F) openFocus(); else { const t = nextTask(todayISO()); if (!t) return toast("Nothing left to focus on today"); startFocus(todayISO(), t.id); } }
    else if (step && view === "day") openDay(addDays(cur, step));
    else return;
    e.preventDefault();
  });
})();
