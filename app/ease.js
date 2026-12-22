"use strict";
/* ease.js: the parts that keep the controls few. Menus (More, Settings), moving a task, its time, the Done button at the top, and the first-run guide.
   Every menu is a native popover: Escape or a click outside closes it, and the keyboard returns to the button that opened it. Loaded before app.js. */

/* ---------- menus ---------- */
let menuFrom = null, menuWas = null;      // the button that opened the menu; the menu that was open when its own button was pressed again
const menuOpen = () => document.querySelector(".menu:popover-open");
function openMenu(el, btn) {
  if (menuWas === el) { menuWas = null; return; }                              // a second press on its own button only closes it
  const from = btn.closest(".menu") ? menuFrom : btn; menuOpen()?.hidePopover(); menuFrom = from; from?.focus({preventScroll: true});
  el.showPopover(); placeMenu(); from?.setAttribute("aria-expanded", "true"); el.querySelector("button:not(:disabled), input")?.focus({preventScroll: true});
}
function placeMenu() {            // under its button, or above it when there is no room; always inside the window
  const el = menuOpen(); if (!el) return; const r = menuFrom?.isConnected ? menuFrom.getBoundingClientRect() : {left: 16, right: 16, top: 80, bottom: 80}, w = el.offsetWidth, h = el.offsetHeight, W = document.documentElement.clientWidth;
  el.style.left = Math.max(8, Math.min(W - w - 8, r.right - w < 8 ? r.left : r.right - w)) + "px"; el.style.top = Math.max(8, r.bottom + 6 + h < innerHeight - 8 ? r.bottom + 6 : r.top - 6 - h > 8 ? r.top - 6 - h : innerHeight - h - 8) + "px";
}
const mi = (icon, text, data, note = "") => `<button type="button" class="mi" ${attrs(data)}>${ic(icon)}<span>${text}${note ? `<small>${note}</small>` : ""}</span></button>`;
const menu = (id, label, items) => `<div id="${esc(id)}" class="menu" popover role="dialog" aria-label="${esc(label)}">${items.filter(Boolean).join("")}</div>`;
const taskMenu = (iso, t, i, fixed) => menu("tm-" + t.id, "More for " + title(t), [mi("plus", "Add a step", {act: "step-open", key: t.id}),
  ...(t.done || t.carried ? [] : [mi("next", "Move", {act: "move-open", iso, id: t.id}), mi("clock", "Change time and length", {act: "time-open", iso, id: t.id}), fixed && mi("x", "Remove the time", {act: "untime", id: t.id})]), mi("trash", "Delete", {act: "del", i})]);
const dayMenu = n => menu("day-more", "More for this page", [...(n ? [mi("down", "Show all steps", {act: "fold-all", v: 1}), mi("right", "Hide all steps", {act: "fold-all", v: ""})] : []), mi("next", "Open tomorrow", {act: "open-day", iso: addDays(todayISO(), 1)}),
  mi("gear", "Theme and effects", {act: "menu", menu: "settings"}), mi("bolt", "Automations", {act: "auto-open"}), mi("spark", "Show the guide again", {act: "guide"})]);
const reviewMenu = () => menu("rv-more", "More for the night review", [mi("edit", "Fill in from the day", {act: "draft"}, "Writes what got done and what slipped"), mi("next", "Carry unfinished to next day", {act: "carry"}, "Copies every unfinished task")]);

