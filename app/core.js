"use strict";
/* core.js: the planner's logic with no page and no network in it, so it can be tested with `node --test tests/`.
   Loaded first; everything here is a plain global for the other scripts.
   Sections: comparing · merging two edits · undo · data format · task text and times · the day's schedule · contests · rescue my day · goals and months · quick add · splitting, durations, contest days */

/* ---------- comparing ---------- */
const isObj = x => x !== null && typeof x === "object" && !Array.isArray(x);
const keyed = l => Array.isArray(l) && l.every(x => isObj(x) && typeof x.id === "string") && new Set(l.map(x => x.id)).size === l.length;
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const k = Object.keys(a); return k.length === Object.keys(b).length && k.every(x => x in b && same(a[x], b[x]));
}
function hash(v) {               // the same value always gives the same short text, whatever the key order
  const flat = x => Array.isArray(x) ? "[" + x.map(flat) + "]" : isObj(x) ? "{" + Object.keys(x).sort().map(k => JSON.stringify(k) + ":" + flat(x[k])) + "}" : String(JSON.stringify(x));
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of flat(v)) { const n = c.codePointAt(0); a = Math.imul(a ^ n, 2654435761); b = Math.imul(b ^ n, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/* ---------- merging: two people (or two tabs) changed the same starting point ----------
   Changes to different things are both kept. If both changed the same field, `mine` wins.
   Something deleted on one side but edited on the other is kept: a merge never loses an edit. */
function merge3(base, mine, theirs) {
  if (same(mine, theirs) || same(base, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (mine === undefined) return theirs;
  if (theirs === undefined) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) { const v = merge3(b[k], mine[k], theirs[k]); if (v !== undefined) out[k] = v; }
    return out;
  }
  if (keyed(mine) && keyed(theirs)) {
    const by = l => new Map((keyed(l) ? l : []).map(x => [x.id, x])), b = by(base), m = by(mine), t = by(theirs);
    return [...new Set([...m.keys(), ...t.keys()])].map(id => merge3(b.get(id), m.get(id), t.get(id))).filter(x => x !== undefined);
  }
  if (Array.isArray(mine) && Array.isArray(theirs) && Array.isArray(base) && mine.length === theirs.length && mine.length === base.length) return mine.map((x, i) => merge3(base[i], x, theirs[i]));
  return mine;
}

/* ---------- undo ----------
   A change is stored as a list of steps: {p: path, a: value before, h: hash of the value after, i: place in its list}.
   No `a` = the change added it; no `h` = the change removed it. A path part is a key, an index, or {id} for a list item.
   It is plain data, so it survives reloads and still works after data.json has been read again. */
function changes(a, b, p = [], out = []) {
  if (same(a, b)) return out;
  if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in b)) out.push({p: [...p, k], a: a[k]}); else if (!(k in a)) out.push({p: [...p, k], h: hash(b[k])}); else changes(a[k], b[k], [...p, k], out);
    }
  } else if (keyed(a) && keyed(b)) {
    const was = new Map(a.map(x => [x.id, x])), now = new Set(b.map(x => x.id));
    a.forEach((x, i) => { if (!now.has(x.id)) out.push({p: [...p, {id: x.id}], a: x, i}); });
    b.forEach(x => was.has(x.id) ? changes(was.get(x.id), x, [...p, {id: x.id}], out) : out.push({p: [...p, {id: x.id}], h: hash(x)}));
  } else if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) a.forEach((x, i) => changes(x, b[i], [...p, i], out));
  else out.push({p, a, h: hash(b)});
  return out;
}
const step = (o, k) => o == null ? undefined : isObj(k) ? (Array.isArray(o) ? o.find(x => x?.id === k.id) : undefined) : o[k];
/* Puts everything back, or nothing: if any part has changed since, it returns false and leaves the data alone. */
function revert(data, steps) {
  const at = steps.map(s => [s, s.p.slice(0, -1).reduce(step, data), s.p.at(-1)]);
  for (const [s, o, k] of at) { if (o == null) return false; const now = step(o, k); if (s.h === undefined ? now !== undefined : now === undefined || hash(now) !== s.h) return false; }
  for (const [s, o, k] of at) {
    const back = "a" in s ? structuredClone(s.a) : undefined;
    if (isObj(k)) { const n = o.findIndex(x => x.id === k.id); if (back === undefined) o.splice(n, 1); else if (n < 0) o.splice(Math.min(s.i ?? o.length, o.length), 0, back); else o[n] = back; }
    else if (back === undefined) delete o[k]; else o[k] = back;
  }
  return true;
}

/* ---------- data format ----------
   Version 2 adds, all optional: ids on goals and deadlines, `log`, settings.dayEnd and settings.cfPrefer, and on a task
   `start` ("HH:MM"), `doneAt` (ms), `carries`, `moved` (times carried over), `origin` (id of the first copy) and `goal` (a goal's id).
   Ids come from the content, so reading the same version 1 file twice gives the same ids. */
const LOG_MAX = 200, LOG_UNDO = 30;
function normalize(d) {
  const ids = (list, pre, of) => { const used = new Set(list.map(x => x.id)); for (const x of list) if (!x.id) { const id = pre + hash(of(x)); let n = 1, k = id; while (used.has(k)) k = `${id}-${++n}`; used.add(k); x.id = k; } };
  d.settings ||= {}; d.days ||= {}; d.deadlines ||= []; d.log ||= [];
  ids(d.deadlines, "d-", x => [x.date, x.text]); for (const m of [d.month, ...Object.values(d.months || {})]) ids(m?.goals || [], "g-", x => [x.track, x.text]);
  d.settings.dayEnd ||= "23:30"; d.settings.cfPrefer ||= "div2";
  if (d.settings.autoLog) { const have = new Set(d.log.map(x => x.id)); d.log.push(...d.settings.autoLog.map((x, i) => ({id: `old-${x.t}-${i}`, t: x.t, text: x.text})).filter(x => !have.has(x.id))); delete d.settings.autoLog; }
  d.version = Math.max(2, d.version || 0);
  return d;
}
/* Adds one line to the activity log. Older lines stay readable but lose their undo, so the file stays small. */
function addLog(d, e) {
  d.log.unshift(e); d.log.length = Math.min(LOG_MAX, d.log.length);
  d.log.slice(LOG_UNDO).forEach(x => delete x.ops);
  return e;
}

