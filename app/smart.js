"use strict";
/* The planner's suggestions that need your yes: quick add, contest mode, tasks that keep slipping, learned durations, the evening review.
   The rules are in core.js; this file asks, shows the result first, and applies it through auto(), so each one is logged with a reason and an undo.
   One dialog, #smart, serves the contest, the slipping task and the review. X is what it shows. Loaded before app.js. */

/* ---------- the dialog ---------- */
let X = null;                     // {kind, draw, ...choices}
const sdlg = () => document.getElementById("smart");
function openSmart(x) { X = x; x.draw(); if (!sdlg().open) sdlg().showModal(); }
function drawSmart(h, sub, body, foot, note = "") {      // keeps the focus and the scroll position between redraws
  const d = sdlg(), key = d.contains(document.activeElement) ? document.activeElement.dataset.fk : "", top = d.querySelector(".r-list")?.scrollTop || 0;
  d.innerHTML = `<div class="p-box r-box"><header><div><h2 id="s-title">${h}</h2><p class="sub">${sub}</p></div>${iconBtn("x", "Close", {act: "smart-close"})}</header><div class="r-list" tabindex="-1">${body}</div><footer><p role="status">${esc(note)}</p>${foot}</footer></div>`;
  d.querySelector(".r-list").scrollTop = top; if (key) d.querySelector(`[data-fk="${CSS.escape(key)}"]`)?.focus({preventScroll: true});
}
function closeSmart(msg, id) { X = null; sdlg().close(); save(); render(); toast(msg, id && (() => undoLog(id))); }
/* Day names by the planner's day, so at 12:30 am "tomorrow" is still the day you wake up to. */
const near = iso => { const d = logicalDay(); return iso === d ? "today" : iso === addDays(d, 1) ? "tomorrow" : nice(iso, SHORT); };
const Day = iso => { const s = near(iso); return s[0].toUpperCase() + s.slice(1); };
const nextDays = (iso, n = 7) => Array.from({length: n}, (_, i) => { const k = addDays(iso, i + 1); return {iso: k, tasks: peek(k).tasks}; });
const seg = (label, act, list, on) => `<div class="seg" role="group" aria-label="${esc(label)}">${list.map(([v, n]) => `<button data-act="${act}" data-v="${esc(v)}" data-fk="${act}${esc(v)}" aria-pressed="${String(v) === String(on)}">${esc(n)}</button>`).join("")}</div>`;
const line = (t, now, why = "", side = "") => `<li style="--k:${esc(track(t.track).color)}"><div class="r-t"><b>${soft(title(t))}</b>${now ? `<p class="r-when"><strong>${now}</strong></p>` : ""}${why ? `<small>${esc(why)}</small>` : ""}</div>${side}</li>`;

