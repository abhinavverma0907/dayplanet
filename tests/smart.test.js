"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const C = require("../app/core.js");
const q = (s, now = 21) => { const r = C.quickAdd(s, {today: "2026-12-22", now}); return [r.text, r.date.slice(5), r.start == null ? null : C.hhmm(r.start), r.mins]; };   // 22 Dec 2026 is a Tuesday
const eq = (l, now) => l.forEach(([s, ...want]) => assert.deepEqual(q(s, now), want, s));
test("quick add: the example, and ways to write a length", () => eq([
  ["OS lab tomorrow 5pm 90m", "OS lab", "12-23", "17:00", 90], ["Revise paging 1h30", "Revise paging", "", null, 90], ["Revise paging 1.5h", "Revise paging", "", null, 90], ["Revise paging for 2 hours 15 min", "Revise paging", "", null, 135], ["Read 45 min", "Read", "", null, 45], ["Call home for 10 minutes", "Call home", "", null, 10]]));
test("quick add: times", () => eq([
  ["Gym 6:30pm", "Gym", "12-23", "18:30", null], ["Gym at 17:30 tomorrow", "Gym", "12-23", "17:30", null], ["Mock interview thu 5-6:30pm", "Mock interview", "12-24", "17:00", 90], ["Class 11am to 1pm tomorrow", "Class", "12-23", "11:00", 120], ["Tea at 5 tomorrow", "Tea", "12-23", "17:00", null], ["Lunch noon fri", "Lunch", "12-25", "12:00", null], ["Class at 9 tomorrow", "Class", "12-23", "09:00", null], ["Sleep midnight", "Sleep", "", "00:00", null], ["Log scores 12:30am", "Log scores", "", "00:30", null]]));
test("quick add: a time still ahead means today, a past one means tomorrow", () => { assert.deepEqual(q("Gym 6pm", 15), ["Gym", "", "18:00", null]); assert.deepEqual(q("Gym 6pm", 19), ["Gym", "12-23", "18:00", null]); });
test("quick add: days", () => eq([
  ["Mail Prof on friday", "Mail Prof", "12-25", null, null], ["Quiz tue", "Quiz", "12-29", null, null], ["Quiz next Monday", "Quiz", "12-28", null, null], ["Talk draft 4 jan", "Talk draft", "", null, null], ["Pay fees dec 28", "Pay fees", "12-28", null, null], ["Trip in 3 days", "Trip", "12-25", null, null], ["Plan day after tomorrow", "Plan", "12-24", null, null], ["Quiz on 2026-12-30", "Quiz", "12-30", null, null], ["Read tonight", "Read", "12-22", null, null]].map(x => x[0] === "Talk draft 4 jan" ? ["Talk draft 4 jan", "Talk draft", "01-04", null, null] : x)));
test("quick add: ordinary numbers and words are left alone", () => eq([
  ["OS: Lab 3 Q2", "OS: Lab 3 Q2", "", null, null], ["CF 800–1000, 3 main", "CF 800–1000, 3 main", "", null, null], ["Read 4 papers", "Read 4 papers", "", null, null], ["Finish draft by friday", "Finish draft by friday", "", null, null], ["Sunday", "", "12-27", null, null], ["24h CTF", "24h CTF", "", null, null], ["Money matters", "Money matters", "", null, null], ["Fix 32:99 bug", "Fix 32:99 bug", "", null, null], ["31 feb thing", "31 feb thing", "", null, null], ["", "", "", null, null]]));