/* ---------- task text and times ---------- */
const CARRIED = /^\(carried\) /;
const markCarried = s => "(carried) " + s.replace(CARRIED, "");
const bare = s => s.replace(CARRIED, "").replace(/^\d{1,2}(:\d\d)?\s*(am|pm)?(\s*[–-]\s*\d{1,2}(:\d\d)?\s*(am|pm)?)?\s*·\s*/i, "").trim();
function statedTime(text, mins) {        // "9:20–10:35 pm · …" -> [21.33, 22.58]
  const m = text.replace(CARRIED, "").match(/^(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*[–-]\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)/i);
  const at = (h, min, ap) => +h % 12 + (/pm/i.test(ap) ? 12 : 0) + (+min || 0) / 60;
  if (!m) { const s = text.replace(CARRIED, "").match(/^(\d{1,2})(?::(\d\d))?\s*(am|pm)\s*·/i); if (!s) return null; const a = at(s[1], s[2], s[3]); return [a, a + (mins || 15) / 60]; }     // "11:55 pm · …"
  let a = at(m[1], m[2], m[3] || m[6]), b = at(m[4], m[5], m[6]);
  if (!m[3] && a > b) a = (a + 12) % 24;
  return [a, b < a ? b + 24 : b];
}
/* A planner day runs from 4 am to 4 am, so 12:30 am belongs to the evening before and is written as hour 24.5. */
const DAY_START = 4;
const wrap = h => h < DAY_START ? h + 24 : h;
function clockHours(s) { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s || ""); return m ? wrap(+m[1] + m[2] / 60) : null; }
function hhmm(h) { const m = Math.round(h * 60) % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); }
function startOf(t) {            // [start, end] in hours: the `start` field first, then a time written in the text
  const a = clockHours(t.start); if (a != null) return [a, a + (t.mins || 15) / 60];
  const s = statedTime(t.text, t.mins); if (!s) return null;
  const by = wrap(s[0]) - s[0]; return [s[0] + by, s[1] + by];
}
function setDone(t, v) { t.done = v; if (v) t.doneAt = Date.now(); else delete t.doneAt; }
const carries = t => t.carries ?? (CARRIED.test(t.text) ? 1 : 0);
/* The same task on two days (a daily habit, or one already carried). Work scheduled for a goal is new work each time, even with the same words. */
const sameTask = (a, b) => !a.goal && !b.goal && bare(a.text) === bare(b.text);
/* The copy of an unfinished task for another day: finished steps, timer, old time and automatic ticks stay behind. */
function carriedCopy(t, id) {
  const c = structuredClone(t); c.id = id; c.origin = t.origin || t.id; c.carries = carries(t) + 1; c.text = markCarried(bare(t.text));
  for (const k of ["spent", "auto", "start", "carried", "moved", "dropped", "asked", "doneAt"]) delete c[k];
  if (c.sub) c.sub = c.sub.filter(s => !s.done);
  return c;
}

/* ---------- the day's schedule ----------
   Every unfinished task gets a place: tasks with a start time keep it; the rest are put, in order, into the first gap that
   fits between now and the end of the day. Nothing is written down: these places are suggestions until you move or start one. */
const SLOT_START = {"Morning": 8, "Before 1 pm": 11.5, "Afternoon": 13.5, "Late afternoon": 16.5, "Evening": 18.5, "Night": 21};
const SLOT_ORDER = [...Object.keys(SLOT_START), "Any gap"];
const slotOf = h => Object.keys(SLOT_START).findLast(k => h >= SLOT_START[k]) || "Morning";
const snapUp = h => Math.ceil(h * 12 - 1e-6) / 12;     // to the next 5 minutes
const minsLeft = t => Math.max(5, Math.round((t.mins || 15) - (t.spent || 0)));
/* The first start at or after `from` where `mins` fit before `end` without touching anything in `busy` ([start, end] pairs). */
function firstGap(busy, mins, from, end) {
  let a = snapUp(from); const len = mins / 60;
  for (const [s, e] of busy.slice().sort((x, y) => x[0] - y[0])) { if (a + len <= s + 1e-6) break; if (e > a) a = snapUp(e); }
  return a + len <= end + 1e-6 ? a : null;
}
/* when: "live" (now is inside this day), "past" or "future". at(ms) turns a time into this day's hours.
   Block states: done · now · later · missed (its time has gone and it isn't done). auto = the place is only a suggestion. */