/* ---------- quick add ---------- */
let hand = {};                    // what you set yourself in the add form: {track, day, mins, raw, est}; quick add leaves those alone
function resetAdd() { hand = {}; addTimeSet = addOpen = false; }
function readAdd() {              // the add form as it would be saved
  const v = $("#nt").value.trim(), p = parseItem(v), here = addDay(), live = here === logicalDay(), q = hand.raw || !p.text ? {text: p.text, date: "", start: null, mins: null, evening: false} : quickAdd(p.text, {today: logicalDay(), now: live ? hoursOn(here, Date.now()) : -1});
  return {...q, link: p.link, day: hand.day || q.date || here, took: q.text !== p.text, guess: v ? guessTrack(q.text, learnWords(D.days, D.tracks)) : ""};
}
function addHint() {
  const f = document.getElementById("nst"), h = document.getElementById("nh"); if (!f || !h) return; const q = readAdd(), ntr = $("#ntr"), nm = $("#nm");
  if (!hand.track && q.guess) ntr.value = q.guess;
  if (!hand.mins) nm.value = q.mins ?? 30; $("#ndt").value = q.day;
  const mins = +nm.value || 15, past = planOf(q.day).when === "past";
  if (!addTimeSet) { const a = q.start ?? nextFree(q.day, mins, "", q.evening ? 18.5 : 8); f.value = a == null ? "" : hhmm(a); }
  const a = clockHours(f.value), hit = a == null ? null : planOf(q.day).blocks.find(x => !x.auto && (x.state === "now" || x.state === "later") && x.a < a + mins / 60 - 1e-6 && x.b > a + 1e-6), t = learnTimes(D.days)[ntr.value], better = autoOn("learn") && !hand.mins && q.mins == null && q.text ? betterMins(mins, t) : mins, gone = a != null && q.day === logicalDay() && a < hoursOn(q.day, Date.now()) - .02;
  const when = a == null ? past ? "This day is over, so it is added without a time" : addTimeSet ? "No time: it will get a suggested one" : `No free ${duration(mins)} before ${hm(dayEnd())}, so it is added without a time` : `${addTimeSet || q.start != null ? "" : "next free slot, "}${span(a, a + mins / 60)}`;
  const chip = (label, field, name, k = "") => `<button type="button" class="chip" ${k ? `style="--k:${esc(k)}"` : ""} data-act="add-edit" data-field="${field}" title="Change it" aria-label="${name}: ${esc(label)}. Change it">${esc(label)}</button>`, more = `<button type="button" class="chip link" data-act="add-edit" aria-expanded="${addOpen}" aria-controls="add-more">${addOpen ? "Hide details" : "Edit details"}</button>`;
  // nothing typed yet: only where a task would go. After that, what was understood, in parts you can press to change.
  h.innerHTML = (!q.text ? `<span>${q.took ? "Now write what the task is." : /^No /.test(when) ? esc(when) + "." : `A new task goes to ${esc(near(q.day))}: ${esc(when)}.`}</span>${addOpen ? more : ""}`
    : `<span class="add-say">Adds <b>${soft(q.text)}</b></span>${chip(track(ntr.value).name, "ntr", "Area", track(ntr.value).color)}${chip(near(q.day), "ndt", "Day")}${chip(when, "nst", "Time")}${more}${hit || gone ? `<span class="add-warn">${hit ? `It overlaps ${esc(title(hit.t))}. ` : ""}${gone ? "That time has passed." : ""}</span>` : ""}`)
    + (q.took ? `<button type="button" class="btn soft" data-act="add-raw">Keep the words as typed</button>` : hand.raw ? `<button type="button" class="btn soft" data-act="add-raw">Read the day and time</button>` : "")
    + (better !== mins ? `<button type="button" class="btn soft" data-act="add-better" data-n="${better}" data-est="${mins}">${esc(track(ntr.value).name)} usually takes ${t.factor > 1 ? "longer" : "less"}: use ${duration(better)}</button>` : "");
}
function addTask() {
  const e = $("#nt"); if (!e.value.trim()) return e.focus();
  addHint(); const q = readAdd(); if (!q.text) return e.focus();
  const start = $("#nst").value, h = clockHours(start), mins = +$("#nm").value || 0, iso = q.day, id = iso + "-n" + Date.now(); day(iso);
  window.Scene?.add({iso, id, text: q.text, el: e, color: track($("#ntr").value).color});
  const [, steps] = act(() => D.days[iso].tasks.push({id, text: q.text, ...(q.link ? {link: q.link} : {}), track: $("#ntr").value, slot: h == null ? q.evening ? "Evening" : "Any gap" : slotOf(h), mins, done: false, ...(h == null ? {} : {start}), ...(hand.est && hand.est !== mins ? {est: hand.est} : {})}));
  e.value = ""; resetAdd(); save(); render(); $("#nt").focus({preventScroll: true});
  toast(`${q.text}: ${iso === cur && view === "day" ? "added" : `added to ${near(iso)}`}${h == null ? "" : `, ${span(h, h + (mins || 15) / 60)}`}`, undoing(steps));
}

