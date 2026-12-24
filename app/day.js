"use strict";
/* The Day page: header · what to do now · dial · timeline (drag, resize, arrow keys) · contests · task list.
   All three views are drawn from one schedule, dayPlan() in core.js. Loaded before app.js; uses its helpers only when called. */

/* ---------- the schedule of a day ---------- */
const midnightOf = iso => new Date(iso + "T00:00:00").getTime();
const hoursOn = (iso, ms) => (ms - midnightOf(iso)) / 36e5;
const dayEnd = () => clockHours(D.settings.dayEnd) ?? 23.5;
function planOf(iso) {
  const h = hoursOn(iso, Date.now()), when = h >= DAY_START && h < DAY_START + 24 ? "live" : h < DAY_START ? "future" : "past";
  return dayPlan(peek(iso).tasks, {when, now: h, end: dayEnd(), at: ms => hoursOn(iso, ms)});
}
/* What to do next on a day: what is on now, then the next block, then whatever is left. */
function nextTask(iso) { const p = planOf(iso), f = s => p.blocks.find(x => x.state === s)?.t; return f("now") || f("later") || f("missed") || p.unfit[0] || null; }
const hm = h => { const m = Math.round(h * 60) % 1440; return new Date(2000, 0, 1, Math.floor(m / 60), m % 60).toLocaleTimeString("en-IN", {hour: "numeric", minute: "2-digit"}); };
function span(a, b) { const x = hm(a), y = hm(b); return (x.slice(-2) === y.slice(-2) ? x.slice(0, -3) : x) + "–" + y; }     // "9:10–9:55 pm"
const title = t => splitTitle(bare(t.text))[0];
const STATE = {done: "Done", now: "Now", later: "Planned", missed: "Not finished"};
const stateOf = (x, p) => x.auto && x.state === "later" ? "Suggested time" : x.state === "missed" && p.when === "live" ? "Past its time" : STATE[x.state];

/* ---------- header ---------- */
function dayStrip(iso) {
  return `<div class="days" role="group" aria-label="This week">${weekOf(iso).map(k => { const due = deadlinesOn(k).filter(x => !x.done && x.track !== "cf").length, n = peek(k).tasks.length;
    return `<button class="dd ${k === iso ? "sel" : ""} ${k === todayISO() ? "today" : ""}" ${k === iso ? `aria-current="date"` : ""} data-act="open-day" data-iso="${k}" data-fk="wd${k}" aria-label="${nice(k)}, ${plural(n, "task")}${due ? `, ${plural(due, "deadline")}` : ""}"><span>${nice(k, {weekday: "short"})}</span><b>${noon(k).getDate()}</b>${due ? `<i class="due-flag" title="${plural(due, "deadline")}">${due} due</i>` : ""}</button>`; }).join("")}</div>`;
}
function loadLine(p) {
  if (p.when !== "live") return p.work && p.when === "future" ? `${duration(p.work)} planned.` : "";
  if (!p.work) return peek(cur).tasks.some(t => t.done) ? "Everything is done." : "";
  const over = p.work - p.room, left = p.room ? `${duration(p.room)} until ${hm(p.end)}` : `it is past ${hm(p.end)}`;
  return `${duration(p.work)} of work left, ${left}.${over > 0 && p.room ? ` <strong>${duration(over)} too much.</strong>` : ""}`;
}