function dayPlan(tasks, {when, now = 0, end, at = () => null}) {
  const blocks = [], unfit = [], moved = [], loose = [], live = when === "live";
  const order = t => { const n = SLOT_ORDER.indexOf(t.slot || "Any gap"); return n < 0 ? SLOT_ORDER.length : n; };
  const list = tasks.map((t, i) => [t, i]).sort((x, y) => order(x[0]) - order(y[0]) || x[1] - y[1]).map(x => x[0]);
  let last = 0;
  for (const t of list) {
    const time = startOf(t), len = Math.max(5, t.mins || 15) / 60;
    if (t.done) {
      const f = t.doneAt ? at(t.doneAt) : null, known = f != null && f >= DAY_START && f < DAY_START + 24;
      if (time && !(known && f < time[0])) blocks.push({t, a: time[0], b: known ? Math.min(time[1], Math.max(f, time[0] + 1 / 12)) : time[1], state: "done"});     // ends when it was ticked
      else if (known) blocks.push({t, a: Math.max(DAY_START, f - len), b: f, state: "done"});
      else { let a = Math.max(SLOT_START[t.slot] ?? 8, last), b = a + len; if (live && b > now) { b = Math.max(DAY_START + len, now); a = b - len; } last = b; blocks.push({t, a, b, state: "done", auto: true}); }
    } else if (t.carried) moved.push(t);
    else if (time) blocks.push({t, a: time[0], b: time[1], state: when === "past" || live && time[1] <= now ? "missed" : live && time[0] <= now ? "now" : "later"});
    else loose.push(t);
  }
  const busy = blocks.filter(x => x.state === "now" || x.state === "later").map(x => [x.a, x.b]);
  for (const t of loose) {
    const from = live ? now : when === "past" ? DAY_START : 8, stop = when === "past" ? DAY_START + 24 : end, len = minsLeft(t), want = SLOT_START[t.slot] ?? from;
    const a = firstGap(busy, len, Math.max(from, want), stop) ?? firstGap(busy, len, from, stop);
    if (a == null) { unfit.push(t); continue; }
    busy.push([a, a + len / 60]); blocks.push({t, a, b: a + len / 60, state: when === "past" ? "missed" : "later", auto: true});
  }
  blocks.sort((x, y) => x.a - y.a || x.b - y.b);
  const open = tasks.filter(t => !t.done && !t.carried), work = open.reduce((n, t) => n + minsLeft(t), 0);
  return {when, now, end, blocks, unfit, moved, busy, work, room: live ? Math.max(0, Math.round((end - now) * 60)) : null};
}
/* Blocks that overlap share the width: each gets a lane and the number of lanes in its group. */
function lanes(blocks) {
  let group = [], until = -1; const close = () => { const n = Math.max(0, ...group.map(x => x.lane)) + 1; group.forEach(x => x.lanes = n); group = []; };
  for (const x of blocks.slice().sort((p, q) => p.a - q.a || p.b - q.b)) {
    if (x.a >= until - 1e-6) { close(); until = -1; }
    const used = new Set(group.filter(y => y.b > x.a + 1e-6).map(y => y.lane)); x.lane = 0; while (used.has(x.lane)) x.lane++;
    group.push(x); until = Math.max(until, x.b);
  }
  close(); return blocks;
}

/* ---------- contests ----------
   The API gives no rating limits, so they come from the round's name. Checked against who was rated in recent rounds (Dec 2026):
   Div. 4 below 1400, Div. 3 below 1600, Div. 2 and Educational below 2100, Div. 1 from 1900 (now and then lower). */
const divsOf = name => [...new Set([...name.matchAll(/Div\.\s*(\d)/gi)].map(m => +m[1]))];
function ratedFor(name, rating) {      // true, false, or null when the name doesn't say
  const d = divsOf(name); if (rating == null || !d.length) return null;
  return d.some(n => n === 1 ? rating >= 1900 || d.includes(2) : rating < {2: 2100, 3: 1600, 4: 1400}[n]);
}
/* Rounds that start together are one event with a choice of division. */
function contestGroups(list, {rating = null, prefer = "div2", picks = {}} = {}) {
  const by = new Map(); for (const c of list) { if (!by.has(c.start)) by.set(c.start, []); by.get(c.start).push(c); }
  return [...by].sort((a, b) => a[0] - b[0]).map(([start, l]) => {
    const all = l.slice().sort((a, b) => (divsOf(a.name)[0] || 9) - (divsOf(b.name)[0] || 9) || a.id - b.id), want = +String(prefer).replace(/\D/g, "");
    const rated = all.filter(c => ratedFor(c.name, rating) === true), pool = rated.length ? rated : all;
    const pick = pool.find(c => c.id === picks[start]) || pool.find(c => divsOf(c.name).includes(want)) || pool[0];
    const names = [...new Set(all.map(c => c.name.replace(/\s*\((Div\.\s*\d)\)\s*$/i, "")))];
    return {start, all, open: pool, pick, title: names.join(" / "), rated: ratedFor(pick.name, rating)};
  });
}

/* ---------- rescue my day ----------
   Too much work for the time left: decide per task whether to do it now, do part of it, move it, or skip it (when it repeats tomorrow).
   Nothing is changed here; the result is a proposal. Rules, in order:
   1. Tasks you gave a time that is still ahead (or on now) stay where they are. The running focus task stays too.
   2. The rest are ranked: a deadline within 3 days, short tasks, tasks already started, tasks carried 3 times or more, tasks whose next
      part is already planned ("OS: …" today, "OS: …" tomorrow), then your own order.
   3. Whole tasks go in while they fit. One that is urgent, or that nearly fits, is cut to what does; later, one more may use the gap that is left.
   4. Everything else goes to the first of the next 7 days that stays under 8 hours, and not past a linked deadline.
      A day before the next part is preferred. */
const FULL_DAY = 480, MIN_PART = 20;
const STOP = new Set("send mail mails read reply short week polite follow prof professor apply application applications resume open opens today from with write registration project projects list this that then your work check submit".split(" "));
const keyWords = s => new Set((s.match(/[\p{L}\d]+/gu) || []).filter(w => w.length >= 4 && !/^\d+$/.test(w) || /^[A-Z]{3}$/.test(w)).map(w => w.toLowerCase()).filter(w => !STOP.has(w)));
/* The nearest open deadline of the same area that shares a telling word with the task. */
function deadlineFor(t, deadlines, iso) {
  const w = keyWords(bare(t.text));
  return deadlines.filter(x => !x.done && x.date >= iso && x.track === t.track && [...keyWords(x.text)].some(k => w.has(k))).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}
