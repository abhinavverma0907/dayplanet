"use strict";
/* Planner front end. All state lives in data.json, loaded into D and saved whole via /api/data.
   Drawing lives in visuals.js; the Day page in day.js; Goals in goals.js; the focus timer, search and shortcuts in tools.js;
   the menus, Move and the guide in ease.js.
   Sections: state · helpers · saving · shared pieces · home · month · actions · events */

/* ---------- state ---------- */
let D = null, contests = [], cfs = null;
let dirty = false, saveT = null;  // dirty = D holds changes that are not in data.json yet
let base = null, tag = "";       // the copy last read or saved, and its version, to merge with edits made elsewhere
let edits = 0, saving = null, failed = 0;
const VIEWS = ["home", "day", "month", "goals", "insights"];
let view = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "home";
let cur = todayISO();            // the day open in Day and Month
let mon = cur.slice(0, 7);       // the month shown in Month
let adding = null;               // step editor: "<taskId>" = new step, "<taskId>#<j>" = edit step j
const fold = new Map();          // disclosure state the user has chosen, by key
const meters = new Map();        // last drawn value of each ring/bar, so they animate from there
let renderPending = false, renderT = null;

const SLOTS = ["Morning", "Before 1 pm", "Afternoon", "Late afternoon", "Evening", "Night", "Any gap"];
const SLOT_ICON = {"Morning": "sunrise", "Before 1 pm": "sun", "Afternoon": "sun", "Late afternoon": "sun", "Evening": "moon", "Night": "moon", "Any gap": "spark"};
const PRIORITIES = ["", "high", "medium", "low"];
/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const soft = s => esc(s).replace(/(?<=[^\s<])\/(?=\w)/g, "/<wbr>");      // text for the page; a long path may break after a slash
function pad(n) { return String(n).padStart(2, "0"); }
function isoOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function todayISO() { return isoOf(new Date()); }
function noon(iso) { return new Date(iso + "T12:00:00"); }
function addDays(iso, n) { const d = noon(iso); d.setDate(d.getDate() + n); return isoOf(d); }
function daysUntil(iso) { return Math.round((noon(iso) - noon(todayISO())) / 864e5); }
function nice(iso, o = {weekday: "long", day: "numeric", month: "long"}) { return noon(iso).toLocaleDateString("en-IN", o); }
const SHORT = {weekday: "short", day: "numeric", month: "short"};
function clock(ts) { return new Date(ts * 1000).toLocaleTimeString("en-IN", {hour: "2-digit", minute: "2-digit"}); }
function weekOf(iso) { const m = addDays(iso, -((noon(iso).getDay() + 6) % 7)); return Array.from({length: 7}, (_, i) => addDays(m, i)); }
function duration(m) { const h = Math.floor(m / 60), r = m % 60; return [h ? h + " h" : "", r ? r + " min" : ""].filter(Boolean).join(" "); }
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

const blankDay = () => ({status: "draft", focus: "", tasks: [], review: {wins: "", slipped: "", energy: 0, practice: ""}});
function day(iso) { return D.days[iso] ||= blankDay(); }          // for writing: creates the day
function peek(iso) { return D.days[iso] || blankDay(); }          // for reading: never touches the data
function count(dd) { const l = dd.tasks.filter(t => t.done || !t.moved); return [l.filter(t => t.done).length, l.length]; }     // tasks you moved to another day with Rescue count there, not here
function pct(dd) { const [a, b] = count(dd); return b ? Math.round(100 * a / b) : 0; }
function ordered(dd) {
  const k = t => { const n = SLOTS.indexOf(t.slot || "Any gap"); return n < 0 ? SLOTS.length : n; };
  return dd.tasks.map((t, i) => [t, i]).sort((a, b) => k(a[0]) - k(b[0]) || a[1] - b[1]);
}
function track(k) { return D.tracks[k] || {name: k, color: "#8a7fa3"}; }
function contestsOn(iso) { return contests.filter(c => isoOf(new Date(c.start * 1000)) === iso); }
function deadlinesOn(iso) { return D.deadlines.filter(x => x.date === iso); }
// "CF: Two pointers — 1 warm-up, 3 main" -> ["CF: Two pointers", "1 warm-up, 3 main"]: the title stays short, the rest goes on a quieter line
const splitTitle = s => { s = s.replace(CARRIED, ""); const n = s.indexOf(" — "); return n > 0 ? [s.slice(0, n), s.slice(n + 3)] : [s, ""]; };
const isOpen = (key, byDefault) => fold.has(key) ? fold.get(key) : byDefault;

/* "some text", a bare link, "some text https://…" or "[text](link)" -> {text, link?} */
function parseItem(v) {
  v = v.trim();
  const md = v.match(/^\[(.+?)\]\((\S+)\)$/), m = md ? null : v.match(/(^|\s)(https?:\/\/\S+|www\.\S+|\/files\/.+$)/);
  let link = md ? md[2] : m ? m[2] : "";
  const text = md ? md[1] : m ? v.replace(m[2], "").replace(/\s+/g, " ").trim() : v;
  if (/^www\./.test(link)) link = "https://" + link;
  if (!/^(https?:\/\/|\/files\/)/.test(link)) return {text: v};
  return {text: text || link.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 70), link};
}

