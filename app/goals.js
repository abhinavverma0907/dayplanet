"use strict";
/* Goals and months: the Goals page, "Schedule it", the goal editor, weekly topics, and starting a new month.
   Order: which month · numbers · cards · page · schedule it · editor · topics · new month. Loaded before app.js; uses its helpers only when called. */

/* ---------- which month ---------- */
let gid = "";                     // the month shown on Goals and Insights; "" = the current one
const gm = () => D.months?.[gid] || D.month;
const allMonths = () => [D.month, ...Object.values(D.months || {})].sort((a, b) => a.id.localeCompare(b.id));
const nowMonth = () => logicalDay().slice(0, 7);
const monthEnded = () => nowMonth() > D.month.id && monthOpen();     // Goals and Home then ask to start the next one
const monthOpen = () => { const n = monthAfter(D.month.id); return !D.months?.[n] && (nowMonth() > D.month.id || logicalDay() > isoPlus(monthEnd(D.month.id), -7)) ? n : ""; };     // from a week before the end
function monthNav(main = true) {     // main: planning the next month may be the filled button of the page
  const l = allMonths(), i = l.indexOf(gm()), next = gm() === l.at(-1) && monthOpen();
  return l.length < 2 && !next ? "" : `<div class="row">${l[i - 1] ? `<button class="btn" data-act="goal-month" data-id="${l[i - 1].id}" data-fk="gm-">${ic("left")}${monthName(l[i - 1].id)}</button>` : ""}${l[i + 1] ? `<button class="btn" data-act="goal-month" data-id="${l[i + 1].id}" data-fk="gm+">${monthName(l[i + 1].id)}${ic("right")}</button>` : ""}${next ? `<button class="btn ${main && !monthEnded() ? "primary" : ""}" data-act="month-plan" data-fk="gmn">Plan ${monthName(next)}</button>` : ""}</div>`;
}

/* ---------- numbers ---------- */
function goalVal(g, m = gm()) {
  if (g.auto && cfs && !g.frozen) {
    const [y, mo] = m.id.split("-").map(Number), from = Math.max(new Date(D.settings.cfStart + "T00:00:00"), new Date(y, mo - 1, 1)) / 1000, end = new Date(y, mo, 1) / 1000;
    if (g.auto === "cfSolvedMonth") return cfs.solved.filter(t => t >= from && t < end).length;
    if (g.auto === "cfRounds") return cfs.rounds;
    if (g.auto === "cfRating") return cfs.rating;
  }
  return g.value ?? 0;
}
const goalPct = g => Math.min(100, Math.round(100 * goalVal(g) / g.target));
const waiting = g => g.auto && !cfs && !g.frozen;
const goalDone = g => !waiting(g) && goalVal(g) >= g.target;
function goalPace(g) { const p = planOf(logicalDay()); return pace(goalVal(g), g.target, gm().id, logicalDay(), p.when === "live" && p.room >= 60); }
function goalStatus(g) {
  if (waiting(g)) return ["Waiting for Codeforces", "calm"]; if (goalDone(g)) return ["Completed", "done"]; if (g.auto === "cfRating") return ["In progress", "cool"];
  const p = goalPct(g), late = p + 10 < goalPace(g).gone; return !p ? ["Not started", late ? "warm" : "calm"] : late ? ["Behind pace", "warm"] : ["On pace", "cool"];
}
/* Days that can still take work for the shown month: from today to its last day. */
function goalDays() {
  const m = gm(), today = logicalDay(), out = []; for (let k = m.id + "-01" > today ? m.id + "-01" : today; k <= monthEnd(m.id); k = addDays(k, 1)) { const p = k === today ? planOf(k) : null; out.push({iso: k, tasks: peek(k).tasks, ...(p ? {now: p.now} : {})}); }
  return out;
}
const openTasks = f => goalDays().reduce((n, d) => n + sum(d.tasks.filter(t => !t.done && !t.carried), f), 0);
/* How much of what is left already sits in your days: linked problems, and work scheduled from here. */
function goalPlanned(g) {
  if (g.auto === "cfSolvedMonth") return openTasks(t => (t.goal === g.id ? t.units || 0 : 0) + (t.sub || []).filter(s => !s.done && problemId(s.link)).length);
  return g.auto === "cfRating" ? 0 : openTasks(t => t.goal === g.id ? t.units || 1 : 0);
}
const UNIT = {cfSolvedMonth: "problem", cfRounds: "round"};
const nextRated = () => groupsOf(contests).filter(x => x.rated === true && x.start * 1000 > Date.now())[0];