/* "OS: slides" and "OS: lab 2" are parts of one series. */
const series = t => { const m = /^([^:—]{2,24}):/.exec(bare(t.text)); return m ? t.track + "|" + m[1].replace(/\s*\(.*\)/, "").trim().toLowerCase() : ""; };
const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const loadOf = tasks => tasks.reduce((n, t) => n + (t.done || t.carried ? 0 : minsLeft(t)), 0);
/* days: the next days in order, [{iso, tasks}]. force: {taskId: "keep" | "short" | "move" | "skip"}, your own choices. blocked: extra busy times. cap: most minutes this day may hold. whole: never cut a task in two.
   Rows: {t, id, kind, a, b (hours, today), mins (today), rest (minutes that move), cut (steps today), steps, to (day), why: [code, detail], can: [...]} */
function rescue(tasks, {iso, now, end, days = [], deadlines = [], force = {}, running = "", blocked = [], cap = Infinity, whole = false}) {
  const plan = dayPlan(tasks, {when: "live", now, end}), at = new Map(plan.blocks.map(x => [x.t, x])), open = tasks.filter(t => !t.done && !t.carried), busy = blocked.slice(), rows = [], pool = [];
  const same_ = t => days.find(d => d.tasks.some(x => sameTask(x, t))), order = t => { const n = SLOT_ORDER.indexOf(t.slot || "Any gap"); return n < 0 ? 9 : n; };
  open.forEach((t, i) => {
    const x = at.get(t), dl = deadlineFor(t, deadlines, iso), left = minsLeft(t), steps = (t.sub || []).filter(s => !s.done).length, dup = same_(t), due = dl ? dayGap(iso, dl.date) : 99, tired = carries(t) >= 3, begun = !!t.spent || (t.sub || []).some(s => s.done);
    const r = {t, id: t.id, left, steps, dl, due, dup: dup?.iso || "", next: series(t) && days.find(d => d.tasks.some(x => !x.done && !x.carried && series(x) === series(t)))?.iso || "", i, urgent: due <= 3, review: t.track === "review"}, fixed = !force[t.id] && x && !x.auto && x.state !== "missed" || t.id === running;
    r.can = dup || r.review || t.contest ? ["keep", "skip"] : ["keep", ...(!whole && left >= MIN_PART * 2 && days.length ? ["short"] : []), ...(days.length ? ["move"] : [])];
    r.score = (due <= 3 ? 100 - due * 10 : 0) + (r.review ? 95 : left <= 15 ? 50 : 0) + (begun ? 25 : 0) + (tired ? 20 : 0) + (r.next ? 15 : 0);
    r.pro = due <= 3 ? ["due", dl] : r.review || left <= 15 ? ["quick", left] : begun ? ["begun"] : tired ? ["tired", carries(t)] : r.next ? ["next", r.next] : ["fits"];
    if (fixed) { const a = x && !x.auto && x.state === "now" || t.id === running ? now : x.a, b = t.id === running && !(x?.state === "now") ? now + left / 60 : x.b; rows.push(Object.assign(r, {kind: "keep", fixed: true, a: x?.state === "now" ? x.a : a, b, mins: Math.round((b - a) * 60), why: t.id === running ? ["running"] : ["fixed"]})); busy.push([a, b]); }
    else pool.push(r);
  });
  const said = r => { const f = force[r.id]; return f === "move" && !r.can.includes("move") && r.can.includes("skip") ? "skip" : r.can.includes(f) ? f : ""; }, rank = (x, y) => (said(y) === "keep") - (said(x) === "keep") || (said(y) === "short") - (said(x) === "short") || y.score - x.score || order(x.t) - order(y.t) || x.i - y.i;
  const inOrder = l => l.slice().sort((x, y) => x.review - y.review || y.urgent - x.urgent || (x.urgent ? x.due - y.due : 0) || order(x.t) - order(y.t) || x.i - y.i);
  const place = l => { const b = busy.slice(), out = new Map(); for (const r of inOrder(l)) { const a = firstGap(b, r.mins, now, end); if (a == null) return null; b.push([a, a + r.mins / 60]); out.set(r, a); } return out; };
  let today = []; const later = [], over = [];
  const tryIn = (r, mins) => { r.mins = mins; if (rows.concat(today).reduce((n, x) => n + x.mins, mins) > cap || !place([...today, r])) return false; today.push(r); return true; };
  const cut = (r, share = 1 / 3) => {     // the longest part that fits, at least this share of the task; with steps, a whole number of them
    const lo = Math.max(15, Math.ceil(r.left * share / 5) * 5);
    for (let m = Math.floor((r.left - 15) / 5) * 5; m >= lo; m -= 5) if (tryIn(r, m)) { r.kind = "short"; r.rest = r.left - m; r.cut = r.steps > 1 ? Math.min(r.steps - 1, Math.max(1, Math.round(r.steps * m / r.left))) : 0; return true; }
    return false;
  };
  for (const r of pool.sort(rank)) {
    const f = said(r); r.forced = !!f;
    if (f === "move" || f === "skip") { later.push(r); continue; }
    if (f === "short") { if (!cut(r)) { r.kind = "short"; r.mins = Math.max(15, Math.round(r.left / 10) * 5); r.rest = r.left - r.mins; r.cut = r.steps > 1 ? Math.max(1, Math.round(r.steps / 2)) : 0; over.push(r); } r.why = ["yours"]; continue; }
    if (tryIn(r, r.left)) { r.kind = "keep"; r.why = f ? ["yours"] : r.pro; continue; }
    if (f === "keep") { r.kind = "keep"; r.why = ["yours"]; over.push(r); continue; }
    if (r.can.includes("short") && cut(r, r.urgent ? 1 / 3 : 2 / 3)) { r.why = r.urgent ? ["due", r.dl] : ["nearly", r.pro]; continue; }
    later.push(r);
  }
  const one = later.filter(r => !r.forced && r.can.includes("short")).find(r => cut(r)); if (one) { later.splice(later.indexOf(one), 1); one.why = ["gap"]; }
  const spots = place(today) || new Map(); for (const [r, a] of spots) { r.a = a; r.b = a + r.mins / 60; }
  const load = new Map(days.map(d => [d.iso, loadOf(d.tasks)]));
  const send = (r, mins) => {      // the first day with room, before the linked deadline if there is one
    const ok = r.dl ? days.filter(d => d.iso <= r.dl.date) : days, late = !ok.length, list = late ? days.slice(0, 1) : ok, free = x => load.get(x.iso) + mins <= FULL_DAY, d = list.find(x => free(x) && r.next && x.iso <= r.next) || list.find(free) || list.reduce((m, x) => load.get(x.iso) < load.get(m.iso) ? x : m);
    r.to = d.iso; load.set(d.iso, load.get(d.iso) + mins); r.full = load.get(d.iso) > FULL_DAY; r.load = load.get(d.iso); if (late) r.late = true; if (r.next && r.to > r.next) r.after = true;
  };
  for (const r of [...today, ...over].filter(r => r.kind === "short")) send(r, r.rest);
  for (const r of later) {
    r.mins = 0;
    if (r.can.includes("skip") || !days.length) { r.kind = "skip"; r.why = r.forced ? ["yours"] : r.dup ? ["again", r.dup] : ["noroom"]; continue; }
    r.kind = "move"; send(r, r.left); r.why = r.late ? ["late", r.dl] : r.full ? ["least"] : r.forced ? ["yours"] : ["noroom"];
  }
  const K = {keep: 0, short: 1, move: 2, skip: 3}; rows.push(...today, ...over, ...later); rows.sort((x, y) => K[x.kind] - K[y.kind] || (x.a ?? 99) - (y.a ?? 99) || (x.to || "").localeCompare(y.to || "") || x.i - y.i);
  const did = rows.filter(r => r.kind === "keep" || r.kind === "short");
  return {rows, before: plan.work, after: did.reduce((n, r) => n + r.mins, 0), room: plan.room, over: over.reduce((n, r) => n + r.mins, 0), until: Math.max(now, ...did.map(r => r.b ?? 0))};
}
const isOver = p => p.when === "live" && (p.unfit.length > 0 || p.work > p.room && p.work > 0);
/* Carries out a proposal on the real days. dayOf(iso) returns a day to write to; id(iso, n) makes a new task id. Nothing is deleted: a moved task stays here, marked as moved. */
function applyRescue(rows, iso, dayOf, id) {
  let n = 0; const list = dayOf(iso).tasks;
  for (const r of rows) {
    const t = list.find(x => x.id === r.id); if (!t) continue;
    if (r.kind === "skip") { t.carried = true; continue; }
    if (r.kind === "move") { dayOf(r.to).tasks.push(carriedCopy(t, id(r.to, n++))); t.carried = t.moved = true; continue; }
    if (r.kind === "short") {
      const c = carriedCopy(t, id(r.to, n++)), [head, ...more] = bare(t.text).split(" — "); c.mins = r.rest; c.text = markCarried([head + " (rest)", ...more].join(" — "));
      if (r.cut) { const todo = t.sub.filter(s => !s.done), first = new Set(todo.slice(0, r.cut)); c.sub = structuredClone(todo.slice(r.cut)); t.sub = t.sub.filter(s => s.done || first.has(s)); }
      dayOf(r.to).tasks.push(c); t.mins = r.mins + Math.round(t.spent || 0);
    }
    if (!r.fixed && r.a != null) { t.start = hhmm(r.a); t.slot = slotOf(r.a); if (statedTime(t.text, t.mins)) t.text = CARRIED.test(t.text) ? markCarried(bare(t.text)) : bare(t.text); }
  }
}