/* ---------- dial: 24 hours, noon at the top ---------- */
const DC = 210, xy = (h, r) => { const g = (h - 12) * Math.PI / 12; return `${(DC + Math.sin(g) * r).toFixed(2)} ${(DC - Math.cos(g) * r).toFixed(2)}`; };
function sector(a, b, r0, r1, gap = .025) {
  b = Math.min(b, a + 23.99); if (b - a > gap * 4) { a += gap; b -= gap; } const big = b - a > 12 ? 1 : 0;
  return `M${xy(a, r1)}A${r1} ${r1} 0 ${big} 1 ${xy(b, r1)}L${xy(b, r0)}A${r0} ${r0} 0 ${big} 0 ${xy(a, r0)}Z`;
}
function dial(iso, p) {
  const R0 = 136, R1 = 172, live = p.when === "live", open = live ? [p.now, Math.max(p.now, p.end)] : p.when === "future" ? [8, p.end] : null, blocks = lanes(p.blocks);
  const label = blocks.map(x => `${span(x.a, x.b)} ${title(x.t)}, ${stateOf(x, p).toLowerCase()}`).join(". ");
  return `<div class="dial"><svg viewBox="-14 -14 448 448" role="img" aria-label="24-hour dial. ${esc(label) || "Nothing planned"}"><defs><pattern id="gone" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V5"/></pattern></defs>
    <circle class="dl-rail" cx="${DC}" cy="${DC}" r="${(R0 + R1) / 2}" stroke-width="${R1 - R0}"/>${open && open[1] - open[0] > .02 ? `<path class="dl-open" d="${sector(...open, R0, R1, 0)}"/>` : ""}
    <circle class="dl-edge" cx="${DC}" cy="${DC}" r="${R0}"/><circle class="dl-edge" cx="${DC}" cy="${DC}" r="${R1}"/>
    ${Array.from({length: 24}, (_, h) => `<path class="dl-tick ${h % 3 ? "" : "big"}" d="M${xy(h, 178)}L${xy(h, h % 3 ? 181 : 185)}"/>`).join("")}
    ${[12, 15, 18, 21, 0, 3, 6, 9].filter(h => !live || Math.abs((h - p.now + 36) % 24 - 12) > .9).map(h => { const [x, y] = xy(h, h % 12 === 6 ? 209 : 199).split(" "); return `<text x="${x}" y="${(+y + 4).toFixed(1)}">${h % 6 ? h % 12 : `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`}</text>`; }).join("")}
    ${groupsOn(iso).map(g => { const a = hoursOn(iso, g.start * 1000); return `<path class="dl-contest" d="${sector(a, a + g.pick.mins / 60, 174, 178, 0)}"/>`; }).join("")}
    ${blocks.map((x, n) => { const w = (R1 - R0 - 6) / x.lanes, r0 = R0 + 3 + x.lane * w; return `<path class="arc ${x.state} ${x.auto ? "auto" : ""} ${carries(x.t) ? "carried" : ""}" style="--k:${esc(track(x.t.track).color)};--n:${n}" d="${sector(x.a, Math.max(x.b, x.a + .12), r0, r0 + w - (x.lanes > 1 ? 2 : 0))}" data-act="lit" data-id="${esc(x.t.id)}" data-b="${esc(x.t.id)}"/>`; }).join("")}
    ${live ? `<g class="hand"><path d="M${xy(p.now, 124)}L${xy(p.now, 184)}"/><circle cx="${xy(p.now, 184).split(" ")[0]}" cy="${xy(p.now, 184).split(" ")[1]}" r="5.5"/></g>` : ""}</svg>
    ${centre(iso, p)}</div>`;
}
/* What matters at this moment: the focus session, what is on now, or what comes next. Shown at the top of Day and Home, and shorter in the dial.
   {eye, ask, head, big, sub, tone, t}: ask is eye as the answer to "what do I do now?" (an empty eye leaves the word out of the dial); big and sub are markup; t is the task to start. */
