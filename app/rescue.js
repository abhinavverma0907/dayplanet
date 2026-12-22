"use strict";
/* Rescue my day: shows the proposal from rescue() in core.js, lets you change any row, applies it in one go, and can undo it.
   Order: opening · the proposal · drawing · applying. Loaded before app.js; uses its helpers only when called. */

/* ---------- opening ---------- */
let R = null;                     // {iso, force: your choices, contest: keep the contest free, shown: what is on screen}
const rdlg = () => document.getElementById("rescue");
const overNow = () => D && isOver(planOf(logicalDay()));
function openRescue() {
  const iso = logicalDay(); if (!overNow()) return toast("Everything left today fits. Nothing to rescue.");
  R = {iso, force: {}, contest: false}; drawRescue(); rdlg().showModal();
}
setInterval(() => { if (R && rdlg().open && !document.hidden) drawRescue(); }, 3e4);      // time passes while you decide

/* ---------- the proposal ---------- */
const contestNow = () => { const p = planOf(R.iso); return groupsOn(R.iso).map(g => { const a = hoursOn(R.iso, g.start * 1000); return {g, a, b: a + g.pick.mins / 60}; }).find(x => x.b > p.now && x.a < p.end); };
function proposal() {
  const p = planOf(R.iso), c = R.contest && contestNow(), days = Array.from({length: 7}, (_, i) => { const k = addDays(R.iso, i + 1); return {iso: k, tasks: peek(k).tasks}; });
  return rescue(peek(R.iso).tasks, {iso: R.iso, now: p.now, end: p.end, days, deadlines: D.deadlines, force: R.force, running: F?.iso === R.iso ? F.id : "", blocked: c ? [[Math.max(c.a, p.now), c.b]] : []});
}
const stamp = x => JSON.stringify(x.rows.map(r => [r.id, r.kind, r.a == null ? "" : hhmm(r.a), r.mins, r.to]));
const dayName = iso => iso === addDays(todayISO(), 1) ? "tomorrow" : nice(iso, SHORT);
function reason(r, iso = R.iso) {
  const [code, x] = r.why, end = hm(dayEnd());
  const say = ([c, v]) => ({due: () => `${v.date === iso ? "Deadline today" : `Deadline ${dayName(v.date)}`}: ${v.text}`, quick: () => `Only ${duration(v)}`, begun: () => "You already started it", tired: () => `Already carried over ${v} times`, next: () => `Its next part is planned for ${dayName(v)}`, fits: () => "It fits", fixed: () => "You gave it this time", running: () => "You are working on it", yours: () => "Your choice",
    gap: () => "Uses the time that is left", nearly: () => "Nearly fits, so do most of it", again: () => `${dayName(v)[0].toUpperCase() + dayName(v).slice(1)} already has it`, noroom: () => `No room before ${end}`, late: () => `No room before ${end}, and this is after its deadline`, least: () => "Every day this week is full. This is the lightest one"})[c]();
  const more = [r.kind === "short" ? `${r.cut ? `First ${r.cut} of ${plural(r.steps, "step")}` : `${duration(r.mins)} of it`} today. The rest, ${duration(r.rest)}, moves to ${dayName(r.to)}` : "", r.kind === "keep" && r.a == null || r.kind === "short" && r.a == null ? `Doesn't fit before ${end}` : "", r.after ? `Its next part comes first, on ${dayName(r.next)}` : "", r.kind === "move" && !r.full ? `That day then has ${duration(r.load)}` : ""];
  return [say([code, x]), ...more].filter(Boolean).join(". ") + ".";
}