/* ---------- cards ---------- */
const prioBtn = (x, data) => `<button class="prio ${x.priority || "none"}" title="Click to change priority" data-fk="pr${esc(Object.values(data).join("|"))}" ${attrs(data)}><i></i><i></i><i></i>${x.priority ? x.priority[0].toUpperCase() + x.priority.slice(1) : "Set"} priority</button>`;
function goalAction(g) {         // what to do next about a goal: [text, button]
  if (waiting(g)) return ["", ""]; const x = goalPace(g), id = `data-id="${esc(g.id)}"`;
  if (g.auto === "cfRating") { const c = nextRated(), k = c && isoOf(new Date(c.start * 1000)); return [`${x.left} points to go. ${c ? `Next round rated for you: ${nice(k, SHORT)}` : "No rated round is announced yet"}`, c ? `<button class="btn" data-act="open-day" data-iso="${k}">Open that day</button>` : ""]; }
  if (!x.days) return [`${x.left} left when the month ended`, ""];
  if (g.steps) {                 // steps whose work already seems to be in a day
    const days = goalDays(), has = new Set(days.flatMap(d => d.tasks.filter(t => t.goal === g.id && !t.done && !t.carried).map(t => t.step))), todo = g.steps.filter(s => !s.done).map(s => s.text), like = matchSteps(todo.filter(s => !has.has(s)), g.track, days, gm().id), n = todo.filter(s => has.has(s) || like.get(s)).length;
    return [`<b>${x.left} left, ${rateText(x)}</b>${n ? `<br>${n === x.left ? "Every step seems to be in your plan already" : `${n} ${n === 1 ? "seems" : "seem"} to be in your plan already`}` : ""}`, `<button class="btn ${n === x.left ? "soft" : ""}" data-act="goal-schedule" ${id} data-fk="gs${esc(g.id)}">${ic("cal")}${n === x.left ? "Check the plan" : "Schedule it"}</button>`];
  }
  const had = goalPlanned(g), rest = x.left - had, text = `<b>${x.left} left, ${rateText(x)}</b>${had ? `<br>${rest > 0 ? `${had} already in your plan, ${rest} still to schedule` : "All of it is already in your plan"}` : ""}`;
  return [text, rest > 0 ? `<button class="btn" data-act="goal-schedule" ${id} data-fk="gs${esc(g.id)}">${ic("cal")}Schedule ${had ? `the other ${rest}` : "it"}</button>` : ""];
}
function goalCard(g, i) {
  const v = goalVal(g), p = goalPct(g), [st, tone] = goalStatus(g), x = goalPace(g), [text, btn] = goalAction(g), mark = !waiting(g) && g.auto !== "cfRating" && x.gone > 0 && x.gone < 100, due = Math.round(x.due);
  return `<article class="goal" data-gid="${esc(g.id)}" style="--k:${esc(track(g.track).color)}"><div class="goal-top">${badge(g.track)}<span class="pill ${tone}">${st}</span></div><h3>${soft(g.text)}</h3>
    <div class="meter" role="img" aria-label="${v} of ${g.target}${mark ? `. An even pace would be at ${due} today` : ""}"><p>${num("goal:" + g.id, v)}<span>of ${g.target}</span></p><div class="paced" ${mark ? `style="--at:${x.gone.toFixed(1)}%"` : ""}>${bar("goalbar:" + g.id, p)}${mark ? `<small>Pace today: ${due}</small>` : ""}</div></div>
    ${text ? `<p class="goal-next">${text}</p>` : ""}${btn}
    ${g.auto ? "" : g.steps ? `<ul class="items one">${g.steps.map((s, j) => item(s, s.text, {act: "goal-step", i, j})).join("")}</ul>` : g.target <= 12 ? `<p class="sub">Tick one for each that is done</p><div class="row">${Array.from({length: g.target}, (_, n) => tap(n < v, `${n + 1} of ${g.target}`, {act: "goal-count", i, n})).join("")}</div>` : `<label class="row">Done so far<input class="field short" type="number" min="0" max="${g.target}" value="${v}" data-act="goal-num" data-i="${i}" data-fk="gn${i}"></label>`}
    <footer>${prioBtn(g, {act: "prio", kind: "goal", k: i})}<span class="row">${g.auto ? "" : `<label class="all">${check(false, "Whole goal done", {act: "goal-all", i})}All done</label>`}${iconBtn("edit", "Edit goal: " + g.text, {act: "goal-edit", id: g.id, fk: "ge" + g.id}, "", "Edit")}</span></footer></article>`;
}
function doneGoals(l) {
  return l.length ? `<details class="dl-group goals-done" ${isOpen("goals:done", false) ? "open" : ""}><summary class="slot" data-fold="goals:done">${ic("check")}Completed<small>${plural(l.length, "goal")}</small>${ic("down")}</summary><ul>${l.map(([g, i]) => `<li style="--k:${esc(track(g.track).color)}">${g.auto ? `<span class="tick-ic">${ic("check")}</span>` : tap(true, "Whole goal done: " + g.text, {act: "goal-all", i})}<span>${soft(g.text)}</span><b>${goalVal(g)} of ${g.target}</b>${iconBtn("edit", "Edit goal: " + g.text, {act: "goal-edit", id: g.id, fk: "ge" + g.id}, "", "Edit")}</li>`).join("")}</ul></details>` : "";
}
function dlCard(x) {
  const k = D.deadlines.indexOf(x), [n, tone] = countdown(x.date, x.done);
  return `<li class="dl ${x.done ? "done" : ""} ${tone}" data-tid="dl${k}" style="--k:${esc(track(x.track).color)}">${tap(x.done, "Done: " + x.text, {act: "dl", k}, "big")}<time datetime="${x.date}"><b>${noon(x.date).getDate()}</b>${nice(x.date, {month: "short"})}</time>
    <div><p>${soft(x.text)}</p><div class="row">${badge(x.track)}${prioBtn(x, {act: "prio", kind: "dl", k})}</div></div><em class="pill ${tone}">${n}</em>${iconBtn("trash", "Delete deadline: " + x.text, {act: "dl-del", k}, "", "Delete")}</li>`;
}