function moment(iso, p) {
  const [a, b] = count(peek(iso)), say = (eye, head, big = "", sub = "", tone = "", t = null, ask = eye) => ({eye, ask, head, big, sub, tone, t});
  if (F && F.iso === iso && findTask(iso, F.id)) return say(F.since ? "Focusing" : "Paused", title(findTask(iso, F.id)), `<span data-focus-left>${mmss(F.total - elapsed())}</span>`, "left in this session", "on", findTask(iso, F.id));
  if (p.when !== "live") {
    const first = p.blocks[0]; if (!b) return p.when === "past" ? say("That day", "Nothing was planned") : say("Free", "Nothing planned yet");
    return p.when === "past" ? say("That day", a === b ? "Everything got done" : `${plural(b - a, "task")} left unfinished`) : say("", plural(b - a, "task"), duration(p.work), first ? `First at ${hm(first.a)}` : "", "", null, "Planned");
  }
  const on = p.blocks.find(x => x.state === "now"), next = p.blocks.find(x => x.state === "later");
  if (on) return say("Now", title(on.t), `${duration(Math.max(1, Math.round((on.b - p.now) * 60)))} left`, `Until ${hm(on.b)}`, "on", on.t, "Do this now");
  if (next) {
    const wait = Math.round((next.a - p.now) * 60);
    return next.auto && wait <= 5 ? say("Up next", title(next.t), duration(minsLeft(next.t)), "You can start now", "", next.t, "Do this now") : say("Next", title(next.t), wait < 1 ? "Now" : `In ${duration(wait)}`, span(next.a, next.b), "", next.t, "Nothing is on right now. Up next");
  }
  const n = peek(iso).tasks.filter(t => !t.done && !t.carried).length;
  if (n > 0) return say(p.room ? "No room left" : "The day is over", `${plural(n, "task")} still open`, "", p.room ? `Nothing fits before ${hm(p.end)}` : `It is past ${hm(p.end)}`);
  return b ? say("Today", "All done", "", "Enjoy the rest of it") : say("Today", "Nothing planned yet", "", "Add a task to start");
}
/* Start and Done for that task. Only one button on a page is filled: Rescue my day when there is too much work, otherwise this one. */
function nowButtons(iso, m, over) {
  if (!m.t) return ""; const at = `data-iso="${iso}" data-id="${esc(m.t.id)}"`, running = F?.id === m.t.id;
  return `<button class="btn big-btn ${over ? "" : "primary"}" ${running ? `data-act="focus-open"` : `data-act="focus-start" ${at}`} data-fk="now-go">${ic(running ? "clock" : "play")}${running ? "Open timer" : "Start"}</button><button class="btn big-btn" data-act="now-done" ${at} data-fk="now-done">${ic("check")}Done</button>`;
}
function nowBox(iso, p) {
  const m = moment(iso, p);
  return `<section class="now ${m.tone}" aria-label="What to do now" ${m.t ? `style="--k:${esc(track(m.t.track).color)}"` : ""}><p class="eye">${m.ask}</p><h2>${soft(m.head)}</h2>${m.big || m.sub ? `<p class="when">${m.big ? `<b>${m.big}</b>` : ""}${m.sub ? `<span>${m.sub}</span>` : ""}</p>` : ""}${m.t ? `<div class="row">${nowButtons(iso, m, isOver(p))}</div>` : ""}</section>`;
}
/* The middle of the dial: the state, the time and the percentage. The task itself stands next to it. With an id it describes that block instead. */
function centre(iso, p, id = "") {
  const [a, b] = count(peek(iso)), show = m => `<div class="dc ${m.tone || ""}">${m.eye ? `<small>${m.eye}</small>` : ""}${m.t && m.big ? "" : `<h2>${esc(m.head)}</h2>`}${m.big ? `<b ${m.big.replace(/ left$/, "").length > 9 ? `class="long"` : ""}>${m.big.replace(/ left$/, "")}</b>` : ""}${m.tone === "peek" ? `<span>${m.sub}</span>` : m.t && m.tone ? "<span>left</span>" : ""}${b && m.tone !== "peek" ? `<i class="dc-pct">${Math.round(100 * a / b)}%</i><em>${a} of ${b} done</em>` : ""}</div>`;
  const x = id && p.blocks.find(y => y.t.id === id), t = x?.t || id && peek(iso).tasks.find(y => y.id === id); if (!t) return show(moment(iso, p));
  return show({eye: x ? stateOf(x, p) : t.carried ? "Moved on" : `No room before ${hm(p.end)}`, head: title(t), big: x ? span(x.a, x.b) : duration(minsLeft(t)), sub: `${esc(track(t.track).name)}${x && t.mins ? `, ${duration(t.mins)}` : ""}${carries(t) ? `, carried ${carries(t) > 1 ? carries(t) + " times" : "over"}` : ""}`, tone: "peek"});
}
const LEGEND = [["now", "Now"], ["later", "Planned"], ["auto", "Suggested"], ["carried", "Carried over"], ["done", "Done"], ["missed", "Past its time"], ["contest", "Contest"]];
function legend(iso, p) {
  const has = {now: p.blocks.some(x => x.state === "now"), later: p.blocks.some(x => x.state === "later" && !x.auto), auto: p.blocks.some(x => x.state === "later" && x.auto), carried: p.blocks.some(x => x.state !== "done" && carries(x.t)), done: p.blocks.some(x => x.state === "done"), missed: p.blocks.some(x => x.state === "missed"), contest: groupsOn(iso).length};
  return `<ul class="dl-key">${LEGEND.filter(([k]) => has[k]).map(([k, n]) => `<li><i class="${k}"></i>${k === "missed" && p.when === "past" ? "Not finished" : n}</li>`).join("")}</ul>`;
}