/* ---------- goals and months ----------
   Month ids are "2026-12". A goal: {id, track, text, target, value} plus steps [{text, done}] or auto (a Codeforces number); frozen once its month is archived. */
const p2 = n => String(n).padStart(2, "0");
const isoPlus = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const monthEnd = id => { const [y, m] = id.split("-").map(Number); return `${id}-${p2(new Date(Date.UTC(y, m, 0)).getUTCDate())}`; };
const monthAfter = id => { const [y, m] = id.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${p2(m + 1)}`; };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = id => MONTHS[+id.slice(5) - 1];
/* Where a goal stands: what is left, the days that can still be used, and where an even pace would be today.
   todayOpen: today still has time for work, so it counts as a day. */
function pace(value, target, month, today, todayOpen = true) {
  const n = +monthEnd(month).slice(8), now = today.slice(0, 7), d = now > month ? n : now < month ? 0 : +today.slice(8);
  const left = Math.max(0, target - value), days = now > month ? 0 : now < month ? n : n - d + (todayOpen ? 1 : 0);
  return {left, days, due: target * d / n, gone: 100 * d / n};
}
function rateText({left, days}) {     // "about 5–6 a day"
  if (!left) return ""; if (!days) return "no days left"; const r = left / days, lo = Math.floor(r + 1e-9), hi = Math.ceil(r - 1e-9);
  if (days === 1) return "all of it today"; if (r >= 1) return lo === hi ? `about ${lo} a day` : `about ${lo}–${hi} a day`;
  const e = Math.floor(days / left); return e < 2 ? "about one a day" : `about one every ${e} days`;
}
/* Can this day take `mins` more? It stays under a full day, and there is a real gap for it. days: {iso, tasks, now?} (now only for today) */
function takes(d, mins, end) {
  if (loadOf(d.tasks) + mins > FULL_DAY) return false; const opt = d.now == null ? {when: "future", end} : {when: "live", now: d.now, end};
  return dayPlan([...d.tasks, {id: "?", text: "?", slot: "Any gap", mins, done: false}], opt).unfit.length === 0;
}
/* Spreads `need` equal units over the days, always giving the next one to the day that got the fewest. */
function spreadUnits(need, per, days, end) {
  const got = days.map(() => 0), open = new Set(days.keys());
  while (need > 0 && open.size) { const i = [...open].reduce((m, x) => got[x] < got[m] ? x : m); if (takes(days[i], per * (got[i] + 1), end)) { got[i]++; need--; } else open.delete(i); }
  return {rows: days.map((d, i) => ({iso: d.iso, n: got[i], mins: got[i] * per, load: loadOf(d.tasks) + got[i] * per})), missing: need};
}
/* A date written in a step, "(by 25 Dec)" -> "2026-12-25". */
function stepDate(text, month) { const m = /\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.exec(text); if (!m) return ""; const n = MONTHS.findIndex(x => x.startsWith(m[2])) + 1, y = +month.slice(0, 4) + (n < +month.slice(5) - 6 ? 1 : 0); return `${y}-${p2(n)}-${p2(m[1])}`; }
/* Gives every step a day: on or before the date written in it, otherwise evenly spread, in order. */
function spreadSteps(steps, per, days, month, end) {
  const put = days.map(d => ({...d, tasks: d.tasks.slice()})), free = steps.filter(x => !stepDate(x, month)); let k = 0, floor = 0;
  return steps.map(text => {
    const date = stepDate(text, month); let want, range;
    if (date) { const last = put.findLastIndex(d => d.iso <= date); want = Math.max(0, last); range = [...Array(want + 1).keys()].reverse(); if (last < 0) range = [...put.keys()]; }
    else { want = Math.max(floor, Math.floor((k++ + .5) * put.length / free.length)); range = [...put.keys()].filter(i => i >= want).concat([...put.keys()].filter(i => i < want && i >= floor).reverse()); }
    const i = range.find(x => takes(put[x], per, end)); if (i === undefined) return {text, iso: "", late: false};
    if (!date) floor = i; put[i].tasks.push({id: "?" + text, text, slot: "Any gap", mins: per, done: false});
    return {text, iso: put[i].iso, late: !!date && put[i].iso > date, load: loadOf(put[i].tasks)};
  });
}
/* The open task that looks most like a step, so the same work isn't planned twice. days: [{iso, tasks}]; tasks in `used` already stand for another step; `date` wins a tie. */
function looksPlanned(step, trackId, days, used = new Set(), date = "") {
  const w = [...keyWords(step)].filter(x => !["done", "sent", "first", "paper", "ready", "problems"].includes(x)); let best = null, top = 0;
  for (const d of days) for (const t of d.tasks) { if (t.done || t.carried || t.track !== trackId || used.has(t)) continue; const h = keyWords(bare(t.text)), hit = w.filter(x => h.has(x)).length, n = hit && hit + (d.iso === date ? .5 : 0); if (n > top) { top = n; best = {iso: d.iso, t}; } }
  return best;
}
/* For every step the task that seems to cover it, each task used once. */
function matchSteps(steps, trackId, days, month) { const used = new Set(); return new Map(steps.map(s => { const m = looksPlanned(s, trackId, days, used, stepDate(s, month)); if (m) used.add(m.t); return [s, m]; })); }
/* "9–15 Dec" or "30 Dec–5 Jan", as written in a month's plan -> [first, last] day */
function weekRange(dates, month) {
  const m = /(\d+)\s*([A-Za-z]{3})?\s*[–-]\s*(\d+)\s*([A-Za-z]{3})/.exec(dates); if (!m) return null; const y = +month.slice(0, 4), own = +month.slice(5);
  const at = (d, name) => { const n = MONTHS.findIndex(x => x.startsWith(name)) + 1; return n ? `${y + (n === 12 && own === 1 ? -1 : n === 1 && own === 12 ? 1 : 0)}-${p2(n)}-${p2(d)}` : ""; }, a = at(m[1], m[2] || m[4]), b = at(m[3], m[4]);
  return a && b ? [a, b] : null;
}
function weekLabel(a, b) { const s = x => monthName(x.slice(0, 7)).slice(0, 3); return a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${+b.slice(8)} ${s(b)}` : `${+a.slice(8)} ${s(a)}–${+b.slice(8)} ${s(b)}`; }
/* A first version of the next month: unfinished goals with what is left of them, and its weeks. value(g) reads a goal. */
function draftMonth(m, value) {
  const id = monthAfter(m.id), first = id + "-01", last = monthEnd(id), old = monthName(m.id), say = s => s.replaceAll(old, monthName(id)), goals = [];
  for (const g of m.goals) {
    const v = value(g), monthly = g.auto === "cfSolvedMonth"; if (!monthly && v >= g.target) continue;
    const n = {track: g.track, text: say(g.text), target: g.target, ...(g.auto ? {auto: g.auto} : {value: 0}), ...(g.priority ? {priority: g.priority} : {})};
    if (g.steps) { n.steps = g.steps.filter(s => !s.done).map(s => ({text: s.text, done: false})); n.target = n.steps.length; if (!n.target) continue; } else if (!g.auto) n.target = g.target - v;
    goals.push(n);
  }
  const weeks = [], r = m.weeks.map(w => [w, weekRange(w.dates, m.id)]).filter(x => x[1]); let from = first;
  for (const [w, [a, b]] of r) if (b >= first) { weeks.push({dates: weekLabel(a, b), steps: (w.steps || []).filter(s => !s.done).map(s => ({...s}))}); if (b >= from) from = isoPlus(b, 1); }
  while (from <= last) { weeks.push({dates: weekLabel(from, isoPlus(from, 6)), steps: []}); from = isoPlus(from, 7); }
  return {id, title: `${monthName(id)} ${id.slice(0, 4)}`, note: "", goals, weeks};
}
/* Makes a prepared month the current one. The old one is kept with its numbers as they are now. */
function switchMonth(d, id, value) {
  const old = d.month, next = d.months?.[id]; if (!next) return false;
  for (const g of old.goals) if (g.auto) { g.value = value(g); g.frozen = true; }
  delete d.months[id]; d.months[old.id] = old; d.month = next; return true;
}
/* Ticks a task and, when it was scheduled for a goal, that goal's step or number. */
function finish(d, t, v) {
  const was = !!t.done; setDone(t, v); if (!t.goal || was === !!v) return;
  const g = [d.month, ...Object.values(d.months || {})].flatMap(m => m?.goals || []).find(x => x.id === t.goal); if (!g || g.auto) return;
  if (g.steps) { const s = g.steps.find(x => x.text === t.step); if (s) { s.done = v; g.value = g.steps.filter(x => x.done).length; } }
  else if (t.units) g.value = Math.min(g.target, Math.max(0, (g.value || 0) + (v ? t.units : -t.units)));
}