/* ---------- the page ---------- */
function weekCard(w, i) {
  const r = weekRange(w.dates, gm().id), t = logicalDay(), now = r && t >= r[0] && t <= r[1];
  const a = w.steps ? w.steps.filter(x => x.done).length : 0, b = (w.steps || []).length;
  return `<article class="card wk ${now ? "now" : ""}"><header><h3>${esc(w.dates)}</h3><span class="row">${now ? `<span class="pill cool">This week</span>` : ""}<small>${a} of ${b}</small>${iconBtn("plus", "Add a topic for " + w.dates, {act: "topic-add", i, fk: "wa" + i}, "", "Add")}</span></header>${bar("wk:" + gm().id + i, b ? Math.round(100 * a / b) : 0)}<ul class="items one">${w.steps.map((x, j) => `<li class="item ${x.done ? "done" : ""}" style="--k:${esc(track(x.track).color)}">${tap(x.done, x.text, {act: "week-step", i, j})}<span class="item-t"><span>${soft(x.text)}<small>${esc(track(x.track).name)}</small></span></span><span class="item-tools">${iconBtn("x", "Remove topic: " + x.text, {act: "topic-del", i, j}, "", "Remove")}</span></li>`).join("") || `<li class="item"><span class="item-t">No topics yet</span></li>`}</ul></article>`;
}
function renderGoals() {
  const m = gm(), G = m.goals.map((g, i) => [g, i]), full = G.filter(([g]) => goalDone(g)), rank = x => ["high", "medium", "low"].indexOf(x.priority) + 1 || 4, warm = g => goalStatus(g)[1] === "warm" ? 0 : 1;
  const open = G.filter(([g]) => !goalDone(g)).sort(([a, i], [b, j]) => warm(a) - warm(b) || rank(a) - rank(b) || i - j), late = open.filter(([g]) => !warm(g)).length, days = m.id === nowMonth() ? goalDays().length : 0;
  const all = D.deadlines.slice().sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b)), up = all.filter(x => !x.done && daysUntil(x.date) >= 0), past = all.filter(x => !x.done && daysUntil(x.date) < 0), done = all.filter(x => x.done);
  const group = (title, l, key, open) => l.length ? `<details class="dl-group" ${isOpen(key, open) ? "open" : ""}><summary class="slot" data-fold="${key}">${title}<small>${l.length}</small>${ic("down")}</summary><ul class="dls">${l.map(dlCard).join("")}</ul></details>` : "";
  const lede = [`${full.length} of ${plural(G.length, "goal")} complete`, late ? `${late} behind` : "", days ? `${plural(days, "day")} left in ${monthName(m.id)}, today included` : ""].filter(Boolean).join(", ") + ".";
  return `<header class="page goals-head"><div><p class="date">${esc(m.title)}</p><h1>Goals <em>&amp; deadlines</em></h1><p class="lede">${lede}</p></div>${monthNav()}</header>
    ${nowMonth() > D.month.id && monthOpen() ? `<div class="alert">${ic("cal")}<span><b>${monthName(D.month.id)} is over</b>Start ${monthName(monthOpen())}: unfinished goals can come along.</span><button class="btn primary" data-act="month-plan">Start ${monthName(monthOpen())}</button></div>` : ""}
    <section><header class="bar-head"><h2>Goals</h2><button class="btn ${monthEnded() || monthNav().includes("primary") ? "" : "primary"}" data-act="goal-edit" data-id="" data-fk="ge-new">${ic("plus")}Add goal</button></header>
      ${open.length ? `<div class="goals">${open.map(([g, i]) => goalCard(g, i)).join("")}</div>` : G.length ? empty("Every goal is complete", "Add another one, or enjoy it.") : empty("No goals yet", "Add the first one for this month.")}${doneGoals(full)}</section>
    ${cfs ? `<p class="cf-line">${ic("cup")}<span>Codeforces: <b>${cfs.rating}</b> ${esc(cfs.rank)}, <b>${goalVal({auto: "cfSolvedMonth"})}</b> solved in ${monthName(m.id)}, <b>${cfs.solved.length}</b> in total, <b>${cfs.rounds}</b> rated rounds</span></p>` : ""}
    <section class="card"><header><h2>Deadlines</h2></header>
      <form class="add add-line" data-form="dl"><span class="add-ic">${ic("flag")}</span><input id="dt" data-keep class="field" type="text" placeholder="Add a deadline" aria-label="Deadline"><input id="dd" data-keep class="field" type="date" aria-label="Date"><select id="dtr" data-keep class="field" aria-label="Area">${trackOptions()}</select><button class="btn">Add deadline</button></form>
      ${runway(up)}
      ${all.length ? group("Upcoming", up, "dl:up", true) + group("Date passed", past, "dl:past", true) + group("Done", done, "dl:done", false) : empty("No deadlines", "Add the first one above.")}</section>
    <section><header class="bar-head"><h2>Weekly topics</h2></header><div class="weeks">${m.weeks.map(weekCard).join("")}</div></section>`;
}