/* ---------- contest mode ---------- */
const UPSOLVE = 60;
const contestDate = g => isoOf(new Date(g.start * 1000 - DAY_START * 36e5));
const contestTasks = g => { const ids = new Set(g.all.map(c => c.id)), iso = contestDate(g), of = (k, f) => peek(k).tasks.find(t => ids.has(t[f]) && !t.dropped); return {iso, t: of(iso, "contest"), up: of(addDays(iso, 1), "upsolve")}; };
const groupAt = start => groupsOf(contests).find(g => g.start === +start);
const shortRound = g => `${g.all.length > 1 ? g.title : g.pick.name.replace(/\s*\(.*\)$/, "")}${divsOf(g.pick.name).length ? ` (${divName(g.pick)})` : ""}`;
function contestPlan() {
  const g = groupAt(X.start); if (!g) return null;
  const iso = contestDate(g), p = planOf(iso), live = p.when === "live", a = hoursOn(iso, g.start * 1000), b = a + g.pick.mins / 60, link = `https://codeforces.com/contest/${g.pick.id}?locale=en`;
  const task = {text: `Contest: ${shortRound(g)}`, link, track: "cf", slot: slotOf(a), start: hhmm(a), mins: g.pick.mins, done: false, contest: g.pick.id}, up = X.up && {text: `Upsolve: ${shortRound(g)}`, link, track: "cf", slot: "Any gap", mins: UPSOLVE, done: false, upsolve: g.pick.id}, next = addDays(iso, 1);
  const days = nextDays(iso).map(d => d.iso === next && up ? {...d, tasks: [...d.tasks, up]} : d), rows = contestDay(peek(iso).tasks, {iso, a, b, now: live ? p.now : 8, end: p.end, live, days, deadlines: D.deadlines, running: F?.iso === iso ? F.id : ""});
  return {g, iso, a, b, live, task, up, next, rows, load: loadOf(days[0].tasks) + sum(rows.filter(r => r.to === next), r => r.kind === "short" ? r.rest : r.left)};
}
const contestStamp = x => JSON.stringify([x.g.pick.id, x.rows.map(r => [r.id, r.kind, r.a == null ? "" : hhmm(r.a), r.to])]);
const contestWhy = (r, x) => r.why[0] === "noroom" && !x.live ? `With the contest, ${near(x.iso)} would pass ${duration(FULL_DAY)}. ${nice(r.to || x.iso, SHORT)} then has ${duration(r.load)}.` : r.kind === "short" ? `${x.live ? "There isn't time for all of it." : `With the contest, all of it would pass ${duration(FULL_DAY)}.`}${r.cut ? ` The first ${r.cut} of ${plural(r.steps, "step")} stay.` : ""}${r.after ? ` The rest comes after its next part on ${nice(r.next, SHORT)}, the first day with room.` : ""}` : r.kind === "keep" ? "It was planned during the contest." : reason(r, x.iso);
function drawContest(note) {
  const x = contestPlan(); if (!x) { X = null; return sdlg().close(); } const {g} = x; X.shown = contestStamp(x);
  const out = g.all.filter(c => !g.open.includes(c)).map(divName), rate = g.rated ? `Rated for you at ${cfs.rating}.${out.length ? ` ${out.join(" and ")} ${out.length > 1 ? "aren't" : "isn't"}, so ${out.length > 1 ? "they are" : "it is"} left out.` : ""}` : g.rated === false ? `Not rated for you at ${cfs.rating}. You can still take part.` : "Whether it is rated for you isn't clear from its name. Check the announcement.";
  drawSmart("Plan this contest", `${esc(g.title)}, ${nice(x.iso, SHORT)}, ${span(x.a, x.b)}. ${rate}`,
    `${g.open.length > 1 ? `<div class="s-row"><span>Division</span>${seg("Division", "smart-div", g.open.map(c => [c.id, divName(c)]), g.pick.id)}</div>` : ""}
    <h3>What gets added</h3><ul>${line(x.task, `${nice(x.iso, SHORT)}, ${span(x.a, x.b)}`)}${line({track: "cf", text: `Upsolve: ${shortRound(g)}`}, X.up ? `${nice(x.next, SHORT)}, ${duration(UPSOLVE)}` : "Not added", X.up ? `That day then has ${duration(x.load)}${x.load > FULL_DAY ? `, more than your ${duration(FULL_DAY)}` : ""}.` : "", `<label class="tap"><input type="checkbox" class="switch" role="switch" aria-label="Add an upsolve task the next day" data-act="smart-up" data-fk="s-up" ${X.up ? "checked" : ""}></label>`)}</ul>
    <h3>What moves<small>${x.rows.length || "nothing"}</small></h3>${x.rows.length ? `<ul>${x.rows.map(r => line(r.t, moved(r), contestWhy(r, x))).join("")}</ul>` : `<p class="s-note">Everything else on ${near(x.iso)} fits around it.</p>`}`,
    `<button class="btn" data-act="smart-close">Not now</button><button class="btn primary" data-act="contest-apply" data-fk="s-ok">Plan it</button>`, note);
}
const moved = r => r.kind === "keep" ? r.a == null ? "Stays, without a time" : `Now ${span(r.a, r.b)}` : r.kind === "short" ? `${duration(r.mins)} that day, ${duration(r.rest)} on ${nice(r.to, SHORT)}` : r.kind === "skip" ? "Skipped, another day already has it" : `To ${nice(r.to, SHORT)}`;
function applyContest() {
  const x = contestPlan(); if (!x) return; if (contestStamp(x) !== X.shown) return drawContest("The plan was updated, because something changed. Check it, then confirm.");
  if (contestTasks(x.g).t) { X = null; sdlg().close(); return toast("This contest is already planned"); }
  [x.iso, x.next, ...x.rows.map(r => r.to)].forEach(k => k && day(k)); const n = Date.now(), away = x.rows.filter(r => r.kind !== "keep").length;
  const e = auto("contest", `${x.g.rated ? `It is rated for you at ${cfs.rating}. ` : ""}You chose to take part`, () => {
    applyRescue(x.rows, x.iso, day, (k, i) => `${k}-c${n}${i}`); day(x.iso).tasks.push({id: `${x.iso}-c${n}`, ...x.task}); if (x.up) day(x.next).tasks.push({id: `${x.next}-u${n}`, ...x.up});
    return `${shortRound(x.g)} planned for ${nice(x.iso, SHORT)}${away ? `, ${plural(away, "task")} moved` : ""}`;
  });
  e.items = [...x.rows.map(r => ({text: `${title(r.t)}: ${moved(r).toLowerCase()}`, why: contestWhy(r, x)})), ...(x.up ? [{text: `Upsolve added on ${nice(x.next, SHORT)}`, why: "Solving what you missed the day after a round"}] : [])]; e.round = x.g.start;
  closeSmart(e.text, e.id);
}
function leaveContest(start) {    // puts everything back if nothing changed since; otherwise only the contest and its upsolve task are marked as dropped
  const g = groupAt(start), old = D.log.find(e => e.kind === "contest" && e.round === +start && e.ops); if (!g) return;
  if (old) { const [ok, steps] = act(() => undoLog(old.id)); if (ok) { save(); render(); return toast("Contest removed. Everything is back where it was.", undoing(steps)); } }
  const {t, up} = contestTasks(g), e = auto("contest", "You decided not to take part", () => { for (const x of [t, up]) if (x && !x.done) x.dropped = x.carried = x.moved = true; return `${shortRound(g)} dropped from the plan`; });
  if (e) { save(); render(); toast(e.text + ". Tasks that had moved stay where they are.", () => undoLog(e.id)); }
}