/* ---------- drawing ---------- */
const CHOICE = {keep: "Today", short: "Part today", move: "Move", skip: "Skip"}, GROUP = {keep: "Do today", short: "Do part of it today", move: "Move to another day", skip: "Skip today"};
/* Two bars on one scale: the work as it stands, and as proposed. The line is where your day ends. */
function bars(x, p) {
  const scale = Math.max(x.before / 60, p.end - p.now, .25), at = h => (100 * Math.min(1, h / scale)).toFixed(2) + "%", seg = (r, a, m) => `<i style="--k:${esc(track(r.t.track).color)};left:${at(a)};width:calc(${at(m / 60)} - 2px)"></i>`;
  let sum = 0; const old = [...x.rows].sort((a, b) => a.i - b.i).map(r => { const s = seg(r, sum / 60, r.left); sum += r.left; return s; }).join(""), end = at(Math.max(0, p.end - p.now)), room = Math.max(0, p.end - p.now) / scale;
  return `<div class="r-bars" aria-hidden="true"><span>Before</span><div>${old}<u style="left:${end}"></u></div><span>After</span><div>${x.rows.filter(r => r.a != null).map(r => { const a = Math.max(0, r.a - p.now); return seg(r, a, (r.b - Math.max(r.a, p.now)) * 60); }).join("")}<u style="left:${end}"></u><em style="${room > .5 ? `right:calc(100% - ${end})` : `left:${end}`}">${hm(p.end)}</em></div></div>`;
}
function drawRescue(note = "") {
  const d = rdlg(), keep = document.activeElement?.dataset?.fk, top = d.querySelector(".r-list")?.scrollTop || 0, x = proposal(), p = planOf(R.iso), c = contestNow(), n = k => x.rows.filter(r => r.kind === k).length;
  R.shown = stamp(x);
  const old = r => { const b = p.blocks.find(y => y.t.id === r.id); return `${duration(r.left)}${b ? b.auto ? "" : `, ${span(b.a, b.b)}` : ", no room"}`; }, now = r => r.a != null ? span(r.a, r.b) : r.to && r.kind === "move" ? nice(r.to, SHORT) : r.kind === "skip" ? "Not today" : "No room";
  const row = r => `<li data-kind="${r.kind}" style="--k:${esc(track(r.t.track).color)}"><div class="r-t"><b>${soft(title(r.t))}</b><p class="r-when"><span>${old(r)}</span>${ic("next")}<strong>${now(r)}</strong></p><small>${esc(reason(r))}</small></div>
    ${r.t.id === F?.id && r.why[0] === "running" ? "" : `<div class="seg" role="group" aria-label="${esc(title(r.t))}">${r.can.map(k => `<button data-act="rescue-set" data-id="${esc(r.id)}" data-v="${k}" data-fk="rs${esc(r.id)}${k}" aria-pressed="${r.kind === k}">${CHOICE[k]}</button>`).join("")}</div>`}</li>`;
  const result = x.over ? `<strong class="bad">Still ${duration(Math.round(x.over))} too much. Move or shorten one more.</strong>` : x.after ? `This plan is ${duration(Math.round(x.after))} and ends by ${hm(x.until)}.` : "Nothing more today. Rest.";
  d.innerHTML = `<div class="p-box r-box"><header><div><h2 id="r-title">Rescue my day</h2><p class="sub">${duration(x.before)} of work, ${x.room ? `${duration(x.room)} left` : `and it is past ${hm(p.end)}`}. ${result}</p></div>${iconBtn("x", "Close", {act: "rescue-close"})}</header>
    ${bars(x, p)}${c ? `<label class="r-contest"><input type="checkbox" class="switch" role="switch" data-act="rescue-contest" data-fk="r-contest" ${R.contest ? "checked" : ""}><span>I'm doing the contest: keep ${span(Math.max(c.a, p.now), c.b)} free</span></label>` : ""}
    <div class="r-list" tabindex="-1">${Object.keys(GROUP).filter(n).map(k => `<h3>${GROUP[k]}<small>${n(k)}</small></h3><ul>${x.rows.filter(r => r.kind === k).map(row).join("")}</ul>`).join("")}</div>
    <footer><p role="status">${esc(note)}</p>${Object.keys(R.force).length ? `<button class="btn soft" data-act="rescue-reset" data-fk="r-reset">Reset choices</button>` : ""}<button class="btn" data-act="rescue-close">Not now</button><button class="btn primary" data-act="rescue-apply" data-fk="r-apply">Apply</button></footer></div>`;
  d.querySelector(".r-list").scrollTop = top; if (keep) d.querySelector(`[data-fk="${CSS.escape(keep)}"]`)?.focus({preventScroll: true});
}

/* ---------- applying ---------- */
function applyPlan() {
  if (!overNow() || logicalDay() !== R.iso) { rdlg().close(); return toast("Everything left today fits now. Nothing was changed."); }
  const x = proposal(); if (stamp(x) !== R.shown) return drawRescue("The plan was updated, because time passed or a task changed. Check it, then apply.");
  const {iso} = R, n = k => x.rows.filter(r => r.kind === k).length, went = x.rows.filter(r => r.kind !== "keep" || !r.fixed).map(r => ({text: `${title(r.t)}: ${{keep: () => r.a != null ? `today, ${span(r.a, r.b)}` : "today, no free time", short: () => `${duration(r.mins)} today, ${duration(r.rest)} on ${nice(r.to, SHORT)}`, move: () => `moved to ${nice(r.to, SHORT)}`, skip: () => "skipped today"}[r.kind]()}`, why: reason(r)}));
  x.rows.forEach(r => r.to && day(r.to));        // days are made first, so an undo never removes a day
  const stampId = Date.now(), e = auto("rescue", `${duration(x.before)} of work was left and ${x.room ? `only ${duration(x.room)}` : "no time"}. You approved this plan`, () => {
    applyRescue(x.rows, iso, day, (k, i) => `${k}-r${stampId}${i}`);
    return `Day rescued: ${[n("keep") && `${n("keep")} kept`, n("short") && `${n("short")} shortened`, n("move") && `${n("move")} moved`, n("skip") && `${n("skip")} skipped`].filter(Boolean).join(", ")}`;
  });
  window.Scene?.rescue({iso, rows: x.rows.map(r => ({id: r.id, kind: r.kind, to: r.to, color: track(r.t.track).color}))});
  e.items = went; R = null; rdlg().close(); save(); openDay(iso); toast(e.text, () => undoLog(e.id));
}
const RESCUE_CLICK = {
  "rescue-open": openRescue, "rescue-close": () => rdlg().close(), "rescue-apply": applyPlan, "rescue-reset": () => { R.force = {}; drawRescue(); rdlg().querySelector("[data-fk=r-apply]").focus(); },
  "rescue-set": d => { R.force[d.id] = d.v; drawRescue(); },
};
rdlg().addEventListener("change", e => { if (e.target.dataset.act === "rescue-contest") { R.contest = e.target.checked; drawRescue(); } });
rdlg().addEventListener("click", e => { if (e.target === rdlg()) rdlg().close(); });