/* ---------- the dialog: used by Schedule it, the editor, topics and the new month ---------- */
const gdlg = () => document.getElementById("goal-box");
function openBox(draw) { draw(); if (!gdlg().open) gdlg().showModal(); }
const boxHead = (h, sub) => `<header><div><h2 id="gb-title">${h}</h2>${sub ? `<p class="sub">${sub}</p>` : ""}</div>${iconBtn("x", "Close", {act: "box-close"})}</header>`;
function drawBox(html) {
  const d = gdlg(), key = d.contains(document.activeElement) ? document.activeElement.dataset.fk : "", top = d.querySelector(".r-list")?.scrollTop || 0; d.innerHTML = html;
  const l = d.querySelector(".r-list"); if (l) l.scrollTop = top; if (key) d.querySelector(`[data-fk="${CSS.escape(key)}"]`)?.focus({preventScroll: true});
}
gdlg().addEventListener("click", e => { if (e.target === gdlg()) gdlg().close(); });
gdlg().addEventListener("change", e => { const d = e.target.dataset; if (d.act === "sched-row") { S.off[d.k] = !e.target.checked; drawSchedule(); } if (d.act === "sched-per") { S.per = Math.min(240, Math.max(5, +e.target.value || 30)); drawSchedule(); } if (e.target.name === "kind") kindFields(); });