/* ---------- moving a task: one press on Move, one on the place ---------- */
function openMove(iso, id, btn) {
  const t = findTask(iso, id), el = document.getElementById("move"); if (!t) return;
  const today = logicalDay(), tom = addDays(today, 1), n = minsLeft(t), when = a => span(a, a + n / 60), load = k => { const m = loadOf(peek(k).tasks); return m ? `${duration(m)} planned` : "Nothing planned"; };
  const free = iso < today ? null : nextFree(iso, n, id), eve = iso < today ? null : nextFree(iso, n, id, 18.5), here = iso === today ? "today" : "this day", at = a => ({act: "move-to", iso, id, a}), to = k => ({act: "move-to", iso, id, to: k});
  el.innerHTML = `<p class="menu-h">Move “${soft(title(t))}”</p>${[iso < today ? "" : free == null ? `<p class="menu-n">No free ${duration(n)} ${here} before ${hm(dayEnd())}.</p>` : mi("clock", `Next free slot ${here}`, at(free), when(free)), eve != null && eve !== free ? mi("moon", iso === today ? "Tonight" : "That evening", at(eve), when(eve)) : "",
    iso === today ? "" : mi("sun", "Today", to(today), load(today)), iso === tom ? "" : mi("next", "Tomorrow", to(tom), load(tom))].join("")}
    <p class="menu-h">Pick a day</p><div class="m-days">${Array.from({length: 7}, (_, i) => addDays(today, i + 2)).filter(k => k !== iso).slice(0, 6).map(k => `<button type="button" class="btn" ${attrs(to(k))} aria-label="${nice(k)}, ${load(k).toLowerCase()}">${nice(k, {weekday: "short"})} ${noon(k).getDate()}</button>`).join("")}</div>
    <form class="m-date" data-form="move-date" data-iso="${iso}" data-id="${esc(id)}"><label>Another date<input class="field" type="date" name="to" min="${today}" required></label><button class="btn">Move</button></form>`;
  el.setAttribute("aria-label", "Move this task"); openMenu(el, btn);
}
function openTime(iso, id, btn) {
  const t = findTask(iso, id), el = document.getElementById("move"); if (!t) return; const x = planOf(iso).blocks.find(y => y.t.id === id);
  el.innerHTML = `<p class="menu-h">Time for “${soft(title(t))}”</p><form class="m-time" data-form="task-time" data-iso="${iso}" data-id="${esc(id)}"><label>Start<input class="field" type="time" name="start" value="${x ? hhmm(x.a) : ""}" required></label><label>Minutes<input class="field" type="number" name="mins" min="5" max="720" step="5" value="${t.mins || 15}" required></label><button class="btn">Save</button></form>`;
  el.setAttribute("aria-label", "Change the time"); openMenu(el, btn);
}

/* ---------- Done, next to the big task ---------- */
let doneAt = 0;
async function nowDone(iso, id, btn) { // the same as the check on its card. A running timer is stopped and its time kept, like "Task done" in the timer.
  if (Date.now() - doneAt < 900) return; doneAt = Date.now(); const from = btn.getBoundingClientRect();     // a double click must not finish the next task too
  if (F?.id === id) await endFocus(false); const i = day(iso).tasks.findIndex(t => t.id === id); if (i >= 0 && !day(iso).tasks[i].done) tick(iso, i, true, from);
}

/* ---------- the guide: three steps that point at the real controls. It never blocks the page. ---------- */
const GUIDE = [
  [() => document.querySelector(".now [data-fk=now-go]") || document.querySelector(".now"), "This is what to do now", "Press Start to begin with a timer, or Done when it is finished."],
  [() => document.querySelector(".add-line"), "Add a task by typing", "Write it with a day, a time and a length, like “OS lab tomorrow 5pm 90m”. You see what it understood before you add it."],
  [() => document.querySelector("#app [data-act=rescue-open]") || document.querySelector("[data-fk=rv]") || document.querySelector(".review h2"), "When the day gets too full", "“Rescue my day” appears and proposes a plan that fits. In the evening, the one-minute review does the same for tomorrow."],
];
let guideAt = -1, guideFrom = null;
const gbox = () => document.getElementById("guide");
function startGuide(byYou = true) {
  localStorage.setItem("planner-guide", "1"); guideFrom = byYou ? menuFrom : null;
  if (view !== "day" || cur !== logicalDay()) openDay(logicalDay()); guideStep(0, byYou);
}
function guideStep(n, focus) {
  guideAt = n; const g = gbox(), [, h, text] = GUIDE[n], last = n + 1 === GUIDE.length; if (!g.matches(":popover-open")) g.showPopover();      // shown first, so a screen reader reads out what is put in
  g.firstElementChild.innerHTML = `<p class="g-n">Step ${n + 1} of ${GUIDE.length}</p><h2 id="g-h">${h}</h2><p>${text}</p><div class="row"><button class="btn" data-act="guide-next">${last ? "Got it" : "Next"}</button>${last ? "" : `<button class="btn soft" data-act="guide-skip">Skip</button>`}</div>`;
  GUIDE[n][0]()?.scrollIntoView({block: "center", behavior: "instant"}); placeGuide(); if (focus) g.querySelector("button")?.focus({preventScroll: true});
}
function placeGuide() {           // also after every redraw, because the control it points at is a new element then
  if (guideAt < 0) return; const g = gbox(), to = view === "day" && GUIDE[guideAt][0](); if (!to) return endGuide();
  document.querySelectorAll(".g-on").forEach(e => e === to || e.classList.remove("g-on")); to.classList.add("g-on");
  const r = to.getBoundingClientRect(), w = g.offsetWidth, h = g.offsetHeight, below = r.bottom + 14 + h < innerHeight - 8, x = Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, r.left));
  g.style.left = x + "px"; g.style.top = Math.max(8, Math.min(innerHeight - h - 8, below ? r.bottom + 14 : r.top - 14 - h)) + "px"; g.dataset.side = below ? "below" : "above"; g.style.setProperty("--tip", Math.max(18, Math.min(w - 18, r.left + Math.min(r.width / 2, 60) - x)) + "px");
}
function endGuide() {
  if (guideAt < 0) return; guideAt = -1; const g = gbox(), keys = g.contains(document.activeElement); document.querySelectorAll(".g-on").forEach(e => e.classList.remove("g-on")); if (g.matches(":popover-open")) g.hidePopover();
  if (keys) (guideFrom?.isConnected ? guideFrom : document.querySelector("#app [data-fk=day-more]") || document.getElementById("app")).focus({preventScroll: true});
}
/* By itself only once, when the page has settled. Not for test browsers. */
function firstGuide() {
  if (navigator.webdriver || localStorage.getItem("planner-guide")) return;
  if (!D || document.hidden || document.documentElement.classList.contains("opening") || document.querySelector("dialog[open]") || menuOpen() || document.activeElement?.closest?.(".field, [data-edit]")) return setTimeout(firstGuide, 700); startGuide(false);
}
addEventListener("load", () => setTimeout(firstGuide, 2500));