/* ---------- loading and saving ---------- */
function status(text, state) { const s = $("#save"); s.textContent = text; s.dataset.state = state; }
async function pull() {          // read the newest data.json; true if it brought anything new. Never replaces unsaved changes.
  const n = edits, r = await fetch("/api/data"); if (!r.ok) throw new Error(r.status);
  const d = normalize(await r.json()), t = r.headers.get("ETag");
  if (D && (dirty || saving || n !== edits || t === tag)) return false;
  D = d; base = structuredClone(d); tag = t; return true;
}
async function load() {
  try { await pull(); }
  catch { status("Can't reach Dayplanet. Start dayplanet.py, then reload.", "bad"); return; }
  status("All saved", "ok");
  enter();
  if (F) runFocus();
  startAuto();
  loadContests(); setInterval(loadContests, 18e5);
  fetch("/api/cf").then(r => r.json()).then(c => { if (!c.error) { cfs = c; render(); } }).catch(() => {});
}
function loadContests() { fetch("/api/contests").then(r => r.json()).then(c => { if (same(c, contests)) return; contests = c; if (!document.activeElement?.closest?.(".field")) render(); }).catch(() => {}); }     // offline: keep the list we have
function save() {
  edits++; dirty = true; status("Saving…", "busy");
  clearTimeout(saveT); saveT = setTimeout(flush, 400);
}
function saveNow() { edits++; dirty = true; return flush(); }
function flush() {                // one save at a time; anything changed meanwhile goes out right after it
  clearTimeout(saveT); if (!dirty) return Promise.resolve();
  return saving ||= push().finally(() => { saving = null; if (dirty) { clearTimeout(saveT); saveT = setTimeout(flush, failed ? Math.min(30, 2 ** failed) * 1000 : 0); } });
}
async function push() {
  let merged = false;
  try {
    while (dirty) {
      const sent = edits, body = JSON.stringify(D, null, 1);
      const r = await fetch("/api/data", {method: "POST", headers: {"Content-Type": "application/json", "If-Match": tag}, body});
      if (r.status === 409) {     // data.json changed elsewhere: keep both sets of changes, then save again
        const theirs = normalize(await r.json()); D = merge3(base, D, theirs); base = structuredClone(theirs); tag = r.headers.get("ETag"); merged = true; continue;
      }
      if (!r.ok) throw new Error(r.status);
      base = JSON.parse(body); tag = r.headers.get("ETag"); failed = 0;
      if (sent === edits) { dirty = false; status("Saved " + clock(Date.now() / 1000), "ok"); }
    }
  } catch { failed++; status("Not saved yet. Trying again…", "bad"); }
  if (merged) render();
}
addEventListener("beforeunload", e => { if (dirty) e.preventDefault(); });
addEventListener("online", () => { if (dirty) flush(); });
/* Runs a change and returns [its result, the steps that undo it]. `keep` names fields an undo should leave alone. */
function act(fn, keep = []) { const was = structuredClone(D), r = fn(); return [r, changes(was, D).filter(s => !keep.includes(s.p.at(-1)))]; }
const undoing = steps => () => revert(D, steps);
// pick up edits made to data.json elsewhere (in an editor, or by a script) when you come back to the tab
window.addEventListener("focus", async () => {
  if (!D || dirty) return;
  try { if (await pull()) render(); } catch { /* offline: keep what we have */ }
});

/* ---------- rendering ---------- */
// Text saved on blur must not be redrawn while it is being typed in.
function isEditing() { return !!document.activeElement?.closest?.("[data-edit]"); }
function render() {
  if (!D) return;
  clearTimeout(renderT);
  if (isEditing() || drag?.moved || menuOpen()) { renderPending = true; return; }
  renderPending = false;
  const app = $("#app"), act = document.activeElement;
  const kept = [...app.querySelectorAll("[data-keep]")].map(e => [e.id, e.value]);
  const inside = app !== act && app.contains(act), focus = inside && act.id ? act.id : "", back = inside && !focus ? focusSpot(act) : null;
  const was = view !== "month" && !app.classList.contains("entering") ? glideFrom(app) : null;
  app.innerHTML = {home: renderHome, day: renderDay, month: renderMonth, goals: renderGoals, insights: renderInsights}[view]();
  for (const [id, v] of kept) { const e = document.getElementById(id); if (e) e.value = v; }
  if (focus) document.getElementById(focus)?.focus({preventScroll: true});
  else if (back) refocus(back);
  document.querySelectorAll(".side [data-act=view]").forEach(b => b.dataset.v === view && !b.classList.contains("brand") ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  document.querySelectorAll("[data-act=theme]").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === document.documentElement.dataset.theme));
  document.querySelectorAll("[data-act=colour]").forEach(b => b.setAttribute("aria-pressed", "dark" in document.documentElement.dataset && b.dataset.v === document.documentElement.dataset.palette));
  placeInk();
  drawMeters(app); countUp(app); glideTo(app, was); if (lit && view === "day") { const id = lit; lit = ""; light(id); } window.Scene?.sync(); placeGuide();
}
/* Where the keyboard is: the control itself, and its task in case the control is gone after the redraw. */
const controlKey = e => e.dataset.fk || (e.dataset.act ? Object.values(e.dataset).join("|") : "");
function focusSpot(e) { const l = [...document.querySelectorAll("#app .task[data-tid]")]; return {key: controlKey(e), n: l.indexOf(e.closest(".task")), ids: l.map(x => x.dataset.tid)}; }
function refocus({key, n, ids}) { // the same control, or the task that follows, or the page: never nowhere
  const app = $("#app"), has = e => (e?.focus({preventScroll: true}), !!e && document.activeElement === e);
  if (key && has([...app.querySelectorAll("[data-fk], [data-act]")].find(e => controlKey(e) === key))) return;
  if (n >= 0) for (const id of [...ids.slice(n), ...ids.slice(0, n).reverse()]) if (has(app.querySelector(`.task[data-tid="${CSS.escape(id)}"] .big`))) return;
  app.focus({preventScroll: true});
}
function placeInk() {             // the highlight behind the current page in the sidebar
  const here = $("nav [aria-current]"), ink = $(".nav-ink").style;
  if (here) { ink.width = here.offsetWidth + "px"; ink.height = here.offsetHeight + "px"; ink.transform = `translate(${here.offsetLeft}px, ${here.offsetTop}px)`; }
}
addEventListener("resize", placeInk); document.fonts?.ready.then(placeInk);
function enter() {               // a render with the staggered entrance, for a change of view or date
  const app = $("#app");
  app.classList.remove("enter"); app.classList.add("entering"); render(); app.classList.remove("entering"); void app.offsetWidth; app.classList.add("enter");
  clearTimeout(enter.t); enter.t = setTimeout(() => app.classList.remove("enter"), 1900);
}
function drawMeters(root) {
  const list = [...root.querySelectorAll("[data-meter]")], set = (e, v) => e.style.setProperty("--v", v);
  list.forEach(e => set(e, meters.get(e.dataset.meter) ?? 0));
  void root.offsetWidth;
  list.forEach(e => { set(e, +e.dataset.p); meters.set(e.dataset.meter, +e.dataset.p); });
}