/* ---------- schedule it ---------- */
let S = null;                     // {id, per: minutes each, off: {row: true when unticked}, shown}
function problemMins() {         // how long a linked problem gets in your own plan
  let n = 0, m = 0; for (const d of goalDays()) for (const t of d.tasks) { const k = (t.sub || []).filter(s => problemId(s.link)).length; if (k) { n += k; m += t.mins || 0; } }
  return n ? Math.max(10, Math.round(m / n / 5) * 5) : 30;
}
function goalPlan() {            // {rows: [{k, iso, head, sub, on, task}], note}
  const g = gm().goals.find(x => x.id === S.id), days = goalDays(), x = goalPace(g), end = dayEnd(), need = x.left - goalPlanned(g), base = {track: g.track, goal: g.id, slot: "Any gap", done: false}, full = (n, iso) => `That day then has ${duration(n)}`;
  if (g.auto === "cfRounds") {
    const has = new Set(days.flatMap(d => d.tasks.map(t => t.contest))), l = groupsOf(contests).filter(c => c.rated === true && c.start * 1000 > Date.now() && isoOf(new Date(c.start * 1000)).slice(0, 7) === gm().id && !has.has(c.start));
    const rows = l.map((c, n) => { const iso = isoOf(new Date(c.start * 1000)), h = hoursOn(iso, c.start * 1000), text = groupName({...c, all: [c.pick]}); return {k: "c" + c.start, iso, head: text, sub: `${span(h, h + c.pick.mins / 60)}. ${full(loadOf(peek(iso).tasks) + c.pick.mins)}`, on: !(S.off["c" + c.start] ?? n >= need), task: {...base, text, slot: slotOf(h), start: hhmm(h), mins: c.pick.mins, units: 1, contest: c.start, link: `https://codeforces.com/contests/${c.pick.id}?locale=en`}}; });
    const on = rows.filter(r => r.on).length; return {g, rows, note: !l.length ? `No round rated for you is announced before ${nice(monthEnd(gm().id), SHORT)}.` : on < need ? `${plural(need - on, "round")} still missing. New ones are announced about two weeks ahead.` : ""};
  }
  if (g.steps) {
    const has = new Set(days.flatMap(d => d.tasks.filter(t => !t.done && !t.carried && t.goal === g.id).map(t => t.step))), todo = g.steps.filter(s => !s.done && !has.has(s.text)), seen = matchSteps(todo.map(s => s.text), g.track, days, gm().id), on = s => !(S.off[s.text] ?? !!seen.get(s.text));
    const put = new Map(spreadSteps(todo.filter(on).map(s => s.text), S.per, days, gm().id, end).map(r => [r.text, r]));
    const rows = todo.map(s => { const r = put.get(s.text), like = seen.get(s.text); return {k: s.text, iso: r?.iso || "", head: s.text, sub: [r ? r.iso ? `${nice(r.iso, SHORT)}. ${full(r.load)}${r.late ? ". Its own date has passed or was full" : ""}` : "No day has room for it" : "", like ? `Looks planned already: ${nice(like.iso, SHORT)}, ${title(like.t)}` : ""].filter(Boolean).join(". "), on: on(s), task: {...base, text: s.text, mins: S.per, step: s.text}}; });
    const no = rows.filter(r => r.on && !r.iso).length; return {g, rows, note: no ? `${plural(no, "step")} won't fit under 8 hours a day.` : ""};
  }
  const use = days.filter(d => !S.off[d.iso]), r = spreadUnits(need, S.per, use, end), got = new Map(r.rows.map(q => [q.iso, q])), word = UNIT[g.auto] || "part", name = splitTitle(g.text)[0];
  const rows = days.map(d => { const q = got.get(d.iso), n = q?.n || 0; return {k: d.iso, iso: n ? d.iso : "", head: nice(d.iso, SHORT), sub: n ? `${plural(n, word)}, ${duration(q.mins)}. ${full(q.load)}` : S.off[d.iso] ? "Left out" : takes(d, S.per, end) ? "Not needed" : `No room: ${duration(loadOf(d.tasks))} planned${d.now != null ? " and the day is nearly over" : ""}`, on: !S.off[d.iso] && n > 0, fixed: !S.off[d.iso] && !n, task: {...base, text: g.auto ? `CF: ${plural(n, "extra problem")} — for the goal “${name}”` : `${name}: ${plural(n, "part")}`, mins: n * S.per, units: n}}; });
  return {g, rows, note: r.missing ? `${plural(r.missing, word)} won't fit under 8 hours a day. ${need - r.missing ? "Schedule the rest, or lower the target." : "Free up a day first, or lower the target."}` : ""};
}
function openSchedule(id) { const g = gm().goals.find(x => x.id === id); if (!g) return; S = {id, per: g.auto === "cfSolvedMonth" ? problemMins() : g.steps ? 60 : 30, off: {}}; openBox(drawSchedule); }
const schedStamp = x => JSON.stringify(x.rows.filter(r => r.on && r.iso).map(r => [r.iso, r.task.text, r.task.mins]));
function drawSchedule(msg = "") {
  const x = goalPlan(), use = x.rows.filter(r => r.on && r.iso), n = sum(use, r => r.task.units || 1), word = UNIT[x.g.auto] || (x.g.steps ? "step" : "part"); S.shown = schedStamp(x);
  drawBox(`<div class="p-box r-box">${boxHead("Schedule it", esc(x.g.text))}
    ${x.g.auto === "cfRounds" ? "" : `<label class="s-per">Minutes for each ${word}<input class="field short" type="number" min="5" max="240" step="5" value="${S.per}" data-act="sched-per" data-fk="sched-per"></label>`}
    <div class="r-list" tabindex="-1"><ul class="s-rows">${x.rows.map(r => `<li class="${r.on && r.iso ? "" : "off"}"><label><input type="checkbox" data-act="sched-row" data-k="${esc(r.k)}" data-fk="sr${esc(r.k)}" ${r.on ? "checked" : ""} ${r.fixed ? "disabled" : ""}><span><b>${esc(r.head)}</b><small>${esc(r.sub)}</small></span></label></li>`).join("")}</ul></div>
    <footer><p role="status">${esc(msg || x.note)}</p><button class="btn" data-act="box-close">Not now</button><button class="btn primary" data-act="sched-apply" data-fk="sa" ${n ? "" : "disabled"}>${n ? `Add ${plural(n, word)}` : "Nothing to add"}</button></footer></div>`);
}
function applySchedule() {
  const x = goalPlan(); if (schedStamp(x) !== S.shown) return drawSchedule("Your days changed, so this was updated. Check it, then add.");
  const use = x.rows.filter(r => r.on && r.iso), p = goalPace(x.g), n = sum(use, r => r.task.units || 1), word = UNIT[x.g.auto] || (x.g.steps ? "step" : "part"); use.forEach(r => day(r.iso));
  const e = auto("goal", `${p.left} left, ${rateText(p)}. You approved these days`, () => { use.forEach((r, i) => day(r.iso).tasks.push({id: `${r.iso}-g${Date.now()}${i}`, ...r.task})); return `Scheduled ${plural(n, word)} for “${x.g.text}”`; });
  e.items = use.map(r => ({text: `${nice(r.iso, SHORT)}: ${bare(r.task.text)}`, why: r.sub + "."})); S = null; gdlg().close(); save(); render(); toast(`${plural(n, word)} scheduled over ${plural(new Set(use.map(r => r.iso)).size, "day")}`, () => undoLog(e.id));
}