/* ---------- timeline ---------- */
let PX = 110;                     // pixels in one hour: a 10-minute task still holds a readable line, a short evening is drawn larger
let drag = null, addTimeSet = false, lineAt = {iso: "", top: 0};
function timeline(iso, p) {
  const cs = groupsOn(iso).filter(g => !contestTasks(g).t).map(g => { const a = hoursOn(iso, g.start * 1000); return {g, a, b: a + g.pick.mins / 60}; }), live = p.when === "live", A = [...p.blocks, ...cs];
  const from = Math.max(DAY_START, Math.floor(Math.min(live ? p.now - .25 : 8, ...A.map(x => x.a)))), to = Math.min(DAY_START + 24, Math.ceil(Math.max(p.end + .25, live ? p.now + .5 : 0, ...A.map(x => x.b)))), y = h => ((h - from) * PX).toFixed(1);
  PX = Math.max(110, Math.min(160, Math.floor(360 / (to - from))));
  const block = x => { const t = x.t, fixed = x.state === "done" || p.when === "past", h = Math.max(13, (x.b - x.a) * PX - 2), c = track(t.track), when = span(x.a, x.b), line = (p.now - x.a) * PX, cross = live && h >= 56 && line > 4 && line < 52, under = cross && h > line + 52;     // the "now" line would cross the text: put the text below it, or show only the name
    return `<div class="tl-b ${x.state} ${x.auto ? "auto" : ""} ${carries(t) ? "carried" : ""} ${h < 56 ? "thin" : ""} ${h < 26 ? "tiny" : ""} ${x.lanes > 2 ? "narrow" : ""} ${cross && !under ? "name-only" : ""}" style="--k:${esc(c.color)};top:${y(x.a)}px;height:${h.toFixed(1)}px;--l:${x.lane};--ls:${x.lanes}${under ? `;padding-top:${(line + 5).toFixed(1)}px` : ""}" role="button" tabindex="0" data-b="${esc(t.id)}" data-fk="tl${esc(t.id)}" data-a="${x.a}" data-len="${x.b - x.a}" ${fixed ? "data-fixed" : ""}
      aria-label="${esc(title(t))}, ${when}, ${stateOf(x, p).toLowerCase()}.${fixed ? "" : " Up and down arrows move it by 5 minutes, with Shift they change its length."}">${fixed ? "" : `<i class="tl-grip" aria-hidden="true"></i>`}<b>${esc(title(t))}</b><span>${when}</span>${fixed ? "" : `<i class="tl-size" aria-hidden="true"></i>`}</div>`; };
  return `<div class="tl" id="tl" data-iso="${iso}" data-from="${from}" tabindex="-1"><div class="tl-in ${cs.length ? "has-c" : ""}" style="height:${y(to)}px">
    ${Array.from({length: to - from + 1}, (_, i) => from + i).map(h => `<span class="tl-h" style="top:${y(h)}px">${h === to ? "" : hm(h)}</span>`).join("")}
    ${live ? `<i class="tl-past" style="height:${y(Math.max(from, p.now))}px"></i>` : ""}<div class="tl-lane">${lanes(p.blocks).map(block).join("")}</div>
    ${cs.map(({g, a, b}) => `<div class="tl-c" style="top:${y(a)}px;height:${((b - a) * PX).toFixed(1)}px" title="${esc(g.title)}, ${span(a, b)}"><span>${esc(g.title)}</span></div>`).join("")}
    <span class="tl-end" style="top:${y(p.end)}px"><label>Day ends <input id="dend" type="time" value="${hhmm(p.end)}" aria-label="When your day ends"></label></span>
    ${live ? `<span class="tl-now" style="top:${y(p.now)}px"><b>${hm(p.now)}</b></span>` : ""}</div></div>`;
}
function settleLine() {           // after a redraw: keep the scroll position, or bring "now" into view on a new day
  const e = document.getElementById("tl"); if (!e) return;
  const now = e.querySelector(".tl-now"), first = e.querySelector(".tl-b");
  e.scrollTop = lineAt.iso === e.dataset.iso ? lineAt.top : Math.max(0, (now || first)?.offsetTop - 50 || 0);
  lineAt = {iso: e.dataset.iso, top: e.scrollTop}; e.onscroll = () => lineAt.top = e.scrollTop;
}