/* ---------- shared pieces ---------- */
function ring(key, p, label, cls = "") {
  return `<div class="ring ${cls}" data-meter="${esc(key)}" data-p="${p}" role="img" aria-label="${p}% done"><svg viewBox="0 0 120 120"><circle class="rail" cx="60" cy="60" r="52"/><circle class="val" cx="60" cy="60" r="52" pathLength="100"/></svg><div class="ring-in">${label}</div></div>`;
}
const bar = (key, p, cls = "") => `<div class="bar ${cls}"><i data-meter="${esc(key)}" data-p="${p}"></i></div>`;
const badge = k => { const t = track(k); return `<span class="badge" style="--k:${esc(t.color)}">${esc(t.name)}</span>`; };
const anchor = x => x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${soft(x.text)}</a>` : `<span>${soft(x.text)}</span>`;
// data attributes -> markup; every control carries its action this way (see "events")
const attrs = o => Object.entries(o).map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ");
function check(on, label, data, cls = "") {
  return `<input type="checkbox" class="${cls}" ${on ? "checked" : ""} aria-label="${esc(label)}" data-fk="${esc(Object.values(data).join("|"))}" ${attrs(data)}>`;
}
const tap = (...a) => `<label class="tap">${check(...a)}</label>`;      // the same box with a 44 px area around it
/* An icon with its word next to it. On a phone only the icon shows; its name stays as the tooltip and for screen readers. */
function iconBtn(icon, label, data, cls = "", word = label) { return `<button type="button" class="ibtn ${cls}" title="${esc(label)}" aria-label="${esc(label)}" ${attrs(data)}>${ic(icon)}<span>${esc(word)}</span></button>`; }
function item(x, label, data, tail = "") { return `<li class="item ${x.done ? "done" : ""}">${tap(x.done, label, data)}<span class="item-t">${anchor(x)}</span>${tail}</li>`; }
const trackOptions = () => Object.entries(D.tracks).map(([k, t]) => `<option value="${esc(k)}" style="--k:${esc(t.color)}">${esc(t.name)}</option>`).join("");
function empty(title, text, action = "") {
  return `<div class="empty"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><path d="M3.5 13h4.200l1.300 2.500h6l1.300-2.500h4.200"/></svg><h3>${title}</h3><p>${text}</p>${action}</div>`;
}
function countdown(iso, done) {
  const n = daysUntil(iso);
  if (done) return ["Done", "done"];
  return n < 0 ? ["Passed", "past"] : n === 0 ? ["Today", "hot"] : n === 1 ? ["Tomorrow", "hot"] : [n + " days", n <= 3 ? "hot" : n <= 7 ? "warm" : "calm"];
}

/* One task: the task itself, its steps and its resources, all tickable.
   ctx keeps open/closed state separate per view; full = the editable version used in Day. */
function taskCard(iso, t, i, ctx, full, time = "") {
  const c = track(t.track), steps = t.sub || [], sd = steps.filter(s => s.done).length, at = {iso, i};
  const used = new Set(steps.map(s => s.link).filter(Boolean));   // a link already used by a step isn't listed twice
  const res = (t.res || []).map((x, j) => [x, j]).filter(([x]) => !used.has(x.link)), rd = res.filter(([x]) => x.done).length;
  const carried = CARRIED.test(t.text), text = t.text.replace(CARRIED, ""), sk = `${ctx}:s:${t.id}`, rk = `${ctx}:r:${t.id}`;
  const stepRow = (s, j) => full && adding === `${t.id}#${j}` ? stepInput(t, i, j)
    : item(s, s.text, {act: "step", ...at, j}, full ? `<span class="item-tools">${iconBtn("edit", "Edit step: " + s.text, {act: "step-open", key: `${t.id}#${j}`}, "", "Edit")}</span>` : "");
  const [head, more] = splitTitle(text);
  const fixed = time && !time.startsWith("Around"), tools = full || (ctx === "home" && !t.done);
  return `<article class="task ${t.done ? "done" : ""}" style="--k:${esc(c.color)}" data-tid="${esc(t.id)}">
    ${tap(t.done, "Done: " + text, {act: "tick", ...at}, "big")}
    <div class="task-main">
      <div class="task-text"><span ${full ? `contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-label="Task text" data-edit="task" data-i="${i}"` : ""}>${soft(head)}</span>${t.link ? ` <a class="open" href="${esc(t.link)}" target="_blank" rel="noopener">${ic("link")}Open link</a>` : ""}</div>${more ? `<p class="task-more">${soft(more)}</p>` : ""}
      <div class="task-top">${time ? `<span class="meta when">${time}</span>` : ""}${t.mins ? `<span class="meta len">${duration(t.mins)}</span>` : ""}
        ${t.slot && !time && ctx !== "day" ? `<span class="meta">${ic(SLOT_ICON[t.slot] || "sun")}${esc(t.slot)}</span>` : ""}${badge(t.track)}
        ${t.spent ? `<span class="meta spent">${ic("play")}${spentText(Math.max(1, t.spent))} focused</span>` : ""}
        ${carried ? `<span class="meta">${ic("swap")}Carried ${carries(t) > 1 ? carries(t) + " times" : "over"}</span>` : ""}${t.carried ? `<span class="meta">${ic("next")}${t.dropped ? "Dropped" : "Moved on"}</span>` : ""}</div>
      <div class="folds">${steps.length ? `<details ${isOpen(sk, false) ? "open" : ""}><summary data-fold="${esc(sk)}">${ic("down")}<span>${plural(steps.length, "step")}</span>${bar(sk, Math.round(100 * sd / steps.length))}<b>${sd}/${steps.length}</b></summary><ul class="items">${steps.map(stepRow).join("")}</ul></details>` : ""}
      ${full && adding === t.id ? `<ul class="items one">${stepInput(t, i, -1)}</ul>` : ""}
      ${res.length && ctx !== "home" ? `<details ${isOpen(rk, false) ? "open" : ""}><summary data-fold="${esc(rk)}">${ic("down")}<span>${plural(res.length, "resource")}</span><b>${rd ? rd + " opened" : ""}</b></summary><ul class="refs">${res.map(([x, j]) => `<li class="${x.done ? "done" : ""}">${tap(x.done, "Opened: " + x.text, {act: "res", ...at, j})}<a href="${esc(x.link)}" target="_blank" rel="noopener" title="${esc(x.link)}">${ic(x.link.startsWith("/files/") ? "file" : "link")}<span>${esc(x.text)}</span></a></li>`).join("")}</ul></details>` : ""}</div>
    </div>${tools ? `<div class="task-tools">${t.done || t.carried ? "" : `<button class="go" data-act="focus-start" data-iso="${iso}" data-id="${esc(t.id)}">${ic("play")}Focus</button><button class="go" data-act="move-open" data-iso="${iso}" data-id="${esc(t.id)}" aria-haspopup="dialog">${ic("next")}Move</button>`}${full ? `<button class="go" data-act="menu" data-menu="tm-${esc(t.id)}" aria-haspopup="dialog" aria-label="More for ${esc(head)}">${ic("more")}More</button>` : ""}</div>` : ""}${full ? taskMenu(iso, t, i, fixed) : ""}</article>`;
}
function stepInput(t, i, j) {
  const s = j < 0 ? null : t.sub[j];
  return `<li class="item edit"><input id="ns-${j}" class="field" type="text" data-keep data-enter="step-save" data-i="${i}" data-j="${j}" value="${s ? esc(s.text + (s.link ? " " + s.link : "")) : ""}" placeholder="Text, a link, or both" aria-label="${s ? "Edit step" : "New step"}"><button class="btn soft" data-act="step-save" data-i="${i}" data-j="${j}">Save</button>${s ? `<button class="btn soft" data-act="step-del" data-i="${i}" data-j="${j}">Remove</button>` : ""}<button class="btn soft" data-act="step-close">${s ? "Cancel" : "Close"}</button></li>`;
}

