"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const C = require("../app/core.js");
const T = (id, track, slot, mins, o = {}) => ({id, text: id, track, slot, mins, done: false, ...o}), steps = n => Array.from({length: n}, (_, i) => ({text: "s" + i, done: false}));
const next = (loads, repeat = []) => loads.map((m, i) => ({iso: `2026-12-${23 + i}`, tasks: [...(m ? [T("busy" + i, "cf", "Morning", m)] : []), ...repeat.map(x => T(x, "quant", "Any gap", 0))]}));
const EVE = () => [T("OS: lesson", "os", "Late afternoon", 90, {sub: steps(16)}), T("CF catch-up", "cf", "Afternoon", 45, {sub: steps(3)}), T("Fest: build", "apps", "Evening", 60, {sub: steps(6)}), T("Club outreach", "apps", "Evening", 30), T("R&D (Novak) background", "rnd", "Night", 60, {sub: steps(4)}), T("Arithmetic", "quant", "Any gap", 10), T("Night planning", "review", "Night", 10)];
const DL = [{date: "2026-12-22", track: "rnd", text: "Send the R&D mail: Ada Novak"}, {date: "2026-12-26", track: "rnd", text: "Send the R&D mail: Omar Haddad"}];
const opt = (o = {}) => ({iso: "2026-12-22", now: 20 + 41 / 60, end: 23.5, days: next([400, 340, 400, 300, 300, 300, 300], ["Arithmetic", "Night planning"]), deadlines: DL, ...o});
const kinds = r => Object.fromEntries(r.rows.map(x => [x.id, x.kind])), row = (r, id) => r.rows.find(x => x.id === id);
const fits = (r, o) => { const l = r.rows.filter(x => x.a != null).map(x => [x.a, x.b]).sort((x, y) => x[0] - y[0]); l.forEach((x, i) => { assert.ok(x[1] <= o.end + 1e-6, "ends before the day does"); if (i) assert.ok(x[0] >= l[i - 1][1] - 1e-6, "no overlap"); }); };
const doIt = (tasks, o) => { const D = {days: {[o.iso]: {tasks}}}; o.days.forEach(d => D.days[d.iso] = {tasks: d.tasks}); const before = structuredClone(D), r = C.rescue(tasks, o); let n = 0; C.applyRescue(r.rows, o.iso, k => D.days[k] ||= {tasks: []}, k => k + "-r" + n++); return {D, before, r}; };