/* ---------- giving a task a time ---------- */
let lastSet = null;
function setTime(iso, id, a, mins, pressed = false) {   // pressed: repeated key presses count as one change for Undo
  const t = findTask(iso, id); if (!t) return;
  const was = pressed && lastSet?.pressed && lastSet.id === id && Date.now() - lastSet.at < 4000 ? lastSet.was : structuredClone(t);
  a = Math.min(DAY_START + 24 - 1 / 12, Math.max(DAY_START, a)); t.start = hhmm(a); t.slot = slotOf(a); if (mins) t.mins = mins;
  if (statedTime(t.text, t.mins)) t.text = CARRIED.test(t.text) ? markCarried(bare(t.text)) : bare(t.text);
  lastSet = {id, was, pressed, at: Date.now()}; save(); render();
  toast(`${title(t)}: ${span(a, a + (t.mins || 15) / 60)}`, undoing(changes(was, t, ["days", iso, "tasks", {id}])));
}
function earliest(iso, len) { const p = hoursOn(iso, Date.now()); return Math.max(DAY_START, p < DAY_START + 24 ? snapUp(p - len) : DAY_START); }     // a task can't end before now
function nextFree(iso, mins, skip = "", from = 8) {
  const p = planOf(iso); if (p.when === "past") return null;
  const busy = p.blocks.filter(x => (x.state === "now" || x.state === "later") && x.t.id !== skip).map(x => [x.a, x.b]);
  return firstGap(busy, mins, Math.max(from === 8 && p.when === "live" ? 0 : from, p.when === "live" ? p.now : 8), p.end);
}
const DAY_CLICK = {
  "lit": d => light(d.id), "retime": d => { const t = findTask(cur, d.id), a = t && nextFree(cur, minsLeft(t), t.id); a == null ? toast(`No free ${duration(minsLeft(t || {}))} before ${hm(dayEnd())}. Shorten or move something first.`) : setTime(cur, d.id, a); },
  "untime": d => { const t = findTask(cur, d.id); if (!t) return; const [, steps] = act(() => { delete t.start; t.text = CARRIED.test(t.text) ? markCarried(bare(t.text)) : bare(t.text); }); save(); render(); toast("Time removed. It gets a suggested time again.", undoing(steps)); },
  "contest-pick": d => pickDivision(d.start, d.id),
};
function pickDivision(start, id) { const c = contests.find(x => x.id === +id); change(`Division: ${c ? divName(c) : ""}`, () => (D.settings.contestPick ||= {})[start] = +id); }
function setDayEnd(v) { if (clockHours(v) == null) return; const [, steps] = act(() => D.settings.dayEnd = v); save(); render(); toast(`Your day now ends at ${hm(clockHours(v))}`, undoing(steps)); }