/* ---------- goal editor ---------- */
let G_ID = "";
const KINDS = [["steps", "A list of steps"], ["count", "A number I update"], ["cfSolvedMonth", "Codeforces: problems solved this month"], ["cfRounds", "Codeforces: rated rounds in total"], ["cfRating", "Codeforces: rating"]];
function kindFields() { const f = gdlg().querySelector("form"), k = f.kind.value; f.steps.closest("label").hidden = k !== "steps"; f.target.closest("label").hidden = k === "steps"; }
function openGoal(id) {
  G_ID = id; const g = gm().goals.find(x => x.id === id) || {text: "", track: Object.keys(D.tracks)[0], target: 1, steps: []}, kind = g.auto || (g.steps ? "steps" : "count"), opt = (l, v) => l.map(([a, b]) => `<option value="${esc(a)}" ${a === v ? "selected" : ""}>${esc(b)}</option>`).join("");
  openBox(() => { drawBox(`<form class="p-box r-box g-form" data-form="goal">${boxHead(id ? "Edit goal" : "New goal", esc(gm().title))}<div class="r-list">
    <label>Goal<input class="field" name="text" type="text" value="${esc(g.text)}" autocomplete="off" autofocus></label>
    <div class="two"><label>Area<select class="field" name="track">${opt(Object.entries(D.tracks).map(([k, t]) => [k, t.name]), g.track)}</select></label><label>Priority<select class="field" name="priority">${opt([["", "None"], ["high", "High"], ["medium", "Medium"], ["low", "Low"]], g.priority || "")}</select></label></div>
    <label>Measured by<select class="field" name="kind">${opt(KINDS, kind)}</select></label>
    <label>Target<input class="field" name="target" type="number" min="1" step="1" value="${g.target}"></label>
    <label>Steps, one per line<textarea class="field" name="steps" rows="7">${esc((g.steps || []).map(s => s.text).join("\n"))}</textarea></label></div>
    <footer><p role="alert"></p>${id ? `<button type="button" class="btn soft" data-act="goal-del">Delete</button>` : ""}<button type="button" class="btn" data-act="box-close">Cancel</button><button class="btn primary">${id ? "Save" : "Add goal"}</button></footer></form>`); kindFields(); });
}
function saveGoal() {
  const f = gdlg().querySelector("form"), text = f.text.value.trim(), kind = f.kind.value, lines = [...new Set(f.steps.value.split("\n").map(s => s.trim()).filter(Boolean))], target = kind === "steps" ? lines.length : Math.floor(+f.target.value), say = (m, el) => { f.querySelector("[role=alert]").textContent = m; el.focus(); };
  if (!text) return say("Write the goal first.", f.text); if (kind === "steps" && !lines.length) return say("Add at least one step.", f.steps); if (!(target >= 1)) return say("The target must be 1 or more.", f.target);
  const id = G_ID, [, steps] = act(() => {
    let g = gm().goals.find(x => x.id === id); if (!g) gm().goals.push(g = {id: "g-" + Date.now().toString(36)}); const old = new Map((g.steps || []).map(s => [s.text, s])), v = g.value || 0;
    Object.assign(g, {track: f.track.value, text, target}); if (f.priority.value) g.priority = f.priority.value; else delete g.priority; delete g.auto; delete g.steps; delete g.frozen;
    if (kind === "steps") { g.steps = lines.map(t => old.get(t) || {text: t, done: false}); g.value = g.steps.filter(s => s.done).length; } else if (kind === "count") g.value = Math.min(v, target); else { g.auto = kind; delete g.value; }
  });
  gdlg().close(); save(); render(); toast(id ? "Goal saved" : "Goal added", undoing(steps));
}
function delGoal() { const [, steps] = act(() => gm().goals.splice(gm().goals.findIndex(g => g.id === G_ID), 1)); gdlg().close(); save(); render(); toast("Goal deleted", undoing(steps)); }
function setGoal(i, v) { const g = gm().goals[i]; change(`${splitTitle(g.text)[0]}: ${v} of ${g.target}`, () => { g.value = v; if (g.steps) g.steps.forEach(s => s.done = v > 0); }); }
function goalStep(i, j, v) { const g = gm().goals[i]; change(`${v ? "Done" : "Not done"}: ${g.steps[j].text}`, () => { g.steps[j].done = v; g.value = g.steps.filter(s => s.done).length; }); }