test("quick add: the area comes from your own words", () => {
  const T = (track, text) => ({track, text}), m = C.learnWords({a: {tasks: [T("os", "OS: Lab 3 Q1"), T("os", "OS: lesson on paging"), T("cf", "CF: Graphs"), T("quant", "Arithmetic, 2 runs"), T("apps", "Fest: build")]}}, {os: {name: "OS (CS 101/102)"}, cf: {name: "Codeforces / DSA"}, quant: {name: "Numbers (side)"}, apps: {name: "Applications / Fest"}});
  assert.deepEqual(["OS lab", "arithmetic", "codeforces virtual", "fest issue", "paging notes", "buy milk"].map(s => C.guessTrack(s, m)), ["os", "quant", "cf", "apps", "os", ""]);
});
test("splitting loses no minutes and no steps", () => {
  const t = {text: "x", mins: 100, spent: 5, sub: [{text: "d", done: true}, ...[1, 2, 3, 4, 5].map(n => ({text: "s" + n, done: false}))]};
  for (const n of [2, 3, 4]) { const p = C.splitParts(t, n); assert.equal(p.reduce((a, x) => a + x.mins, 0), 95); assert.deepEqual(p.flatMap(x => x.steps.map(s => s.text)), ["s1", "s2", "s3", "s4", "s5"]); assert.ok(p.every(x => x.mins >= 5)); }
  assert.deepEqual(C.splitParts({mins: 60}, 2), [{mins: 30, steps: []}, {mins: 30, steps: []}]);
});
test("durations: a suggestion needs 3 timed tasks and a real difference", () => {
  const d = (...l) => ({a: {tasks: l.map(([mins, spent, o]) => ({track: "os", mins, spent, done: true, ...o}))}}), f = (...l) => C.learnTimes(d(...l)).os;
  assert.equal(C.betterMins(60, f([60, 90], [60, 90])), 60); assert.equal(C.betterMins(60, f([60, 90], [90, 135], [30, 45])), 90); assert.equal(C.betterMins(60, f([60, 66], [90, 95], [30, 30])), 60);
  assert.equal(C.betterMins(60, f([60, 600], [60, 600], [60, 600])), 120); assert.equal(C.betterMins(10, f([60, 10], [60, 10], [60, 10])), 5); assert.equal(f([90, 90, {est: 60}]).factor, 1.5); assert.deepEqual(C.learnTimes({a: {tasks: [{track: "os", mins: 30, done: true}, {track: "os", mins: 30, spent: 20, done: false}]}}), {}); assert.equal(C.betterMins(45, undefined), 45);
});
const T = (id, slot, mins, o = {}) => ({id, text: id, track: "os", slot, mins, done: false, ...o}), next = [0, 1, 2].map(i => ({iso: `2026-12-${25 + i}`, tasks: []})), opt = {iso: "2026-12-24", a: 20 + 5 / 60, b: 22 + 35 / 60, now: 8, end: 23.5, live: false, days: next};
test("contest: only what is in its way moves", () => {
  const r = C.contestDay([T("free", "Morning", 60), T("clash", "Evening", 60, {start: "20:30"}), T("fine", "Evening", 60, {start: "18:00"})], opt); assert.deepEqual(r.map(x => [x.id, x.kind]), [["clash", "keep"]]); assert.ok(r[0].b <= opt.a + 1e-6 || r[0].a >= opt.b - 1e-6); assert.ok(r[0].b <= 18 + 1e-6 || r[0].a >= 19 - 1e-6);
});
test("contest: the day stays under 8 hours, and a finished task is left alone", () => {
  const l = [T("a", "Morning", 150), T("b", "Afternoon", 150), T("c", "Evening", 60), T("d", "Evening", 20, {done: true, start: "20:30"})], r = C.contestDay(l, opt), gone = r.filter(x => x.kind !== "keep").reduce((n, x) => n + (x.rest || x.left), 0); assert.ok(360 - gone + 150 <= C.FULL_DAY); assert.ok(!r.some(x => x.id === "d"));
});
test("contest: only divisions rated for you are offered", () => {
  const l = [1, 2, 3].map(n => ({id: n, name: `Codeforces Round 9 (Div. ${n})`, start: 5, mins: 120})), g = o => C.contestGroups(l, o)[0]; assert.deepEqual(g({rating: 1242}).open.map(c => c.id), [2, 3]); assert.equal(g({rating: 1242, picks: {5: 1}}).pick.id, 2); assert.equal(g({rating: 1242, picks: {5: 3}}).pick.id, 3); assert.equal(g({}).open.length, 3);
});
test("durations: minutes from the review win over the timer, contests don't count", () => {
  const T2 = (mins, o) => ({track: "cf", mins, done: true, ...o}), f = (...l) => C.learnTimes({a: {tasks: l}}).cf; assert.equal(f(T2(60, {spent: 10, took: 90})).factor, 1.5); assert.equal(f(T2(150, {spent: 150, contest: 7})), undefined);
});
test("whole: a rescue that never cuts a task", () => { const r = C.rescue([T("a", "Evening", 90), T("b", "Evening", 90)], {iso: "2026-12-24", now: 21, end: 23.5, days: next, whole: true}); assert.deepEqual(r.rows.map(x => x.kind).sort(), ["keep", "move"]); });