/* ---------- a task that keeps slipping ---------- */
const TIRED = 3;
const tiredOf = iso => autoOn("tired") ? peek(iso).tasks.filter(t => !t.done && !t.carried && !t.contest && t.track !== "review" && !isPractice(t) && carries(t) >= TIRED && carries(t) > (t.asked || 0)) : [];
function openTired(id) {
  const iso = logicalDay(), t = id ? findTask(iso, id) : tiredOf(iso)[0]; if (!t) return;
  const to = freeDay(iso, minsLeft(t), 1); openSmart({kind: "tired", draw: drawTired, iso, id: t.id, how: minsLeft(t) >= 30 ? "split" : "move", n: 2, mins: Math.max(5, Math.round(minsLeft(t) / 10) * 5), to, at: ""});
}
/* The first day from `skip` days ahead that has room for `mins`; day 0 also needs a free slot before the day ends. */
function freeDay(iso, mins, skip = 0) { for (let i = skip; i < 15; i++) { const k = addDays(iso, i); if (loadOf(peek(k).tasks) + mins <= FULL_DAY && nextFree(k, mins) != null) return k; } return addDays(iso, skip || 1); }
function splitPlan(t) {           // [{mins, steps, iso}], each part on its own day
  let from = 0; return splitParts(t, X.n).map((p, i) => {
    if (!i && nextFree(X.iso, p.mins, t.id) != null) { from = 1; return {...p, iso: X.iso}; }     // the task's own time is free again once it is split
    const k = freeDay(X.iso, p.mins, Math.max(1, from)); from = Math.round((noon(k) - noon(X.iso)) / 864e5) + 1; return {...p, iso: k};
  });
}
const partText = (t, i, n) => { const [h, more] = splitTitle(bare(t.text)); return `${h} (${i + 1} of ${n})${more ? " — " + more : ""}`; };
function drawTired(note) {
  const t = findTask(X.iso, X.id); if (!t || t.done || t.carried) { X = null; return sdlg().close(); }
  const left = minsLeft(t), n = tiredOf(X.iso).length, can = [...(left >= 20 ? [["split", "Split"]] : []), ...(left >= 10 ? [["shorten", "Shorten"]] : []), ["move", "Reschedule"], ["drop", "Drop"]], say = {
    split: () => { const l = splitPlan(t); return `<div class="s-row"><span>Parts</span>${seg("Number of parts", "smart-n", [2, 3, 4].filter(k => left / k >= 10).map(k => [k, k]), X.n)}</div><ul>${l.map((p, i) => line({...t, text: partText(t, i, X.n)}, `${Day(p.iso)}, ${duration(p.mins)}`, p.steps.length > 2 ? `${plural(p.steps.length, "step")}, from “${p.steps[0].text}” to “${p.steps.at(-1).text}”` : p.steps.map(s => s.text).join(" · "))).join("")}</ul>`; },
    shorten: () => `<label class="s-row"><span>Minutes, instead of ${left}</span><input class="field" type="number" min="5" max="${left}" step="5" value="${X.mins}" data-set="mins" data-fk="s-mins"></label><p class="s-note">It stays on today's list.${t.sub?.length ? ` Its ${plural(t.sub.filter(s => !s.done).length, "open step")} stay too, so decide which ones matter.` : ""}</p>`,
    move: () => { const d = peek(X.to).tasks.filter(x => x !== t), a = clockHours(X.at), free = nextFree(X.to, left, t.id), dl = deadlineFor(t, D.deadlines, X.iso); return `<label class="s-row"><span>Day</span><input class="field" type="date" min="${X.iso}" value="${X.to}" data-set="to" data-fk="s-to"></label><label class="s-row"><span>Time, if you want a fixed one</span><input class="field" type="time" value="${X.at}" data-set="at" data-fk="s-at"></label>
      <p class="s-note">${a != null ? `${Day(X.to)}, ${span(a, a + left / 60)}.` : free == null ? `${Day(X.to)} has no free ${duration(left)}.` : `${Day(X.to)}, around ${hm(free)}.`} That day then has ${duration(loadOf(d) + left)}${loadOf(d) + left > FULL_DAY ? `, more than your ${duration(FULL_DAY)}` : ""}.${dl && X.to > dl.date ? ` <strong>That is after its deadline, ${nice(dl.date, SHORT)}.</strong>` : ""}</p>`; },
    drop: () => `<p class="s-note">It leaves your lists and your planned time. It isn't deleted: it stays on this day, marked as dropped, and Undo brings it back.</p>`};
  if (!can.some(([k]) => k === X.how)) X.how = "move";
  drawSmart("This one keeps slipping", `<b>${soft(title(t))}</b>, ${duration(left)}, carried over ${carries(t)} times. What should happen to it?${n > 1 ? ` ${plural(n - 1, "more task")} after this.` : ""}`, `<div class="s-how">${seg("What to do", "smart-how", can, X.how)}</div>${say[X.how]()}`,
    `<button class="btn" data-act="tired-keep" data-fk="s-keep">Keep it as it is</button><button class="btn primary" data-act="tired-apply" data-fk="s-ok">${{split: `Split into ${X.n}`, shorten: `Shorten to ${duration(X.mins)}`, move: "Reschedule", drop: "Drop it"}[X.how]}</button>`, note);
}
function applyTired() {
  const {iso, id, how} = X, t = findTask(iso, id); if (!t) return closeSmart("That task has changed. Nothing was done."); const name = title(t), times = carries(t), left = minsLeft(t), stampId = Date.now();
  const parts = how === "split" ? splitPlan(t) : [], to = how === "move" ? X.to : iso; if (how === "move" && (!/^\d{4}-\d\d-\d\d$/.test(to) || to < iso)) return drawTired("Choose today or a later day."); [...parts.map(p => p.iso), to].forEach(k => day(k));
  const gone = () => { t.carried = t.moved = true; }, X0 = {...X};
  const e = auto("tired", `Carried over ${times} times. You chose to ${{split: "split it", shorten: "shorten it", move: "reschedule it", drop: "drop it"}[how]}`, () => {
    if (how === "drop") { gone(); t.dropped = true; return `${name}: dropped`; }
    if (how === "shorten") { t.mins = X0.mins + Math.round(t.spent || 0); t.asked = times; return `${name}: ${duration(left)} shortened to ${duration(X0.mins)}`; }
    if (how === "move") {
      const set = x => { if (X0.at) { x.start = X0.at; x.slot = slotOf(clockHours(X0.at)); } else delete x.start; x.text = markCarried(bare(x.text)); x.asked = times; };
      if (to === iso) set(t); else { const c = carriedCopy(t, `${to}-t${stampId}`); c.carries = times; set(c); day(to).tasks.push(c); gone(); }
      return `${name}: rescheduled to ${nice(to, SHORT)}${X0.at ? `, ${hm(clockHours(X0.at))}` : ""}`;
    }
    const src = structuredClone(t), done = (t.sub || []).filter(s => s.done);
    parts.forEach((p, i) => {     // a goal is ticked by the last part only
      const c = p.iso === iso ? t : carriedCopy(src, `${p.iso}-s${stampId}${i}`); c.text = partText(src, i, parts.length); c.carries = 0; c.mins = p.mins + (c === t ? Math.round(t.spent || 0) : 0); delete c.asked;
      if (src.sub) { c.sub = structuredClone([...(c === t ? done : []), ...p.steps]); if (!c.sub.length) delete c.sub; } if (i < parts.length - 1) for (const k of ["goal", "step", "units"]) delete c[k];
      if (c === t) delete c.start; else day(p.iso).tasks.push(c);
    });
    if (!parts.some(p => p.iso === iso)) gone();
    return `${name}: split into ${parts.length} parts`;
  });
  if (parts.length) e.items = parts.map((p, i) => ({text: `Part ${i + 1}: ${nice(p.iso, SHORT)}, ${duration(p.mins)}`, why: p.iso === iso ? "There is still time for it today" : "The first day with room for it"}));
  afterTired(e.text, e.id);
}
function keepTired() { const t = findTask(X.iso, X.id), [, steps] = act(() => { if (t) t.asked = carries(t); }); afterTired("Kept as it is. I'll ask again if it slips once more.", null, undoing(steps)); }
function afterTired(msg, id, undo) { closeSmart(msg, id); if (undo) toast(msg, undo); if (tiredOf(logicalDay()).length) openTired(); }

