"use strict";
// Run from the project folder:  node --test tests/
const test = require("node:test"), assert = require("node:assert/strict");
const C = require("../app/core.js"), copy = structuredClone;
const T = (id, o = {}) => ({id, text: id, mins: 30, done: false, ...o});
const data = () => ({version: 2, settings: {}, log: [], deadlines: [{id: "x", date: "2026-12-25", text: "a"}], days: {d1: {focus: "", tasks: [T("a", {sub: [{text: "s1", done: false}, {text: "s2", done: false}]}), T("b"), T("c")]}, d2: {focus: "", tasks: []}}});
const edit = (d, f) => { const x = copy(d); f(x); return x; };

test("merge keeps changes made on both sides", () => {
  const b = data(), m = edit(b, d => d.days.d1.tasks[0].done = true), t = edit(b, d => { d.days.d1.tasks[1].text = "new"; d.days.d2.tasks.push(T("z")); });
  const r = C.merge3(b, m, t);
  assert.equal(r.days.d1.tasks[0].done, true); assert.equal(r.days.d1.tasks[1].text, "new"); assert.equal(r.days.d2.tasks[0].id, "z");
});
test("merge: tasks added on both sides are all kept", () => {
  const b = data(), r = C.merge3(b, edit(b, d => d.days.d2.tasks.push(T("m"))), edit(b, d => d.days.d2.tasks.push(T("t"))));
  assert.deepEqual(r.days.d2.tasks.map(x => x.id), ["m", "t"]);
});
test("merge: a delete holds, unless the other side edited that task", () => {
  const b = data(), del = edit(b, d => d.days.d1.tasks.splice(1, 1));
  assert.deepEqual(C.merge3(b, del, edit(b, d => d.days.d1.focus = "x")).days.d1.tasks.map(x => x.id), ["a", "c"]);
  assert.ok(C.merge3(b, del, edit(b, d => d.days.d1.tasks[1].text = "edited")).days.d1.tasks.some(x => x.text === "edited"));
  assert.ok(C.merge3(b, edit(b, d => d.days.d1.tasks[1].text = "edited"), del).days.d1.tasks.some(x => x.text === "edited"));
});
test("merge: same field on both sides, this page wins; steps merge one by one", () => {
  const b = data();
  assert.equal(C.merge3(b, edit(b, d => d.days.d1.focus = "mine"), edit(b, d => d.days.d1.focus = "theirs")).days.d1.focus, "mine");
  const r = C.merge3(b, edit(b, d => d.days.d1.tasks[0].sub[0].done = true), edit(b, d => d.days.d1.tasks[0].sub[1].done = true));
  assert.deepEqual(r.days.d1.tasks[0].sub.map(s => s.done), [true, true]);
});
const CASES = {
  "edit a field": d => d.days.d1.tasks[0].done = true, "add a field": d => d.days.d1.tasks[0].carried = true, "remove a field": d => delete d.days.d1.tasks[0].sub,
  "add a task": d => d.days.d2.tasks.push(T("n")), "delete the first and last task": d => { d.days.d1.tasks.pop(); d.days.d1.tasks.shift(); }, "remove a step": d => d.days.d1.tasks[0].sub.shift(),
  "move a task to another day": d => { const [t] = d.days.d1.tasks.splice(1, 1); t.id = "b2"; d.days.d2.tasks.unshift(t); }, "delete a deadline": d => d.deadlines.pop(),
};
for (const [name, f] of Object.entries(CASES)) test("undo: " + name, () => {
  const was = data(), now = edit(was, f), steps = JSON.parse(JSON.stringify(C.changes(was, now)));   // JSON: as after a reload
  assert.ok(steps.length); assert.equal(C.revert(now, steps), true); assert.deepEqual(now, was);
});
test("undo leaves unrelated later edits alone", () => {
  const was = data(), now = edit(was, CASES["add a task"]), steps = C.changes(was, now); now.days.d1.focus = "later";
  assert.equal(C.revert(now, steps), true); assert.equal(now.days.d1.focus, "later"); assert.equal(now.days.d2.tasks.length, 0);
});
test("undo changes nothing if any part was edited since", () => {
  const was = data(), now = edit(was, d => { d.days.d1.tasks[1].carried = true; d.days.d2.tasks.push(T("n")); }), steps = C.changes(was, now);
  now.days.d2.tasks[0].done = true; const before = copy(now);
  assert.equal(C.revert(now, steps), false); assert.deepEqual(now, before);
});
test("version 1 data: stable ids, old log kept, nothing else touched", () => {
  const v1 = {version: 1, settings: {name: "x", autoLog: [{t: 5, text: "ticked"}]}, month: {id: "2026-12", goals: [{track: "cf", text: "g"}, {track: "cf", text: "g"}]}, deadlines: [{date: "2026-12-25", text: "a", track: "cf"}], days: {d: {tasks: [T("a")]}}};
  const a = C.normalize(copy(v1)), b = C.normalize(copy(v1));
  assert.deepEqual(a, b); assert.deepEqual(C.normalize(copy(a)), a); assert.notEqual(a.month.goals[0].id, a.month.goals[1].id);
  assert.equal(a.log[0].text, "ticked"); assert.equal(a.settings.dayEnd, "23:30"); assert.equal(a.settings.cfPrefer, "div2"); assert.deepEqual(a.days, v1.days);
});
test("the log stays small: undo is kept for the newest lines only", () => {
  const d = {log: []}; for (let i = 0; i < C.LOG_MAX + 20; i++) C.addLog(d, {id: "" + i, ops: []});
  assert.equal(d.log.length, C.LOG_MAX); assert.equal(d.log.filter(x => x.ops).length, C.LOG_UNDO); assert.ok(d.log[0].ops);
});
test("carrying a task counts, and leaves finished steps and the timer behind", () => {
  const t = T("a", {text: "9:20–10:35 pm · Lab", start: "21:20", spent: 12, sub: [{text: "1", done: true}, {text: "2", done: false}]});
  const c1 = C.carriedCopy(t, "b"), c2 = C.carriedCopy(c1, "c");
  assert.equal(c1.text, "(carried) Lab"); assert.equal(c2.text, "(carried) Lab"); assert.equal(c1.carries, 1); assert.equal(c2.carries, 2); assert.equal(c2.origin, "a");
  assert.equal(c1.sub.length, 1); assert.ok(!("spent" in c1) && !("start" in c1)); assert.equal(t.sub.length, 2);
  assert.equal(C.carries({text: "(carried) old"}), 1); assert.equal(C.carriedCopy({id: "o", text: "(carried) old"}, "p").carries, 2);
});
test("start times: the field wins, then the text, then nothing", () => {
  assert.deepEqual(C.startOf({text: "9:00 am · x", start: "21:30", mins: 60}), [21.5, 22.5]);
  assert.deepEqual(C.startOf({text: "9:20–10:20 pm · x"}).map(x => +x.toFixed(2)), [21.33, 22.33]);
  assert.deepEqual(C.startOf({text: "11:30 pm – 12:30 am · x"}), [23.5, 24.5]);
  assert.equal(C.startOf({text: "x"}), null); assert.equal(C.startOf({text: "x", start: "25:00"}), null);
});