/* ---------- home: now and next first, then today's list and real deadlines ---------- */
function renderHome() {
  const iso = logicalDay(), dd = peek(iso), p = planOf(iso), m = moment(iso, p), h = new Date().getHours(), at = new Map(dd.tasks.map((t, i) => [t, i])), over = isOver(p);
  const hello = h < 5 ? "Still up" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening", todo = [...p.blocks.filter(x => x.state !== "done"), ...p.unfit.map(t => ({t}))].sort((x, y) => (x.state !== "now") - (y.state !== "now"));
  const then = p.blocks.filter(x => x.state === "later" && x.t !== m.t).slice(0, 3), when = x => x.a == null ? "No room today" : x.auto ? `Around ${hm(x.a)}` : span(x.a, x.b);
  const dls = D.deadlines.filter(x => !x.done && daysUntil(x.date) >= 0).sort((a, b) => a.date.localeCompare(b.date)), gone = D.deadlines.filter(x => !x.done && daysUntil(x.date) < 0).length, c = groupsOf(contests).find(x => (x.start + x.pick.mins * 60) * 1000 > Date.now()), ck = c && isoOf(new Date(c.start * 1000));
  const late = Object.keys(D.days).filter(k => k < iso).sort().reverse().map(k => [k, D.days[k].tasks.filter(t => !t.done && !t.carried).length]).filter(x => x[1]);
  setTimeout(addHint);
  return `<section class="hero now" ${m.t ? `style="--k:${esc(track(m.t.track).color)}"` : ""}><div class="hero-text"><p class="hi"><span>${hello}, <em contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-label="Your name" title="Click to change your name" data-edit="name">${esc(D.settings.name || "friend")}</em></span><span>${nice(iso)}</span></p>
      <p class="eye ${m.tone}">${m.ask}</p><h1>${soft(m.head)}</h1>${m.big || m.sub ? `<p class="when">${m.big ? `<b>${m.big}</b>` : ""}${m.sub ? `<span>${m.sub}</span>` : ""}</p>` : ""}
      <div class="row">${nowButtons(iso, m, over)}<button class="btn ${m.t ? "soft" : ""}" data-act="open-day" data-iso="${iso}">${dd.tasks.length ? "Open today" : "Plan today"}${ic("next")}</button></div></div>
      ${then.length ? `<aside class="then"><h2>${m.t ? "Then" : "Next"}</h2><ul>${then.map(x => `<li style="--k:${esc(track(x.t.track).color)}"><button data-act="find" data-iso="${iso}" data-id="${esc(x.t.id)}"><span>${when(x)}</span><b>${soft(title(x.t))}</b></button></li>`).join("")}</ul></aside>` : ""}
      ${over ? `<div class="load"><p>${loadLine(p)}</p><button class="btn primary" data-act="rescue-open" data-fk="rescue">Rescue my day</button></div>` : ""}${strip(iso, dd)}</section>
    <section class="adder" aria-label="Add a task">${addForm(!m.t && !over)}</section>
    ${nudges(iso)}${nowMonth() > D.month.id && monthOpen() ? `<div class="alert">${ic("cal")}<span><b>${monthName(D.month.id)} is over</b>Its goals are still showing.</span><button class="btn" data-act="view" data-v="goals">Go to Goals</button></div>` : ""}
    ${thoughtCard(iso)}
    <div class="cols"><div class="stack">
      <section class="card"><header><h2>Today's list</h2><button class="btn soft" data-act="open-day" data-iso="${iso}">See all</button></header>
        ${todo.length ? `<div class="tasks">${todo.slice(0, 5).map(x => taskCard(iso, x.t, at.get(x.t), "home", false, when(x))).join("")}</div>${todo.length > 5 ? `<button class="more" data-act="open-day" data-iso="${iso}">${todo.length - 5} more ${ic("next")}</button>` : ""}`
          : dd.tasks.length ? empty("All done", "Nothing is left for today.") : empty("A clear day", "Add a task to plan it.")}${late.length ? `<button class="more" data-act="open-day" data-iso="${late[0][0]}">${late[0][1]} unfinished on ${nice(late[0][0], SHORT)}${ic("next")}</button>` : ""}</section></div>
    <div class="stack">
      <section class="card"><header><h2>Deadlines</h2><button class="btn soft" data-act="view" data-v="goals">See all</button></header>
        ${dls.length ? `<ul class="events">${dls.slice(0, 5).map(x => { const [n, tone] = countdown(x.date); return `<li style="--k:${esc(track(x.track).color)}"><time datetime="${x.date}"><b>${noon(x.date).getDate()}</b>${nice(x.date, {month: "short"})}</time><span>${soft(x.text)}<small>${esc(track(x.track).name)}</small></span><em class="pill ${tone}">${n}</em></li>`; }).join("")}</ul>` : empty("No deadlines ahead", "Add them on the Goals page.")}${gone ? `<button class="more past-dl" data-act="view" data-v="goals">${plural(gone, "deadline")} passed and not ticked ${ic("next")}</button>` : ""}</section>
      ${cfs || c ? `<section class="card cf"><header><h2>Codeforces</h2>${cfs ? `<span class="pill calm">Rank: ${esc(cfs.rank)}</span>` : ""}</header>${cfs ? `<dl><div><dt>Rating</dt><dd>${cfs.rating}</dd></div><div><dt>Solved this month</dt><dd>${goalVal({auto: "cfSolvedMonth"}, D.month)}</dd></div><div><dt>Rounds</dt><dd>${cfs.rounds}</dd></div></dl>` : ""}${c ? `<p class="next-c">${c.start * 1000 <= Date.now() ? "Contest on now" : "Next contest"}: ${esc(groupName(c))}, ${ck === todayISO() ? "today" : nice(ck, SHORT)} at ${clock(c.start)}${c.rated ? ". Rated for you" : c.rated === false ? ". Not rated for you" : ""}.${contestTasks(c).t ? " Planned." : `<br><button class="btn" data-act="contest-plan" data-start="${c.start}" data-fk="cn${c.start}">Plan it</button>`}</p>` : ""}</section>` : ""}
    </div></div>
    <section class="card"><header><h2>This week</h2><p class="sub">Tasks done each day</p></header>${weekStrip(iso)}</section>`;
}
function weekStrip(sel) {
  return `<div class="week">${weekOf(sel).map(k => { const dd = peek(k), [a, b] = count(dd), p = pct(dd), due = deadlinesOn(k).filter(x => !x.done && x.track !== "cf").length;
    return `<button class="wd ${k === sel && view === "day" ? "sel" : ""} ${k === todayISO() ? "today" : ""}" data-act="open-day" data-iso="${k}" data-fk="wd${k}" aria-label="${nice(k)}, ${a} of ${b} done${due ? `, ${plural(due, "deadline")}` : ""}"><span>${nice(k, {weekday: "short"})}</span>${ring("wd:" + k, p, `<b>${noon(k).getDate()}</b>`, "sm")}<small>${b ? `<span class="wide-t">${a} of ${b}</span><span class="slim-t">${a}/${b}</span>` : "Free"}</small>${due ? `<i class="due-flag" title="${plural(due, "deadline")}">${due} due</i>` : ""}</button>`; }).join("")}</div>`;
}