test("the evening with too much in it: it fits, the deadline comes first, nothing is lost", () => {
  const o = opt(), r = C.rescue(EVE(), o); fits(r, o);
  assert.equal(r.rows.length, 7); assert.equal(r.over, 0); assert.ok(r.after <= r.room); assert.equal(r.before, 305);
  assert.equal(r.rows[0].id, "R&D (Novak) background"); assert.equal(r.rows[0].why[0], "due"); assert.equal(kinds(r)["Night planning"], "keep");
  const { D } = doIt(EVE(), o), total = Object.values(D.days).flatMap(d => d.tasks).filter(t => !t.carried && !/^busy/.test(t.id)).reduce((n, t) => n + t.mins, 0); assert.equal(total, 305);
});
test("no day goes over 8 hours while another has room, and loads add up", () => {
  const {D, r} = doIt(EVE(), opt({now: 23})); assert.ok(r.rows.filter(x => x.kind === "move").length >= 3);
  for (const [k, d] of Object.entries(D.days)) if (k > "2026-12-22") assert.ok(C.loadOf(d.tasks) <= C.FULL_DAY, k);
});
test("every day is full: the lightest one is used and it says so", () => {
  const r = C.rescue([T("big", "os", "Evening", 120)], opt({now: 23, days: next([500, 470, 490])})); assert.deepEqual([r.rows[0].to, r.rows[0].full, r.rows[0].why[0]], ["2026-12-24", true, "least"]);
});
test("a linked deadline limits where a task can go", () => {
  const haddad = T("R&D (Haddad) background", "rnd", "Night", 60), r = C.rescue([haddad], opt({now: 23.2, days: next([470, 460, 450, 440, 0, 0, 0])})); assert.equal(r.rows[0].to, "2026-12-26");
  const late = C.rescue([T("R&D (Novak) x", "rnd", "Night", 60)], opt({now: 23.4})); assert.deepEqual([late.rows[0].kind, late.rows[0].late, late.rows[0].why[0]], ["move", true, "late"]);
});
test("a daily task is skipped, never copied onto a day that has it", () => {
  const {D, r} = doIt([T("Arithmetic", "quant", "Any gap", 10)], opt({now: 23.45})); assert.equal(r.rows[0].kind, "skip"); assert.equal(D.days["2026-12-23"].tasks.filter(t => t.text === "Arithmetic").length, 1); assert.equal(D.days["2026-12-22"].tasks[0].carried, true);
});
test("your own times stay; other tasks go around them", () => {
  const l = EVE(); l[3].start = "21:00"; const o = opt(), r = C.rescue(l, o); fits(r, o); const x = row(r, "Club outreach"); assert.deepEqual([x.kind, x.fixed, x.a, x.why[0]], ["keep", true, 21, "fixed"]);
});
test("the running task stays, and only the time that is left counts", () => {
  const l = EVE(); l[2].start = "20:00"; const r = C.rescue(l, opt({running: "Fest: build"})), x = row(r, "Fest: build"); assert.equal(x.kind, "keep"); assert.equal(x.mins, 19); assert.ok(r.rows.every(y => y === x || y.a == null || y.a >= 21 - 1e-6));
});
test("your choices win: keep, shorten, move", () => {
  const o = opt({force: {"OS: lesson": "keep", "R&D (Novak) background": "move", "Fest: build": "short"}}), r = C.rescue(EVE(), o), k = kinds(r); fits(r, o); assert.deepEqual([k["OS: lesson"], k["R&D (Novak) background"], k["Fest: build"]], ["keep", "move", "short"]);
  const all = C.rescue(EVE(), opt({force: Object.fromEntries(EVE().map(t => [t.id, "keep"]))})); assert.ok(all.over > 0); assert.ok(all.rows.every(x => x.kind === "keep"));
});
test("shortening splits steps and minutes, and loses none", () => {
  const {D, r} = doIt([T("OS — read", "os", "Evening", 90, {sub: steps(16)})], opt({now: 22.5})), a = D.days["2026-12-22"].tasks[0], b = D.days[r.rows[0].to].tasks.at(-1);
  assert.equal(r.rows[0].kind, "short"); assert.equal(a.mins + b.mins, 90); assert.equal(a.sub.length + b.sub.length, 16); assert.deepEqual([...a.sub, ...b.sub].map(s => s.text), steps(16).map(s => s.text)); assert.equal(b.text, "(carried) OS (rest) — read"); assert.equal(a.start, "22:30");
});
test("finished steps and time on the timer are kept", () => {
  const t = T("OS", "os", "Evening", 90, {spent: 30, sub: [{text: "d", done: true}, ...steps(5)]}), {D} = doIt([t], opt({now: 22.85})), a = D.days["2026-12-22"].tasks[0]; assert.equal(a.sub[0].done, true); assert.equal(C.minsLeft(a) + D.days["2026-12-23"].tasks.at(-1).mins, 60);
});
test("apply can be undone completely", () => { const {D, before} = doIt(EVE(), opt()), s = C.changes(before, D); assert.ok(s.length); assert.ok(C.revert(D, s)); assert.deepEqual(D, before); });
test("nothing to do, no days ahead, past the end, and a contest", () => {
  assert.deepEqual(C.rescue([], opt()).rows, []); assert.equal(C.isOver(C.dayPlan([], {when: "live", now: 20, end: 23.5})), false);
  assert.equal(C.rescue([T("x", "os", "Evening", 60)], opt({now: 24.5, days: []})).rows[0].kind, "skip");
  assert.ok(C.rescue(EVE(), opt({now: 24.2})).rows.every(x => x.kind === "move" || x.kind === "skip"));
  const o = opt({blocked: [[20.7, 23 + 5 / 60]]}), r = C.rescue(EVE(), o); assert.ok(r.rows.every(x => x.a == null || x.a >= 23 + 5 / 60 - 1e-6)); assert.ok(r.after <= 25);
});
test("deadlines link by area and a telling word only", () => {
  const f = (text, track) => C.deadlineFor({text, track}, DL, "2026-12-22")?.date; assert.equal(f("R&D (Haddad) background: bandits", "rnd"), "2026-12-26"); assert.equal(f("R&D: send the mail", "rnd"), undefined); assert.equal(f("Novak", "cf"), undefined);
});
test("a series: today's part ranks above loose tasks, and a move past the next part is marked", () => {
  const days = next([465, 300, 300]); days[0].tasks.push(T("OS: lesson 2", "os", "Evening", 0)); const l = [T("Loose", "os", "Morning", 60), T("OS: lesson 1", "os", "Night", 60)];
  assert.equal(kinds(C.rescue(l, opt({now: 22.5, days})))["OS: lesson 1"], "keep");
  const r = C.rescue([l[1]], opt({now: 23.4, days})); assert.deepEqual([r.rows[0].to, r.rows[0].after], ["2026-12-24", true]);
});
test("a task that nearly fits is cut instead of moved", () => { const r = C.rescue([T("A", "os", "Evening", 90)], opt({now: 22.25})); assert.deepEqual([r.rows[0].kind, r.rows[0].mins, r.rows[0].rest, r.rows[0].why[0]], ["short", 75, 15, "nearly"]); });