/* ---------- weekly topics ---------- */
function weekStep(i, j, v) { const s = gm().weeks[i].steps[j]; change(`${v ? "Done" : "Not done"}: ${s.text}`, () => s.done = v); }
function weekTick(i, k, v) { const w = gm().weeks[i]; change(`${v ? "Done" : "Not done"}: ${w[k]}`, () => (w.done ||= {})[k] = v); }
let topicWeek = 0;
function openTopic(i) { topicWeek = i; openBox(() => drawBox(`<form class="p-box r-box g-form" data-form="topic">${boxHead("Add a topic", esc(gm().weeks[i].dates))}<div class="r-list"><label>Topic<input class="field" name="text" type="text" autocomplete="off" autofocus></label><label>Area<select class="field" name="track">${trackOptions()}</select></label></div><footer><p role="alert"></p><button type="button" class="btn" data-act="box-close">Cancel</button><button class="btn primary">Add topic</button></footer></form>`)); }
function saveTopic() {
  const f = gdlg().querySelector("form"), text = f.text.value.trim(); if (!text) { f.querySelector("[role=alert]").textContent = "Write the topic first."; return f.text.focus(); }
  const [, steps] = act(() => (gm().weeks[topicWeek].steps ||= []).push({track: f.track.value, text, done: false})); gdlg().close(); save(); render(); toast("Topic added", undoing(steps));
}
function delTopic(i, j) { const [, steps] = act(() => gm().weeks[i].steps.splice(j, 1)); save(); render(); toast("Topic removed", undoing(steps)); }