/* ---------- month ---------- */
function shiftMonth(id, n) { const [y, m] = id.split("-").map(Number), d = new Date(y, m - 1 + n, 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
function renderMonth() {
  const [y, m] = mon.split("-").map(Number), n = new Date(y, m, 0).getDate(), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7, own = mon === D.month.id;
  const isoD = d => `${mon}-${pad(d)}`, days = Object.keys(D.days).filter(k => k.startsWith(mon) && D.days[k].tasks.length).sort();
  const busiest = Math.max(1, ...days.map(k => sum(D.days[k].tasks, t => t.mins)));     // the colour strip is as long as the day is full
  const cell = d => {
    const iso = isoD(d), dd = peek(iso), [a, b] = count(dd), p = pct(dd), dls = deadlinesOn(iso), hasCf = dls.some(x => x.track === "cf");
    const ev = [...dls.map(x => [x.text, x.track === "cf" ? "contest" : "deadline", x.done]), ...(hasCf ? [] : groupsOn(iso).map(g => [groupName(g).replace("Codeforces ", ""), "contest", false]))];
    const hues = [...new Set(dd.tasks.map(t => t.track))].map(k => `<i style="--k:${esc(track(k).color)};flex:${dd.tasks.filter(t => t.track === k).length}" class="${dd.tasks.every(t => t.track !== k || t.done) ? "full" : ""}"></i>`).join("");
    return `<button class="cell ${iso === todayISO() ? "today" : ""} ${iso === cur ? "sel" : ""} ${iso < todayISO() ? "past" : ""} ${dls.some(x => !x.done && x.track !== "cf") ? "due" : ""}" style="--p:${p}%;--n:${Math.floor((lead + d - 1) / 7) + (lead + d - 1) % 7}" data-act="pick" data-iso="${iso}" data-fk="c${iso}" aria-label="${nice(iso)}: ${b ? `${a} of ${b} tasks done` : "no tasks"}${ev.length ? ". " + esc(ev.map(e => e[0]).join(". ")) : ""}">
      <span class="cell-top"><b>${d}</b>${b ? `<small>${p === 100 ? "Done" : `${a}/${b}`}</small>` : ""}</span>${hues ? `<span class="hues" style="width:${Math.max(22, Math.round(100 * sum(dd.tasks, t => t.mins) / busiest))}%">${hues}</span>` : ""}
      ${ev.slice(0, 2).map(([t, k, x]) => `<span class="ev ${k} ${x ? "done" : ""}" title="${esc(t)}">${esc(t)}</span>`).join("")}${ev.length > 2 ? `<span class="ev-more">${ev.length - 2} more</span>` : ""}</button>`;
  };
  return `<header class="page"><div><p class="date">Calendar</p><h1>${noon(mon + "-01").toLocaleDateString("en-IN", {month: "long"})} <em>${y}</em></h1></div>
      <div class="row">${iconBtn("left", "Previous month", {act: "mon", n: -1, fk: "mon-1"}, "lg", "Previous")}<button class="btn" data-act="mon" data-n="0" data-fk="mon0">This month</button>${iconBtn("right", "Next month", {act: "mon", n: 1, fk: "mon1"}, "lg flip", "Next")}</div></header>
    ${own && D.month.note ? `<p class="note">${esc(D.month.note)}</p>` : ""}
    <div class="cols cal-cols"><section class="card cal"><div class="grid">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(x => `<div class="dow">${x}</div>`).join("")}${"<span></span>".repeat(lead)}${Array.from({length: n}, (_, i) => cell(i + 1)).join("")}</div>
      <ul class="legend">${Object.values(D.tracks).map(t => `<li style="--k:${esc(t.color)}">${esc(t.name)}</li>`).join("")}<li class="l-fill">Fill shows how much is done</li><li class="l-due">Deadline</li><li class="l-con">Contest</li></ul></section>
    ${dayPanel()}</div>
    ${days.length ? `<section class="card"><header><h2>Every day</h2></header>${days.map(k => { const dd = D.days[k], [a, b] = count(dd), key = "all:" + k;
      return `<details class="every" ${isOpen(key, false) ? "open" : ""}><summary data-fold="${key}">${ic("down")}<b>${nice(k, SHORT)}</b><span>${esc(dd.focus)}</span><small>${a}/${b}</small>${bar(key, pct(dd))}</summary><div class="tasks">${ordered(dd).map(([t, i]) => taskCard(k, t, i, "all", false)).join("")}</div></details>`; }).join("")}</section>` : ""}`;
}
function dayPanel() {
  const dd = peek(cur), [a, b] = count(dd), dls = deadlinesOn(cur), cs = groupsOn(cur);
  return `<section class="card panel" aria-label="Selected day"><header><div><h2>${nice(cur, SHORT)}</h2><p class="sub">${b ? `${a} of ${b} done` : "No tasks"}</p></div><button class="btn primary" data-act="open-day" data-iso="${cur}">${b ? "Open day" : "Plan this day"}</button></header>
    ${dd.focus ? `<p class="focus-line">${ic("spark")}<span>${esc(dd.focus)}</span></p>` : ""}
    ${dls.map(x => `<div class="alert ${x.done ? "done" : ""}">${ic("flag")}<span>${soft(x.text)}</span></div>`).join("")}${cs.map(c => `<div class="alert contest">${ic("cup")}<span>${esc(groupName(c))}, ${clock(c.start)}</span></div>`).join("")}
    ${b ? `<div class="tasks">${ordered(dd).map(([t, i]) => taskCard(cur, t, i, "panel", false)).join("")}</div>` : empty("A free day", "Nothing is planned here yet.")}</section>`;
}

/* ---------- actions ---------- */
function setView(v) { window.Scene?.go(v, view); if (v !== "goals" && v !== "insights") gid = ""; view = v; lit = ""; resetAdd(); adding = null; history.replaceState(null, "", "#" + v); if (v === "month") mon = cur.slice(0, 7); enter(); scrollTo(0, 0); }
function openDay(iso) { const stay = view === "day"; cur = iso; lit = ""; resetAdd(); adding = null; if (stay) enter(); else setView("day"); }
/* The message after a change, with Undo. It moves into an open dialog, because nothing outside one can be clicked. It waits while you point at it. */
const TOAST = document.getElementById("toast"); let toastT, toastFrom = null;
function toastHome() { const to = document.querySelector("dialog[open]") || document.body; if (TOAST.parentNode !== to) to.append(TOAST); }
function hideSoon(ms = 7000) { clearTimeout(toastT); toastT = setTimeout(() => TOAST.matches(":hover, :focus-within") ? hideSoon(2000) : TOAST.classList.remove("on"), ms); }
function toast(msg, undo) {
  const at = document.activeElement; if ($("#app").contains(at)) toastFrom = focusSpot(at); toastHome();
  TOAST.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button class="btn" title="Undo (Ctrl Z)">Undo</button>` : ""}`;
  if (undo) TOAST.querySelector("button").onclick = e => {
    const keys = document.activeElement === e.currentTarget; if (undo() === false) return toast("Not undone, because it has changed since"); save(); render(); if (sdlg().open && X) X.draw();
    if (keys && toastFrom && !document.querySelector("dialog[open]")) refocus(toastFrom); toast("Undone"); hideSoon(1800);
  };
  TOAST.classList.add("on"); hideSoon();
}
document.addEventListener("close", e => { if (e.target.contains(TOAST)) document.body.append(TOAST); }, true);
/* Save at once, play the tick on the task, then redraw (which moves finished tasks to Done). `from` is where the effect starts:
   the box of the button that was pressed, or else the task's own check. */
function celebrate(t, on, iso, undo, from) {
  save(); toast(`${on ? "Done" : "Not done"}: ${title(t)}`, undo);
  const el = on ? document.querySelector(`.task[data-tid="${CSS.escape(t.id)}"]`) : null, box = on ? from || el?.querySelector(".big")?.getBoundingClientRect() : null;
  if (box) { const c = el ? getComputedStyle(el).getPropertyValue("--k").trim() : track(t.track).color; window.Scene?.complete({iso, id: t.id, x: box.left + box.width / 2, y: box.top + box.height / 2, color: c}) || petals(box.left + box.width / 2, box.top + box.height / 2, [c, c, accent()]); }
  if (on && peek(iso).tasks.every(t => t.done)) setTimeout(() => dayDone(undo), 500);
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return render();
  el.classList.add("just", "done");
  clearTimeout(renderT); renderT = setTimeout(render, 620);
}
/* Does a change, saves, redraws and offers Undo. */
function change(msg, fn) { const [, steps] = act(fn); if (!steps.length) return render(); save(); render(); toast(msg, undoing(steps)); }
function tick(iso, i, v, from) { const t = day(iso).tasks[i], [, steps] = act(() => { finish(D, t, v); if (t.sub && v) t.sub.forEach(s => s.done = true); }); celebrate(t, v, iso, undoing(steps), from); }
function subTick(iso, i, j, v) {
  const t = day(iso).tasks[i], was = t.done, [, steps] = act(() => { t.sub[j].done = v; const all = t.sub.every(s => s.done); if (all !== was) finish(D, t, all); });
  if (t.done && !was) celebrate(t, true, iso, undoing(steps)); else { save(); render(); toast(`${v ? "Done" : "Not done"}: ${t.sub[j].text}`, undoing(steps)); }
}
function resTick(iso, i, j, v) { const x = day(iso).tasks[i].res[j]; change(`${v ? "Opened" : "Not opened"}: ${x.text}`, () => x.done = v); }
function foldAll(v) { peek(cur).tasks.forEach(t => fold.set(`day:s:${t.id}`, v)); render(); }

function openStep(key) {
  adding = key; const [id, j] = key.split("#"); fold.set(`day:s:${id}`, true); render();
  const e = document.getElementById("ns-" + (j ?? -1)); e?.focus(); e?.setSelectionRange(e.value.length, e.value.length);
}
function saveStep(i, j) {
  const e = document.getElementById("ns-" + j), v = e.value.trim(); if (!v) return;
  const t = day(cur).tasks[i], p = parseItem(v);
  if (j < 0) e.value = ""; else adding = null;        // a new step: stays open for the next one
  change(j < 0 ? "Step added" : "Step changed", () => { t.sub ||= []; if (j < 0) { t.sub.push({...p, done: false}); if (t.done) setDone(t, false); } else t.sub[j] = {...p, done: t.sub[j].done}; });
}
function delStep(i, j) {
  const t = day(cur).tasks[i], [, steps] = act(() => { t.sub.splice(j, 1); if (!t.sub.length) delete t.sub; });
  adding = null; save(); render();
  toast("Step removed", undoing(steps));
}
function del(i) { const [, steps] = act(() => day(cur).tasks.splice(i, 1)); save(); render(); toast("Task deleted", undoing(steps)); }
/* Moves a task to another day, with everything in it. A day that already has the same task keeps its own, and this one is marked as moved on. */
function moveDay(iso, id, to) {
  const i = day(iso).tasks.findIndex(t => t.id === id), t = day(iso).tasks[i]; if (!t || to === iso) return; const name = near(to), later = to > iso;
  if (peek(to).tasks.some(x => sameTask(x, t))) { const [, steps] = act(() => t.carried = true); save(); render(); return toast(`${Day(to)} already has this task`, undoing(steps)); }
  day(to); const nid = to + "-m" + Date.now(), [, steps] = act(() => { day(iso).tasks.splice(i, 1); t.origin ||= t.id; if (later) { t.carries = carries(t) + 1; t.text = markCarried(t.text); } t.id = nid; setDone(t, false); delete t.start; day(to).tasks.unshift(t); });
  const timer = (k, from, now) => { if (F?.id === from) { F.iso = k; F.id = now; keepF(); } }; timer(to, id, nid);      // a running timer goes along
  save(); render(); toast(`Moved to ${name}`, () => { if (revert(D, steps) === false) return false; timer(iso, nid, id); });
}
function moveNext(i) { moveDay(cur, day(cur).tasks[i].id, addDays(cur, 1)); }
function carry() {
  const iso = cur, nx = addDays(iso, 1), n = carryOver(iso, nx, "You pressed Carry unfinished in the night review");
  if (!n) return toast("Nothing new to carry: the next day already has every unfinished task");
  save(); render(); toast(`${plural(n.count, "task")} carried to ${nice(nx, SHORT)}`, () => undoLog(n.id));
}
function addDl() {
  const d = $("#dd").value, e = $("#dt"), t = e.value.trim(); if (!t) return e.focus(); if (!d) return $("#dd").focus();
  const area = $("#dtr").value; e.value = ""; change("Deadline added for " + nice(d, SHORT), () => D.deadlines.push({id: "d-" + Date.now().toString(36), date: d, text: t, track: area}));
}
function delDl(k) { const [, steps] = act(() => D.deadlines.splice(k, 1)); save(); render(); toast("Deadline deleted", undoing(steps)); }
function cyclePriority(kind, k) { const x = (kind === "goal" ? gm().goals : D.deadlines)[k], n = PRIORITIES[(PRIORITIES.indexOf(x.priority || "") + 1) % 4]; change(n ? `Priority: ${n}` : "Priority removed", () => { if (n) x.priority = n; else delete x.priority; }); }
function setTheme(v) {           // the new theme opens as a circle from the theme switch
  const go = () => { applyTheme(v); render(); };
  localStorage.setItem("planner-theme", v);
  document.startViewTransition && !calm() ? document.startViewTransition(go) : go();
}

const PALETTES = ["nova", "aurora", "midnight", "orchid", "ember", "plum"];
function setPalette(v) { document.documentElement.dataset.palette = v; localStorage.setItem("planner-palette", v); setTheme("dark"); }

/* ---------- events: one listener each, dispatched on data-act / data-edit / data-form ---------- */
const CLICK = {
  ...FOCUS_CLICK, ...AUTO_CLICK, ...DAY_CLICK, ...RESCUE_CLICK, ...GOAL_CLICK, ...SMART_CLICK, ...EASE_CLICK, "colour": d => setPalette(d.v), "fx": d => window.Scene?.set(d.v), "palette": openPalette, "find": d => findOnDay(d.iso, d.id), "find-dl": d => findDeadline(+d.k),
  "view": d => setView(d.v), "theme": d => setTheme(d.v), "open-day": d => openDay(d.iso), "go": d => openDay(addDays(cur, +d.n)),
  ...THOUGHT_CLICK, ...SETUP_CLICK, "fold-all": d => foldAll(!!d.v), "carry": carry,
  "energy": d => { const r = day(cur).review; change(`Energy: ${d.n} of 5`, () => r.energy = +d.n); },
  "step-open": d => openStep(d.key), "step-close": () => { adding = null; render(); }, "step-save": d => saveStep(+d.i, +d.j), "step-del": d => delStep(+d.i, +d.j),
  "move": d => moveNext(+d.i), "del": d => del(+d.i),
  "pick": d => { cur = d.iso; render(); if (innerWidth < 1180) $(".panel").scrollIntoView({behavior: calm() ? "auto" : "smooth", block: "start"}); },
  "mon": d => { mon = +d.n ? shiftMonth(mon, +d.n) : todayISO().slice(0, 7); if (!+d.n) cur = todayISO(); enter(); },
  "prio": d => cyclePriority(d.kind, +d.k), "dl-del": d => delDl(+d.k),
};
const CHANGE = {
  "auto-set": async (d, v) => { const was = structuredClone(D.settings); await setAuto(d.k, v); const steps = changes(was, D.settings, ["settings"]); toast(`${AUTO[d.k][0]}: ${v ? "on" : "off"}`, () => { if (revert(D, steps) === false) return false; if (autoDlg().open) drawAuto(); }); }, "focus-step": (d, v) => focusStep(+d.j, v),
  "tick": (d, v) => tick(d.iso, +d.i, v), "step": (d, v) => subTick(d.iso, +d.i, +d.j, v), "res": (d, v) => resTick(d.iso, +d.i, +d.j, v),
  "dl": (d, v) => { const x = D.deadlines[+d.k]; change(`${v ? "Done" : "Not done"}: ${x.text}`, () => x.done = v); },
  "goal-num": (d, v, e) => setGoal(+d.i, Math.max(0, Math.min(gm().goals[+d.i].target, Math.floor(+e.value) || 0))),
  "goal-all": (d, v) => setGoal(+d.i, v ? gm().goals[+d.i].target : 0), "goal-count": (d, v) => setGoal(+d.i, v ? +d.n + 1 : +d.n),
  "goal-step": (d, v) => goalStep(+d.i, +d.j, v), "week-step": (d, v) => weekStep(+d.i, +d.j, v), "week-tick": (d, v) => weekTick(+d.i, d.k, v),
};
const EDIT = {                   // field -> [read, write]
  task: [d => splitTitle(day(cur).tasks[+d.i].text)[0], (d, v) => { const t = day(cur).tasks[+d.i], more = splitTitle(t.text)[1]; if (v) { v += more ? " — " + more : ""; t.text = CARRIED.test(t.text) ? markCarried(v) : v; } else renderPending = true; }],
  focus: [() => peek(cur).focus, (d, v) => day(cur).focus = v],
  name: [() => D.settings.name, (d, v) => { if (v) D.settings.name = v; else renderPending = true; }],
  wins: [() => peek(cur).review.wins, (d, v) => day(cur).review.wins = v],
  slipped: [() => peek(cur).review.slipped, (d, v) => day(cur).review.slipped = v],
  practice: [() => peek(cur).review.practice, (d, v) => { day(cur).review.practice = v; setTimeout(runAuto, 900); }],
};
document.addEventListener("click", e => {
  const s = e.target.closest("summary[data-fold]"); if (s) fold.set(s.dataset.fold, !s.parentNode.open);
  const b = e.target.closest("button[data-act], .arc[data-act]"); if (b && D) CLICK[b.dataset.act]?.(b.dataset, b);
});
document.addEventListener("change", e => { const b = e.target; if (b.type === "checkbox" || b.dataset.act === "goal-num") CHANGE[b.dataset.act]?.(b.dataset, b.checked, b); });
document.addEventListener("submit", e => { e.preventDefault(); ({task: addTask, dl: addDl, ...GOAL_FORMS, ...EASE_FORMS})[e.target.dataset.form]?.(e.target); });
document.addEventListener("focusout", e => {
  const el = e.target.closest?.("[data-edit]"); if (!el || !D || !el.isConnected) return;
  const [read, write] = EDIT[el.dataset.edit], v = (el.value ?? el.innerText).trim(), old = String(read(el.dataset) ?? "").replace(CARRIED, "");
  if (v !== old) { const [, steps] = act(() => write(el.dataset, v)); save(); if (steps.length) toast("Text changed", undoing(steps)); }
  if (renderPending) { clearTimeout(renderT); renderT = setTimeout(render, 250); }     // after the click that took focus away
});
document.addEventListener("keydown", e => {
  const el = e.target;
  if (el.dataset?.enter === "step-save") { if (e.key === "Enter") saveStep(+el.dataset.i, +el.dataset.j); else if (e.key === "Escape") CLICK["step-close"](); }
  else if (el.isContentEditable && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); el.blur(); }
});
// keep the dial's hand and "today" in step with the clock while the page stays open
let shownDay = todayISO();
setInterval(() => {
  if (!D || document.hidden || document.querySelector("dialog[open]") || menuOpen() || document.activeElement?.closest?.(".field")) return;
  const t = todayISO(); if (t !== shownDay) { if (cur === shownDay) cur = t; shownDay = t; }
  if (view === "home" || view === "day") render();
}, 6e4);
load();