/* ---------- hover or tap: the same task lights up on the dial, the timeline and the list ---------- */
let lit = "";
function light(id) {
  if (id === lit) return; lit = id; const app = document.getElementById("app"), c = app.querySelector(".dc"); if (!c) return;
  app.querySelectorAll("[data-b], .task[data-tid]").forEach(e => e.classList.toggle("lit", !!id && (e.dataset.b || e.dataset.tid) === id)); app.querySelector(".dial").classList.toggle("some", !!id && !!app.querySelector(`.arc[data-b="${CSS.escape(id)}"]`));
  c.outerHTML = centre(cur, planOf(cur), id); window.Scene?.lit(id);
}
(() => {
  const of = e => { const x = e.target.closest?.("[data-b], .task[data-tid]"); return x ? x.dataset.b || x.dataset.tid : ""; }, dayOpen = () => D && view === "day" && !drag;
  document.addEventListener("pointerover", e => { if (e.pointerType === "mouse" && dayOpen()) light(of(e)); });
  document.addEventListener("focusin", e => { if (dayOpen() && e.target.matches?.(".tl-b")) light(e.target.dataset.b); });
  document.addEventListener("click", e => { if (dayOpen() && lit && !of(e)) light(""); });

  /* drag a block to move it, its lower edge to change its length; on touch, use the grip so the list can still scroll */
  let skipClick = false;
  document.addEventListener("pointerdown", e => {
    skipClick = false; const h = e.target.closest?.(".tl-size, .tl-grip, .tl-b"), el = h?.closest(".tl-b"); if (!el || e.button || "fixed" in el.dataset || h === el && e.pointerType !== "mouse") return;
    const line = document.getElementById("tl"); drag = {el, line, id: el.dataset.b, iso: line.dataset.iso, y: e.clientY, top: line.scrollTop, from: +line.dataset.from, a: +el.dataset.a, len: +el.dataset.len, size: h.matches(".tl-size"), moved: false};
    drag.na = drag.a; drag.nl = drag.len; el.setPointerCapture(e.pointerId); if (h !== el) e.preventDefault();
  });
  document.addEventListener("pointermove", e => {
    if (!drag) return; const d = drag, box = d.line.getBoundingClientRect(); if (!d.moved && Math.abs(e.clientY - d.y) < 4) return;
    d.moved = true; d.el.classList.add("dragging");
    if (e.clientY < box.top + 30) d.line.scrollTop -= 10; else if (e.clientY > box.bottom - 30) d.line.scrollTop += 10;
    const by = (e.clientY - d.y + d.line.scrollTop - d.top) / PX, snap = h => Math.round(h * 12) / 12;
    if (d.size) d.nl = Math.min(DAY_START + 24 - d.a, Math.max(1 / 12, snap(d.a + d.len + by) - d.a)); else d.na = Math.min(DAY_START + 24 - d.len, Math.max(earliest(d.iso, d.len), snap(d.a + by)));
    d.el.style.top = (d.na - d.from) * PX + "px"; d.el.style.height = Math.max(13, d.nl * PX - 2) + "px"; d.el.querySelector("span").textContent = span(d.na, d.na + d.nl);
  });
  const stop = keep => {
    if (!drag) return; const d = drag; drag = null; if (!d.moved) { if (renderPending) render(); return; }
    skipClick = true; if (keep && (d.na !== d.a || d.nl !== d.len)) setTime(d.iso, d.id, d.na, Math.round(d.nl * 60)); else render();
  };
  document.addEventListener("pointerup", () => stop(true)); document.addEventListener("pointercancel", () => stop(false));
  document.addEventListener("click", e => { const el = e.target.closest?.(".tl-b"); if (!el) return; if (skipClick) { skipClick = false; return; } findOnDay(cur, el.dataset.b); light(el.dataset.b); });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && drag) return stop(false); if (e.key === "Escape" && lit) light("");
    const el = e.target.closest?.(".tl-b"); if (!el || el !== e.target || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); return el.click(); }
    const n = {ArrowUp: -1, ArrowDown: 1}[e.key]; if (!n || "fixed" in el.dataset) return; e.preventDefault();
    const a = +el.dataset.a, len = +el.dataset.len, snapped = Math.round(a * 12) / 12;
    if (e.shiftKey) setTime(cur, el.dataset.b, a, Math.max(5, Math.round(len * 60) + n * 5), true); else setTime(cur, el.dataset.b, Math.min(DAY_START + 24 - len, Math.max(earliest(cur, len), snapped + n / 12)), 0, true);
  });
  document.addEventListener("change", e => { if (e.target.id === "dend") setDayEnd(e.target.value); });
})();

/* ---------- adding a task: the text is read by quick add in smart.js; the time is the next free slot unless you choose one ---------- */
let addOpen = false;               // the area, day, time and minutes fields are shown
const addDay = () => view === "home" ? logicalDay() : cur;      // the day a new task goes to, unless its text names another
function addForm(main) {           // main: adding is the one thing to do on this page, so its button is the filled one
  return `<form class="add" data-form="task"><div class="add-line"><span class="add-ic">${ic("plus")}</span><input id="nt" data-keep class="field" type="text" placeholder="Add a task, like OS lab tomorrow 5pm 90m" aria-label="New task" aria-describedby="nh" autocomplete="off"><button class="btn ${main ? "primary" : ""}">Add task</button></div>
    <div id="nh" class="add-hint" role="status"></div>
    <div class="add-more" id="add-more" ${addOpen ? "" : "hidden"}><label>Area<select id="ntr" data-keep class="field">${trackOptions()}</select></label><label>Day<input id="ndt" class="field" type="date"></label><label>Start<input id="nst" ${addTimeSet ? "data-keep" : ""} class="field" type="time"></label><label>Minutes<input id="nm" data-keep class="field" type="number" value="30" min="5" step="5"></label></div></form>`;
}