/* ---------- wiring ---------- */
const EASE_CLICK = {
  "menu": (d, b) => openMenu(document.getElementById(d.menu), b), "move-open": (d, b) => openMove(d.iso, d.id, b), "time-open": (d, b) => openTime(d.iso, d.id, b),
  "move-to": d => d.to ? moveDay(d.iso, d.id, d.to) : setTime(d.iso, d.id, +d.a), "now-done": (d, b) => nowDone(d.iso, d.id, b),
  "guide": () => startGuide(), "guide-next": () => guideAt + 1 < GUIDE.length ? guideStep(guideAt + 1, true) : endGuide(), "guide-skip": endGuide,
};
const EASE_FORMS = {
  "move-date": f => { const to = f.to.value; menuOpen()?.hidePopover(); if (to) moveDay(f.dataset.iso, f.dataset.id, to); },
  "task-time": f => { const a = clockHours(f.start.value), n = Math.max(5, Math.min(720, +f.mins.value || 15)); menuOpen()?.hidePopover(); if (a != null) setTime(f.dataset.iso, f.dataset.id, a, n); },
};
document.addEventListener("pointerdown", e => { const m = menuOpen(); menuWas = m && menuFrom?.contains(e.target) ? m : null; }, true);
document.addEventListener("click", e => {                  // a choice closes its menu first, so the redraw is not held back; Settings and a menu that leads to another one stay
  const b = e.target.closest?.(".menu:popover-open button[data-act]"); if (b && !b.closest(".seg, .swatches") && !["menu", "move-open", "time-open"].includes(b.dataset.act)) b.closest(".menu").hidePopover();
}, true);
document.addEventListener("toggle", e => {
  if (!e.target.matches?.(".menu") || e.newState !== "closed" || menuOpen()) return;
  document.querySelectorAll("[aria-haspopup][aria-expanded]").forEach(b => b.removeAttribute("aria-expanded")); if (renderPending) render();
}, true);
document.addEventListener("keydown", e => {
  const m = menuOpen(); menuWas = null;
  if (m && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) && !e.target.matches("input")) {
    const l = [...m.querySelectorAll("button:not(:disabled), input")].filter(x => x.checkVisibility()), i = l.indexOf(document.activeElement); e.preventDefault();
    l[e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length]?.focus();
  }
  if (e.key === "Escape" && !m && guideAt >= 0 && !document.querySelector("dialog[open]")) endGuide();
  const undo = TOAST.matches(".on") && TOAST.querySelector("button");
  if (undo && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !e.target.closest?.("input:not([type=checkbox]), textarea, [contenteditable]")) { e.preventDefault(); undo.click(); }
});
const follow = () => { placeMenu(); placeGuide(); }; addEventListener("scroll", follow, {passive: true}); addEventListener("resize", follow);