/* ---------- quick add: "OS lab tomorrow 5pm 90m" ----------
   Takes the day, time and length out of the text; what is left is the task. Only clear forms count, so "Lab 3" or "800–1000" stay as they are.
   today: iso; now: hours. Returns {text, date, start (hours), mins, evening}; a missing part is "" or null. */
const DAYS3 = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], MON3 = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
function quickAdd(input, {today, now}) {
  let s = ` ${input.trim()} `, date = "", start = null, mins = null, evening = false;
  const take = (re, fn) => { const m = re.exec(s); if (!m || fn(m) === false) return false; s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length); return true; };
  const valid = (y, m, d) => { const x = `${y}-${p2(m)}-${p2(d)}`; return d >= 1 && x <= monthEnd(`${y}-${p2(m)}`) ? x : ""; }, soon = (m, d) => { const y = +today.slice(0, 4), x = valid(y, m, d); return x && x < today ? valid(y + 1, m, d) : x; };
  const clock12 = (h, m, ap) => { h = +h; m = +(m || 0); if (m > 59 || h > 12 || !h) return null; return h % 12 + (/p/i.test(ap) ? 12 : 0) + m / 60; };
  // length: 90m, 1h30, 1.5 h, 2 hours 15 min
  take(/\s(?:for\s+)?(\d{1,2}(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)(?:\s*(\d{1,2})\s*(?:m|min|mins|minutes)?)?(?=[\s,.])/i, m => { const n = Math.round(+m[1] * 60) + +(m[2] || 0); if (n < 5 || n > 720) return false; mins = n; });
  if (mins == null) take(/\s(?:for\s+)?(\d{1,3})\s*(?:m|min|mins|minutes)(?=[\s,.])/i, m => { if (+m[1] < 5 || +m[1] > 720) return false; mins = +m[1]; });
  // time: 5-6:30pm, 5pm, 17:30, at 5, noon
  take(/\s(?:at\s+|from\s+)?(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)(?=[\s,.])/i, m => { const b = clock12(m[4], m[5], m[6]); let a = clock12(m[1], m[2], m[3] || m[6]); if (a == null || b == null) return false; if (!m[3] && a > b) a = (a + 12) % 24; start = a; mins = Math.round(((b - a + 24) % 24) * 60) || null; })
    || take(/\s(?:at\s+|@\s*)?(\d{1,2})(?::(\d\d))?\s*(am|pm)(?=[\s,.])/i, m => { const a = clock12(m[1], m[2], m[3]); if (a == null) return false; start = a; })
    || take(/\s(?:at\s+|@\s*)?([01]?\d|2[0-3]):([0-5]\d)(?=[\s,.])/, m => { start = +m[1] + m[2] / 60; })
    || take(/\sat\s+(\d{1,2})(?=[\s,.])/i, m => { const h = +m[1]; if (h < 1 || h > 23) return false; start = h < 8 ? h + 12 : h; })
    || take(/\s(?:at\s+)?(noon|midnight)(?=[\s,.])/i, m => { start = /noon/i.test(m[1]) ? 12 : 24; });
  // day
  take(/\s(?:on\s+)?(\d{4})-(\d\d)-(\d\d)(?=[\s,.])/, m => (date = valid(+m[1], +m[2], +m[3])) !== "")
    || take(/\s(today|tonight|this evening)(?=[\s,.])/i, m => { date = today; evening = !/today/i.test(m[1]); })
    || take(/\sday after tomorrow(?=[\s,.])/i, () => { date = isoPlus(today, 2); }) || take(/\s(tomorrow|tomorow|tmrw|tmr)(?=[\s,.])/i, () => { date = isoPlus(today, 1); }) || take(/\sin (\d{1,2}) days?(?=[\s,.])/i, m => { date = isoPlus(today, +m[1]); })
    || take(new RegExp(`\\s(?:on\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MON3})[a-z]*(?=[\\s,.])`, "i"), m => (date = soon(MON3.split("|").indexOf(m[2].toLowerCase()) + 1, +m[1])) !== "")
    || take(new RegExp(`\\s(?:on\\s+)?(${MON3})[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?(?=[\\s,.])`, "i"), m => (date = soon(MON3.split("|").indexOf(m[1].toLowerCase()) + 1, +m[2])) !== "")
    || take(/\s(?<!\bby\s)(on\s+|next\s+|this\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(day|sday|nesday|rsday|urday)?(?=[\s,.])/i, m => {
      const w = DAYS3.indexOf(m[2].slice(0, 3).toLowerCase()), n = (w - new Date(today + "T00:00:00Z").getUTCDay() + 7) % 7 || 7; date = isoPlus(today, n); });
  if (start != null && start < DAY_START) start += 24;
  if (start != null && !date && start <= now) date = isoPlus(today, 1);     // "5pm" typed at 9 pm means tomorrow
  const text = s.replace(/\s+/g, " ").replace(/\s+([,.])/g, "$1").replace(/(?:\s|^)(?:at|on|for|from)\s*$/i, "").replace(/^[\s,.-]+|[\s,-]+$/g, "").trim();
  return {text, date, start, mins, evening};
}
/* Which area a text belongs to, learned from the words of your own tasks and the areas' names. */
const wordsOf = s => (s.toLowerCase().match(/[\p{L}&]{2,}|\p{L}+\d+/gu) || []).filter(w => !["the", "and", "for", "with", "to", "of", "in", "on", "your", "one", "at", "from", "first"].includes(w));
function learnWords(days, tracks) {
  const map = new Map(), add = (w, k, n) => { if (!map.has(w)) map.set(w, {}); const c = map.get(w); c[k] = (c[k] || 0) + n; }, seen = new Set();
  for (const [k, t] of Object.entries(tracks)) for (const w of new Set([k, ...wordsOf(t.name)])) add(w, k, 6);
  for (const d of Object.values(days)) for (const t of d.tasks) { const x = bare(t.text).split(" — ")[0]; if (seen.has(x)) continue; seen.add(x); wordsOf(x).forEach((w, i) => add(w, t.track, i ? 1 : 3)); }
  return map;
}
function guessTrack(text, map) {
  const score = {}; wordsOf(text).forEach((w, i) => { const c = map.get(w); if (!c) return; const all = Object.values(c).reduce((a, b) => a + b, 0); for (const k in c) score[k] = (score[k] || 0) + c[k] / all * Math.min(1, all / 3) * (i ? 1 : 1.5); });
  const [a, b] = Object.entries(score).sort((x, y) => y[1] - x[1]); return a && a[1] >= .5 && (!b || a[1] > b[1] * 1.15) ? a[0] : "";
}

/* ---------- splitting, durations, contest days ---------- */
/* A task in `n` parts: [{mins, steps}]; minutes in fives, nothing lost. */
function splitParts(t, n) {
  const left = minsLeft(t), todo = (t.sub || []).filter(s => !s.done); let used = 0, from = 0;
  return Array.from({length: n}, (_, i) => { const last = i === n - 1, m = last ? left - used : Math.max(5, Math.round(left / n / 5) * 5), to = last ? todo.length : Math.round(todo.length * (i + 1) / n), p = {mins: m, steps: todo.slice(from, to)}; used += m; from = to; return p; });
}
/* Planned against real time per area, from finished tasks: the minutes you gave in the review (took), else the focus timer (spent). factor: how much longer they really take (median). */
const ENOUGH = 3;
function learnTimes(days) {
  const by = {}; for (const d of Object.values(days)) for (const t of d.tasks) { const plan = t.est ?? t.mins, real = t.took ?? t.spent; if (t.done && real >= 5 && plan && !t.contest) (by[t.track] ||= []).push([plan, real]); }
  return Object.fromEntries(Object.entries(by).map(([k, l]) => { const r = l.map(([p, s]) => s / p).sort((a, b) => a - b), m = r.length >> 1; return [k, {n: l.length, plan: l.reduce((a, x) => a + x[0], 0), real: Math.round(l.reduce((a, x) => a + x[1], 0)), factor: r.length % 2 ? r[m] : (r[m - 1] + r[m]) / 2}]; }));
}
/* A better length for a task, or the same one when there is too little to go on or the plan is about right. */
function betterMins(mins, x) { return !x || x.n < ENOUGH || Math.abs(x.factor - 1) < .2 ? mins : Math.max(5, Math.round(mins * Math.min(2, Math.max(.5, x.factor)) / 5) * 5); }
/* Making room for a contest from a to b (hours): what has to change on that day. Tasks without a set time that still fit need no change. */
function contestDay(tasks, {iso, a, b, now, end, live, ...rest}) {
  const hit = new Set(), l = tasks.map(t => { const s = !t.done && !t.carried && startOf(t); if (!s || s[0] >= b || s[1] <= a) return t; hit.add(t.id); const c = {...t, text: statedTime(t.text, t.mins) ? bare(t.text) : t.text}; delete c.start; return c; });
  return rescue(l, {iso, now, end: Math.max(end, b), blocked: [[a, b]], cap: live ? Infinity : FULL_DAY - Math.round((b - a) * 60), ...rest}).rows.filter(r => hit.has(r.id) || r.kind !== "keep");
}

if (typeof module !== "undefined") module.exports = {same, hash, merge3, changes, revert, normalize, addLog, LOG_UNDO, LOG_MAX, bare, markCarried, statedTime, startOf, carries, carriedCopy, setDone, clockHours, hhmm, slotOf, minsLeft, firstGap, dayPlan, lanes, divsOf, ratedFor, contestGroups, deadlineFor, rescue, isOver, applyRescue, loadOf, FULL_DAY, sameTask, pace, rateText, spreadUnits, spreadSteps, stepDate, looksPlanned, matchSteps, weekRange, weekLabel, draftMonth, switchMonth, finish, monthEnd, monthAfter, monthName, quickAdd, learnWords, guessTrack, splitParts, learnTimes, betterMins, contestDay, ENOUGH};