/* ---------- a new month ---------- */
let M = null;                     // the draft while its dialog is open
function openMonth() {
  if (D.month.goals.some(waiting)) return toast("Codeforces numbers haven't loaded yet. Try again in a moment.");
  M = draftMonth(D.month, g => goalVal(g, D.month)); const over = nowMonth() >= M.id;
  openBox(() => drawBox(`<form class="p-box r-box g-form" data-form="month">${boxHead(`${over ? "Start" : "Plan"} ${M.title}`, `Choose what comes along from ${monthName(D.month.id)}. ${over ? `${monthName(D.month.id)} is kept, with its numbers as they are now.` : `It takes over on 1 ${monthName(M.id)}.`}`)}
    <div class="r-list"><ul class="s-rows">${M.goals.map((g, i) => `<li><input type="checkbox" name="on${i}" checked aria-label="Bring this goal"><span class="m-goal"><input class="field" type="text" name="t${i}" value="${esc(g.text)}" aria-label="Goal"><small>${esc(track(g.track).name)}${g.steps ? `, ${plural(g.steps.length, "step")} left` : ""}</small></span>${g.steps ? "" : `<label>Target<input class="field short" type="number" min="1" name="n${i}" value="${g.target}"></label>`}</li>`).join("") || `<li><span>Every goal is complete. Add new ones after this.</span></li>`}</ul></div>
    <footer><p role="alert"></p><button type="button" class="btn" data-act="box-close">Not now</button><button class="btn primary">${over ? "Start" : "Prepare"} ${monthName(M.id)}</button></footer></form>`));
}
function saveMonth() {
  const f = gdlg().querySelector("form"), goals = M.goals.map((g, i) => [g, i]).filter(([, i]) => f["on" + i].checked).map(([g, i]) => ({...g, id: `g-${Date.now().toString(36)}${i}`, text: f["t" + i].value.trim() || g.text, target: g.steps ? g.target : Math.max(1, Math.floor(+f["n" + i].value) || g.target)})), id = M.id, from = monthName(D.month.id);
  const e = auto("month", `You chose ${plural(goals.length, "goal")} to bring from ${from}`, () => { (D.months ||= {})[id] = {...M, goals}; const now = nowMonth() >= id && switchMonth(D, id, g => goalVal(g, D.month)); return `${monthName(id)} ${now ? "started" : "prepared"}`; });
  gid = nowMonth() >= id ? "" : id; M = null; gdlg().close(); save(); render(); toast(e.text, () => { gid = ""; return undoLog(e.id); });
}
function rollMonth() {           // automation: on the 1st, a prepared month takes over
  const id = nowMonth(); if (id <= D.month.id || !D.months?.[id] || D.settings.autoMonth === id || D.month.goals.some(waiting)) return null;
  D.settings.autoMonth = id; const from = monthName(D.month.id); return auto("month", `${from} is over and you had prepared ${monthName(id)}`, () => switchMonth(D, id, g => goalVal(g, D.month)) ? `${monthName(id)} started` : "");
}
const GOAL_CLICK = {
  "goal-month": d => { gid = d.id; enter(); }, "goal-schedule": d => openSchedule(d.id), "sched-apply": applySchedule, "goal-edit": d => openGoal(d.id), "goal-del": delGoal, "box-close": () => gdlg().close(),
  "topic-add": d => openTopic(+d.i), "topic-del": d => delTopic(+d.i, +d.j), "month-plan": openMonth,
};
const GOAL_FORMS = {goal: saveGoal, topic: saveTopic, month: saveMonth};
