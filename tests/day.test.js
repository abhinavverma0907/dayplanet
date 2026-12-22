"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const C = require("../app/core.js");
const T = (id, slot, mins, o = {}) => ({id, text: id, slot, mins, done: false, ...o});
const live = (tasks, now, end = 23.5) => C.dayPlan(tasks, {when: "live", now, end});
const place = p => Object.fromEntries(p.blocks.map(x => [x.t.id, [C.hhmm(x.a), C.hhmm(x.b), x.state]]));

test("evening: unfinished tasks are placed after now, never in the past", () => {
  const p = live([T("cf", "Afternoon", 45), T("os", "Late afternoon", 90), T("fest", "Evening", 60), T("mail", "Evening", 30)], 20 + 41 / 60);
  assert.ok(p.blocks.every(x => x.a >= p.now));
  assert.deepEqual(place(p), {cf: ["20:45", "21:30", "later"], os: ["21:30", "23:00", "later"], mail: ["23:00", "23:30", "later"]});
  assert.deepEqual(p.unfit.map(t => t.id), ["fest"]); assert.equal(p.work, 225); assert.equal(p.room, 169);
});
test("a set time is kept, and suggestions go around it", () => {
  const p = live([T("a", "Evening", 60), T("b", "Evening", 30, {start: "20:30"}), T("c", "Evening", 30)], 20);
  assert.deepEqual(place(p), {b: ["20:30", "21:00", "later"], a: ["21:00", "22:00", "later"], c: ["20:00", "20:30", "later"]});
});
test("now, missed and done", () => {
  const at = ms => ms, p = C.dayPlan([T("now", "Evening", 60, {start: "20:00"}), T("gone", "Evening", 30, {start: "18:00"}), T("done", "Morning", 60, {done: true, doneAt: 15}), T("early", "Night", 30, {done: true, start: "22:00", doneAt: 19})], {when: "live", now: 20.5, end: 23.5, at});
  assert.deepEqual(place(live([T("x", "Evening", 60, {done: true, start: "20:00"})], 23)).x, ["20:00", "21:00", "done"]);
  assert.deepEqual(place(C.dayPlan([T("x", "Evening", 60, {done: true, start: "20:00", doneAt: 20.5})], {when: "live", now: 23, end: 23.5, at})).x, ["20:00", "20:30", "done"]);
  assert.deepEqual(place(p), {done: ["14:00", "15:00", "done"], gone: ["18:00", "18:30", "missed"], early: ["18:30", "19:00", "done"], now: ["20:00", "21:00", "now"]});
});
test("a task ends exactly now: it is missed, not current; one that starts now is current", () => {
  assert.equal(live([T("a", "Evening", 30, {start: "20:00"})], 20.5).blocks[0].state, "missed");
  assert.equal(live([T("a", "Evening", 30, {start: "20:30"})], 20.5).blocks[0].state, "now");
});
test("midnight: times before 4 am belong to the evening before", () => {
  assert.equal(C.clockHours("00:30"), 24.5); assert.equal(C.hhmm(24.5), "00:30"); assert.equal(C.clockHours("04:00"), 4); assert.equal(C.hhmm(23.999), "00:00");
  assert.deepEqual(C.startOf({text: "12:05 am · x", mins: 55}).map(x => +x.toFixed(2)), [24.08, 25]);
  const p = live([T("late", "Night", 60, {start: "23:30"})], 24.25); assert.equal(p.blocks[0].state, "now"); assert.equal(p.blocks[0].b, 24.5); assert.equal(p.room, 0);
});
test("end of day after midnight is allowed", () => assert.equal(live([T("a", "Night", 60)], 23.5, C.clockHours("01:00")).blocks.length, 1));
test("empty day, and a day that is over", () => {
  const p = live([], 20); assert.deepEqual([p.blocks, p.unfit, p.work], [[], [], 0]);
  assert.deepEqual(live([T("a", "Evening", 30)], 23.75).unfit.map(t => t.id), ["a"]);
});
test("another day: slots decide, past days never say 'no room'", () => {
  assert.deepEqual(place(C.dayPlan([T("n", "Night", 30), T("m", "Morning", 90)], {when: "future", end: 23.5})), {m: ["08:00", "09:30", "later"], n: ["21:00", "21:30", "later"]});
  const past = C.dayPlan(Array.from({length: 9}, (_, i) => T("t" + i, "Night", 60)), {when: "past", end: 23.5}); assert.equal(past.unfit.length, 0); assert.ok(past.blocks.every(x => x.state === "missed"));
  assert.equal(C.dayPlan([T("x", "Night", 60, {carried: true})], {when: "past", end: 23.5}).moved.length, 1);
});
test("time already spent shortens what is left", () => assert.deepEqual(place(live([T("a", "Evening", 60, {spent: 40})], 20)).a, ["20:00", "20:20", "later"]));
test("next free slot", () => {
  assert.equal(C.firstGap([], 30, 20.01, 23.5), 20 + 5 / 60);
  assert.equal(C.firstGap([[20, 21], [21.25, 22]], 30, 20, 23.5), 22); assert.equal(C.firstGap([[20, 21], [21.25, 22]], 15, 20, 23.5), 21);
  assert.equal(C.firstGap([[20, 23.25]], 30, 20, 23.5), null); assert.equal(C.firstGap([[22, 23], [20, 22]], 30, 20, 23.5), 23);
});
test("overlapping blocks get their own lanes", () => {
  const b = C.lanes([{a: 20, b: 21}, {a: 20.5, b: 22}, {a: 21, b: 21.5}, {a: 22, b: 23}]);
  assert.deepEqual(b.map(x => [x.lane, x.lanes]), [[0, 2], [1, 2], [0, 2], [0, 1]]);
});
test("contests: who is rated", () => {
  const r = (n, x) => C.ratedFor(n, x);
  assert.deepEqual([r("Codeforces Round 1142 (Div. 1)", 1242), r("Codeforces Round 1142 (Div. 2)", 1242), r("Codeforces Round 1142 (Div. 3)", 1242), r("Codeforces Round 9 (Div. 4)", 1242)], [false, true, true, true]);
  assert.deepEqual([r("X (Div. 2)", 2099), r("X (Div. 2)", 2100), r("X (Div. 3)", 1600), r("X (Div. 4)", 1400), r("X (Div. 1)", 1900)], [true, false, false, false, true]);
  assert.equal(r("Educational Codeforces Round 197 (Rated for Div. 2)", 1242), true); assert.equal(r("CodeTON (Codeforces Round 1, Div. 1 + Div. 2)", 1242), true);
  assert.equal(r("Good Bye 2026", 1242), null); assert.equal(r("X (Div. 2)", null), null);
});
test("contests at the same time become one, with Div. 2 chosen if you are rated in it", () => {
  const l = [1, 2, 3].map(n => ({id: 2300 + n, name: `Codeforces Round 1142 (Div. ${n})`, start: 100, mins: 180})), one = o => C.contestGroups([...l, {id: 5, name: "Good Bye 2026", start: 200, mins: 180}], o);
  const g = one({rating: 1242}); assert.equal(g.length, 2); assert.equal(g[0].title, "Codeforces Round 1142"); assert.equal(g[0].all.length, 3); assert.equal(g[0].pick.id, 2302); assert.equal(g[0].rated, true); assert.equal(g[1].rated, null);
  assert.equal(one({rating: 2300})[0].pick.id, 2301); assert.equal(one({rating: 1242, picks: {100: 2303}})[0].pick.id, 2303); assert.equal(one({rating: null})[0].pick.id, 2302);
});