/* ---------- contests: rounds at the same time are one event ---------- */
const groupsOf = l => contestGroups(l, {rating: cfs?.rating ?? null, prefer: D.settings.cfPrefer, picks: D.settings.contestPick});
const groupsOn = iso => groupsOf(contestsOn(iso));
const divName = c => { const d = divsOf(c.name); return d.length ? "Div. " + d.join(" + ") : c.name; };
const groupName = g => g.title + (g.all.length > 1 ? ` (Div. ${g.all.flatMap(c => divsOf(c.name)).join(", ")})` : g.title === g.pick.name ? "" : ` (${divName(g.pick)})`);
function contestRow(g) {
  const h = hoursOn(cur, g.start * 1000), {t: on} = contestTasks(g), over = (g.start + g.pick.mins * 60) * 1000 < Date.now(), out = g.all.filter(c => !g.open.includes(c)).map(divName), why = g.rated ? `Rated for you at ${cfs.rating}${out.length ? `, except ${out.join(" and ")}` : ""}.` : g.rated === false ? `Not rated for you at ${cfs.rating}.` : cfs ? "The name doesn't say who is rated. Check the announcement." : "";
  return `<div class="alert contest">${ic("cup")}<span><b>Contest, ${span(h, h + g.pick.mins / 60)}</b>${esc(g.all.length > 1 ? g.title : g.pick.name)}<small>${why}</small></span>${g.open.length > 1 && !on ? `<div class="seg" role="group" aria-label="Division">${g.open.map(c => `<button data-act="contest-pick" data-start="${g.start}" data-id="${c.id}" data-fk="cp${c.id}" aria-pressed="${c === g.pick}">${esc(divName(c))}</button>`).join("")}</div>` : ""}
    ${on ? on.done ? `<span class="pill done">Done</span>` : `<span class="pill calm">Planned${g.all.length > 1 ? `, ${esc(divName(g.all.find(c => c.id === on.contest)))}` : ""}</span><button class="btn soft" data-act="contest-leave" data-start="${g.start}" data-fk="cl${g.start}">Not going</button>` : over ? "" : `<button class="btn" data-act="contest-plan" data-start="${g.start}" data-fk="cn${g.start}">Plan it</button>`}<a class="btn soft" href="https://codeforces.com/contests/${g.pick.id}?locale=en" target="_blank" rel="noopener">Open</a></div>`;
}