/* ---------- the evening review ---------- */
const reviewDue = () => { const iso = logicalDay(), d = peek(iso); return autoOn("review") && d.tasks.length > 0 && !d.review?.at && hoursOn(iso, Date.now()) >= dayEnd() - 1; };
function openReview() {
  const iso = logicalDay(), next = addDays(iso, 1), r = peek(iso).review || {};
  openSmart({kind: "review", draw: drawReview, iso, next, to: {}, out: {}, took: {}, learn: false, energy: r.energy || 0, score: r.practice || "", slip: r.slipped || dayResults(iso)[1], focus: peek(next).focus || ""});
}
const loose = t => { const c = {...t, text: bare(t.text)}; delete c.start; return c; };
const fitted = t => X.learn && t.est == null && !t.contest ? betterMins(t.mins || 15, learnTimes(D.days)[t.track]) : t.mins;
/* Today's unfinished tasks get a day; then tomorrow is checked against 8 hours, and what doesn't fit is offered a later day. */
function reviewPlan() {
  const {iso, next} = X, end = dayEnd(), open = peek(iso).tasks.filter(t => !t.done && !t.carried && !t.contest && t.track !== "review"), days = nextDays(iso);
  const left = rescue(open.map(loose), {iso, now: end, end, days, deadlines: D.deadlines, whole: true, running: ""}).rows.sort((a, b) => a.i - b.i).map(r => { const want = X.to[r.id] || (r.kind === "skip" ? "skip" : r.to); return {...r, t: findTask(iso, r.id), was: r.to, to: want}; });
  const own = peek(next).tasks.filter(t => !t.carried).map(t => ({...t, mins: fitted(t)})), extra = left.filter(r => r.to === next).map(r => ({...loose(r.t), mins: r.left, spent: 0, from: true}));
  const later = Array.from({length: 7}, (_, i) => { const k = addDays(next, i + 1); return {iso: k, tasks: [...peek(k).tasks, ...left.filter(r => r.to === k).map(r => r.t)]}; }), force = Object.fromEntries([...extra.map(t => [t.id, "keep"]), ...Object.entries(X.out).map(([k, v]) => [k, v ? "move" : "keep"])]);
  const plan = rescue([...own, ...extra], {iso: next, now: 8, end, days: later, deadlines: D.deadlines, whole: true, cap: FULL_DAY, force}), out = plan.rows.filter(r => r.kind === "move" || r.kind === "skip"), gone = new Set(out.map(r => r.id)), stay = [...own, ...extra].filter(t => !gone.has(t.id)), p = dayPlan(stay, {when: "future", end});
  return {left, out, stay, p, load: p.work, longer: own.filter(t => !t.done && t.mins !== peek(next).tasks.find(x => x.id === t.id).mins)};
}
const reviewStamp = x => JSON.stringify([x.left.map(r => [r.id, r.to]), x.out.map(r => [r.id, r.kind, r.to]), x.stay.map(t => [t.id, t.mins])]);
const learnable = iso => autoOn("learn") ? peek(iso).tasks.filter(t => { const m = !t.done && !t.carried && !t.contest && t.est == null && betterMins(t.mins || 15, learnTimes(D.days)[t.track]); return m && m !== (t.mins || 15); }) : [];
function drawReview(note) {
  const x = reviewPlan(), {iso, next} = X, d = peek(iso), done = d.tasks.filter(t => t.done && t.track !== "review"), [a, b] = count(d), can = learnable(next); X.shown = reviewStamp(x);
  const opts = r => [["stay", "Still tonight"], ...(r.kind === "skip" ? [["skip", "Skip, it is planned again"]] : []), ...nextDays(iso).map(k => [k.iso, `${Day(k.iso)}, ${duration(loadOf(k.tasks)) || "nothing"} planned`])], why = r => r.kind === "skip" ? `${Day(r.dup)} already has it.` : X.to[r.id] ? "Your choice." : r.dl?.date === iso ? "Its deadline is today." : r.why[0] === "late" ? "This is after its deadline." : r.dl && r.due <= 7 ? `Before its deadline, ${nice(r.dl.date, SHORT)}.` : r.to === next ? "There is room tomorrow." : "The first day with room.";
  const at = t => { const y = x.p.blocks.find(z => z.t.id === t.id); return y ? `${y.auto ? "Around " : ""}${y.auto ? hm(y.a) : span(y.a, y.b)}, ${duration(minsLeft(t))}` : `No room before ${hm(dayEnd())}, ${duration(minsLeft(t))}`; }, order = l => l.slice().sort((p, q) => (x.p.blocks.find(z => z.t.id === p.id)?.a ?? 99) - (x.p.blocks.find(z => z.t.id === q.id)?.a ?? 99));
  drawSmart("Evening review", `${a} of ${b} done today. Check this, then approve tomorrow.`,
    `${x.left.length ? `<h3>Not finished<small>${x.left.length}</small></h3><ul>${x.left.map(r => line(r.t, "", why(r), `<select class="field" aria-label="Where to put ${esc(title(r.t))}" data-set="to" data-id="${esc(r.id)}" data-fk="to${esc(r.id)}">${opts(r).map(([v, n]) => `<option value="${v}" ${v === r.to ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>`)).join("")}</ul>` : ""}
    <h3>Tomorrow<small>${duration(x.load) || "nothing planned"}</small></h3>${x.load > FULL_DAY ? `<p class="s-note"><strong>That is more than your ${duration(FULL_DAY)}.</strong> Untick something to move it on.</p>` : ""}
    <label class="s-field">What matters most tomorrow<input class="field" type="text" value="${esc(X.focus)}" data-set="focus" data-fk="s-focus"></label>
    ${can.length ? `<label class="s-row"><span>Use the lengths your finished tasks really took, for ${plural(can.length, "task")}</span><input type="checkbox" class="switch" role="switch" data-act="smart-learn" data-fk="s-learn" ${X.learn ? "checked" : ""}></label>` : ""}
    <ul class="s-rows">${[...order(x.stay.filter(t => !t.done)).map(t => [t, null]), ...x.out.map(r => [r.t, r])].map(([t, r]) => { const long = x.longer.find(y => y.id === t.id); return `<li style="--k:${esc(track(t.track).color)}"><label>${t.from ? `<i class="s-in">${ic("next")}</i>` : `<input type="checkbox" data-act="smart-out" data-id="${esc(t.id)}" data-fk="so${esc(t.id)}" ${r ? "" : "checked"}>`}<span class="${r ? "off" : ""}"><b>${soft(title(t))}</b><small>${r ? `${r.kind === "skip" ? `Skipped, ${near(r.dup || next)} has it` : `To ${nice(r.to, SHORT)}`}${X.out[t.id] ? "" : `: it would pass ${duration(FULL_DAY)}`}` : `${at(t)}${t.from ? ", from today" : ""}${long ? `, was ${duration(peek(next).tasks.find(y => y.id === t.id).mins || 15)}` : ""}`}</small></span></label></li>`; }).join("")}</ul>
    <h3>Today</h3><div class="s-row"><span>Energy</span>${seg("Energy, 1 to 5", "smart-energy", [1, 2, 3, 4, 5].map(n => [n, n]), X.energy)}</div>${practice() ? `<label class="s-row"><span>${esc(practice())}, best score</span><input class="field" type="text" inputmode="numeric" value="${esc(X.score)}" data-set="score" data-fk="s-score"></label>` : ""}
    ${x.left.length || X.slip ? `<label class="s-field">What slipped, and why<textarea class="field" rows="3" data-set="slip" data-fk="s-slip">${esc(X.slip)}</textarea></label>` : ""}
    ${done.length ? `<details ${X.open ? "open" : ""}><summary data-fk="s-det">How long did things take? Optional, it improves later estimates</summary>${done.map(t => `<label class="s-row"><span>${soft(title(t))}<small>Planned ${duration(t.mins || 15)}${t.spent ? `, ${spentText(t.spent)} on the timer` : ""}</small></span><input class="field" type="number" min="1" max="720" placeholder="min" value="${X.took[t.id] ?? t.took ?? ""}" aria-label="Minutes it took" data-set="took" data-id="${esc(t.id)}" data-fk="tk${esc(t.id)}"></label>`).join("")}</details>` : ""}`,
    `<button class="btn" data-act="smart-close">Not now</button><button class="btn primary" data-act="review-apply" data-fk="s-ok">Approve tomorrow</button>`, note);
}
function applyReview() {
  const x = reviewPlan(); if (logicalDay() !== X.iso || reviewStamp(x) !== X.shown) { if (logicalDay() !== X.iso) return closeSmart("A new day has begun, so nothing was changed."); return drawReview("The plan was updated, because a task changed. Check it, then approve."); }
  const {iso, next} = X, Y = {...X}, n = Date.now(), go = x.left.filter(r => r.to !== "stay"); [iso, next, ...go.map(r => r.to), ...x.out.map(r => r.to)].forEach(k => /^\d/.test(k || "") && day(k));
  const e = auto("review", "You approved tomorrow in the evening review", () => {
    const d = day(iso), r = d.review ||= blankDay().review, won = dayResults(iso)[0]; if (!r.wins && won) r.wins = won; r.slipped = Y.slip.trim(); r.energy = Y.energy; r.practice = String(Y.score).trim(); r.at = n;
    for (const t of d.tasks) if (Y.took[t.id] > 0) t.took = Math.min(720, +Y.took[t.id]);
    if (Y.focus.trim() !== day(next).focus) day(next).focus = Y.focus.trim();
    for (const l of x.longer) { const t = day(next).tasks.find(y => y.id === l.id); t.est = t.mins; t.mins = l.mins; }
    applyRescue(x.out, next, day, (k, i) => `${k}-w${n}${i}`);
    applyRescue(go.map(r => ({...r, kind: r.to === "skip" ? "skip" : "move"})), iso, day, (k, i) => `${k}-v${n}${i}`);
    return `Reviewed ${nice(iso, SHORT)} and approved ${nice(next, SHORT)}: ${plural(x.stay.filter(t => !t.done).length, "task")}, ${duration(x.load) || "no time planned"}`;
  });
  e.items = [...go.map(r => ({text: `${title(r.t)}: ${r.to === "skip" ? "skipped" : `to ${nice(r.to, SHORT)}`}`, why: r.to === "skip" ? "Another day already has it" : "Not finished today"})), ...x.out.map(r => ({text: `${title(r.t)}: ${r.kind === "skip" ? "skipped tomorrow" : `to ${nice(r.to, SHORT)}`}`, why: Y.out[r.id] ? "You unticked it" : `Tomorrow would pass ${duration(FULL_DAY)}`})), ...x.longer.map(t => ({text: `${title(t)}: now ${duration(t.mins)}`, why: "Based on how long tasks in this area really took"}))];
  closeSmart(e.text, e.id); if (Y.score) setTimeout(runAuto, 900);
}

/* ---------- what Home and Day show, and the numbers on Insights ---------- */
function nudges(iso) {
  if (iso !== logicalDay()) return ""; const l = tiredOf(iso);
  return (l.length ? `<div class="alert nudge">${ic("swap")}<span><b>${l.length > 1 ? `${l.length} tasks keep slipping` : `Carried over ${carries(l[0])} times`}</b>${l.map(t => `<span class="n-t">${soft(title(t))}</span>`).join("")}</span><button class="btn" data-act="tired-open" data-fk="n-tired">Decide</button></div>` : "")
    + (reviewDue() ? `<div class="alert nudge">${ic("moon")}<span><b>Evening review</b>Under a minute. It ends today and drafts tomorrow.</span><button class="btn" data-act="review-open" data-fk="n-review">Start the review</button></div>` : "");
}
function timesCard() {
  const l = Object.entries(learnTimes(D.days)).sort((a, b) => b[1].n - a[1].n), pct = x => Math.round(Math.abs(x.factor - 1) * 100);
  return `<section class="card"><header><div><h2>Planned and real time</h2><p class="sub">From the focus timer and your evening reviews.</p></div></header>${l.length ? `<ul class="times">${l.map(([k, x]) => `<li style="--k:${esc(track(k).color)}"><b>${esc(track(k).name)}</b><span>${x.n < ENOUGH ? `${plural(x.n, "task")} timed. Suggestions start at ${ENOUGH}` : pct(x) < 20 ? "About as planned" : `Usually ${pct(x)}% ${x.factor > 1 ? "longer" : "shorter"} than planned`}</span><small>${duration(x.plan)} planned, ${duration(x.real) || "0 min"} real</small></li>`).join("")}</ul>` : empty("Nothing timed yet", "Use the focus timer, or fill in the minutes in the evening review. After 3 finished tasks in an area, better lengths are suggested.")}</section>`;
}

/* ---------- wiring ---------- */
const SMART_CLICK = {
  "smart-close": () => sdlg().close(), "add-edit": d => { addOpen = d.field ? true : !addOpen; $("#add-more").hidden = !addOpen; addHint(); (addOpen ? $("#" + (d.field || "ntr")) : $("#nh .chip.link") || $("#nt")).focus(); }, "add-raw": () => { hand.raw = !hand.raw; addHint(); $("#nt").focus(); }, "add-better": d => { $("#nm").value = d.n; hand.mins = true; hand.est = +d.est; addHint(); $("#nt").focus(); },
  "contest-plan": d => openSmart({kind: "contest", draw: drawContest, start: +d.start, up: true}), "contest-apply": applyContest, "contest-leave": d => leaveContest(d.start), "smart-div": d => { pickDivision(X.start, d.v); drawContest(); toastHome(); },
  "tired-open": () => openTired(), "tired-apply": applyTired, "tired-keep": keepTired, "smart-how": d => { X.how = d.v; drawTired(); }, "smart-n": d => { X.n = +d.v; drawTired(); },
  "review-open": openReview, "review-apply": applyReview, "smart-energy": d => { X.energy = X.energy === +d.v ? 0 : +d.v; drawReview(); },
};
sdlg().addEventListener("click", e => { if (e.target === sdlg()) sdlg().close(); if (e.target.closest("summary") && X) X.open = !e.target.closest("details").open; });
sdlg().addEventListener("close", () => { if (sdlg().open) return; X = null; if (renderPending) render(); });
sdlg().addEventListener("input", e => { const {set, id} = e.target.dataset; if (!X || !set) return; if (set === "took") X.took[id] = e.target.value; else if (["focus", "slip", "score"].includes(set)) X[set] = e.target.value; });
sdlg().addEventListener("change", e => {
  const {set, id, act} = e.target.dataset, v = e.target.value; if (!X) return;
  if (act === "smart-up") X.up = e.target.checked; else if (act === "smart-learn") X.learn = e.target.checked; else if (act === "smart-out") X.out[id] = !e.target.checked;
  else if (set === "mins") X.mins = Math.max(5, Math.min(minsLeft(findTask(X.iso, X.id)), Math.round(+v / 5) * 5 || 5)); else if (set === "to" && X.kind === "review") X.to[id] = v; else if (set === "to" || set === "at") X[set] = v; else return;
  if (set === "to" && X.kind === "tired" && !v) X.to = addDays(X.iso, 1); X.draw();
});
document.addEventListener("input", e => { const k = {nm: "mins", ntr: "track"}[e.target.id]; if (k) { hand[k] = true; if (k === "mins") delete hand.est; } if (e.target.id === "nst") addTimeSet = true; if (e.target.id === "ndt") { if (e.target.value) hand.day = e.target.value; else delete hand.day; } if (["nt", "nm", "ntr", "nst", "ndt"].includes(e.target.id)) addHint(); });