/* ---------- the page ---------- */
function renderDay() {
  const dd = peek(cur), p = planOf(cur), r = dd.review, nt = dd.tasks.length, at = new Map(dd.tasks.map((t, i) => [t, i])), of = s => p.blocks.filter(x => x.state === s);
  const tid = cur === todayISO() ? "Today" : cur === addDays(todayISO(), 1) ? "Tomorrow" : cur === addDays(todayISO(), -1) ? "Yesterday" : nice(cur, {weekday: "long"}), line = loadLine(p);
  const card = (t, x) => taskCard(cur, t, at.get(t), "day", true, x ? x.auto ? x.state === "done" || p.when === "past" ? "" : `Around ${hm(x.a)}` : span(x.a, x.b) : "");
  const group = (name, l, note = "") => l.length ? `<h3 class="slot">${name}<small>${plural(l.length, "task")}${note ? `, ${note}` : ""}</small></h3><div class="tasks">${l.map(x => x.t ? card(x.t, x) : card(x)).join("")}</div>` : "";
  const mins = l => duration(sum(l, x => minsLeft(x.t || x))), done = of("done");
  const notes = [nudges(cur), ...deadlinesOn(cur).map(x => `<div class="alert ${x.done ? "done" : ""}">${ic("flag")}<span><b>Deadline</b>${soft(x.text)}</span><label class="all">${check(x.done, "Deadline done: " + x.text, {act: "dl", k: D.deadlines.indexOf(x)})}Done</label></div>`), ...groupsOn(cur).map(contestRow)].filter(Boolean);
  setTimeout(() => { settleLine(); addHint(); });
  const over = isOver(p), main = !over && !moment(cur, p).t;
  return `<header class="day-top"><div class="dayhead-top"><div><p class="date">${nice(cur)}</p><h1>${tid}</h1></div>
      <div class="row">${iconBtn("left", "Previous day", {act: "go", n: -1, fk: "go-1"}, "lg", "Previous")}${cur === todayISO() ? "" : `<button class="btn" data-act="open-day" data-iso="${todayISO()}" data-fk="go0">Today</button>`}${iconBtn("right", "Next day", {act: "go", n: 1, fk: "go1"}, "lg flip", "Next")}<button class="ibtn lg" data-act="menu" data-menu="day-more" data-fk="day-more" aria-haspopup="dialog" title="More" aria-label="More for this page">${ic("more")}<span>More</span></button>${dayMenu(nt)}</div></div>
      ${dayStrip(cur)}</header>
    <section class="cockpit">${nowBox(cur, p)}<div class="cp-dial">${dial(cur, p)}${legend(cur, p)}</div><div class="cp-line">${line ? `<div class="load"><p>${line}</p>${over ? `<button class="btn primary" data-act="rescue-open" data-fk="rescue">Rescue my day</button>` : ""}</div>` : ""}${timeline(cur, p)}${p.when === "past" || !p.blocks.length ? "" : `<p class="tl-hint">Drag a task to move it. Drag its lower edge to change its length.</p>`}</div></section>
    <div class="focus" contenteditable="plaintext-only" role="textbox" aria-label="Focus for the day" data-edit="focus" data-ph="What matters most this day?">${esc(dd.focus)}</div>
    ${notes.length ? `<div class="alerts">${notes.join("")}</div>` : ""}
    <section class="list" aria-label="Tasks"><header class="bar-head"><h2>Tasks</h2></header>${addForm(main)}
      ${group("Now", of("now"))}${group(p.when === "past" ? "Not finished" : "Past its time", of("missed"), p.when === "past" ? "" : "find each one a new time")}${group(p.when === "live" ? "Next" : "Planned", of("later"), of("later").length ? mins(of("later")) : "")}${group(`No room before ${hm(p.end)}`, p.unfit, p.unfit.length ? mins(p.unfit) : "")}${group("Moved to another day", p.moved.filter(t => !t.dropped))}${group("Dropped", p.moved.filter(t => t.dropped))}
      ${!nt ? empty("Nothing planned yet", "Add a task above to plan this day.") : dd.tasks.every(t => t.done || t.carried) && done.length ? empty("Everything is ticked off", "Fill in the night review while it's fresh.") : ""}
      ${done.length ? `<details class="done-box" ${isOpen("done:" + cur, true) ? "open" : ""}><summary class="slot" data-fold="done:${cur}">${ic("check")}Done<small>${plural(done.length, "task")}</small>${ic("down")}</summary><div class="tasks">${done.map(x => card(x.t, x)).join("")}</div></details>` : ""}</section>
    <section class="card review"><header><h2>Night review</h2><div class="row">${cur === logicalDay() && nt ? `<button class="btn" data-act="review-open" data-fk="rv">${r.at ? "Review again" : "One-minute review"}</button>` : ""}<button class="btn soft" data-act="menu" data-menu="rv-more" data-fk="rv-more" aria-haspopup="dialog" aria-label="More for the night review">${ic("more")}More</button>${reviewMenu()}</div></header>
      <div class="two"><label>What got done<textarea class="field" data-edit="wins" placeholder="Wins, big or small">${esc(r.wins)}</textarea></label><label>What slipped, and why<textarea class="field" data-edit="slipped" placeholder="Be honest, keep it short">${esc(r.slipped)}</textarea></label></div>
      <div class="row wide"><div class="row"><span class="lab">Energy, from 1 (low) to 5 (high)</span><div class="seg" role="group" aria-label="Energy, 1 to 5">${[1, 2, 3, 4, 5].map(n => `<button data-act="energy" data-n="${n}" data-fk="en${n}" aria-pressed="${r.energy === n}">${n}</button>`).join("")}</div></div>
      ${practice() ? `<label class="row"><span class="lab">${esc(practice())}, best score</span><input class="field short" type="text" inputmode="numeric" data-edit="practice" value="${esc(r.practice)}"></label>` : ""}</div></section>`;
}
