"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const C = require("../app/core.js");
const T = (mins, o = {}) => ({id: "t" + Math.random(), text: "x", track: "cf", slot: "Morning", mins, done: false, ...o}), days = loads => loads.map((m, i) => ({iso: C.monthEnd("2026-12").slice(0, 8) + (23 + i), tasks: m ? [T(m)] : []}));
test("pace: what is left and per day", () => {
  const p = C.pace(46, 100, "2026-12", "2026-12-22"); assert.deepEqual([p.left, p.days, Math.round(p.due)], [54, 10, 71]); assert.equal(C.rateText(p), "about 5–6 a day");
  const say = (...a) => C.rateText(C.pace(...a)); assert.equal(say(46, 100, "2026-12", "2026-12-22", false), "about 6 a day"); assert.equal(say(4, 6, "2026-12", "2026-12-22"), "about one every 5 days"); assert.equal(say(0, 8, "2026-12", "2026-12-22"), "about one a day");
  assert.equal(say(98, 100, "2026-12", "2026-12-31"), "all of it today"); assert.equal(say(9, 10, "2026-12", "2026-12-31", false), "no days left"); assert.equal(say(100, 100, "2026-12", "2026-12-05"), ""); assert.equal(say(120, 100, "2026-12", "2026-12-05"), "");
  assert.deepEqual([C.pace(0, 31, "2027-01", "2026-12-30").days, C.pace(0, 5, "2026-12", "2027-01-02").days, C.pace(0, 28, "2027-02", "2027-02-14").due], [31, 0, 14]);
});
test("units: even, never over 8 hours, and says what didn't fit", () => {
  const r = C.spreadUnits(12, 30, days([425, 360, 420, 385, 415, 420, 345, 395, 410]), 23.5); assert.equal(r.rows.reduce((n, x) => n + x.n, 0) + r.missing, 12); assert.ok(r.rows.every(x => x.load <= C.FULL_DAY)); assert.equal(r.missing, 0); assert.ok(Math.max(...r.rows.map(x => x.n)) <= 3);
  const full = C.spreadUnits(5, 30, days([480, 460, 450]), 23.5); assert.deepEqual([full.rows.map(x => x.n), full.missing], [[0, 0, 1], 4]);
  assert.deepEqual(C.spreadUnits(3, 30, [], 23.5), {rows: [], missing: 3}); assert.deepEqual(C.spreadUnits(4, 30, days([0, 0]), 23.5).rows.map(x => x.n), [2, 2]);
});
test("today only takes what fits before the day ends", () => { const r = C.spreadUnits(4, 30, [{iso: "2026-12-22", tasks: [T(60)], now: 21.5}], 23.5); assert.deepEqual([r.rows[0].n, r.missing], [2, 2]); });
test("steps: dates are kept, the rest is spread in order", () => {
  const r = C.spreadSteps(["A (by 25 Dec)", "B (27 Dec)", "C", "D"], 60, days([60, 60, 60, 60, 60, 60]), "2026-12", 23.5); assert.deepEqual(r.map(x => x.iso.slice(8)), ["25", "27", "24", "27"]); assert.ok(r[2].iso <= r[3].iso);
  const busy = C.spreadSteps(["A (by 25 Dec)"], 60, days([60, 60, 470]), "2026-12", 23.5); assert.equal(busy[0].iso, "2026-12-24");
  const past = C.spreadSteps(["A: 19 Dec"], 60, days([60, 60]), "2026-12", 23.5); assert.deepEqual([past[0].iso, past[0].late], ["2026-12-23", true]);
  assert.equal(C.spreadSteps(["A"], 60, days([480]), "2026-12", 23.5)[0].iso, ""); assert.equal(C.stepDate("5 Jan", "2026-12"), "2027-01-05"); assert.equal(C.stepDate("Lab 3", "2026-12"), "");
});
test("a step that is planned already is recognised", () => {
  const d = [{iso: "2026-12-28", tasks: [T(90, {track: "os", text: "(carried) OS: Lab 3 Q3: the mini shell"})]}]; assert.equal(C.looksPlanned("Mini shell (Lab 3)", "os", d).iso, "2026-12-28"); assert.equal(C.looksPlanned("Lab 9: pthreads", "os", d), null); assert.equal(C.looksPlanned("Mini shell", "cf", d), null);
});
test("weeks across a new year", () => {
  assert.deepEqual(C.weekRange("9–15 Dec", "2026-12"), ["2026-12-09", "2026-12-15"]); assert.deepEqual(C.weekRange("30 Dec–5 Jan", "2026-12"), ["2026-12-30", "2027-01-05"]); assert.deepEqual(C.weekRange("30 Dec–5 Jan", "2027-01"), ["2026-12-30", "2027-01-05"]); assert.equal(C.weekRange("soon", "2026-12"), null);
});
const MONTH = () => ({id: "2026-12", title: "December 2026", note: "", goals: [{id: "a", track: "cf", text: "~100 solved in December", auto: "cfSolvedMonth", target: 100}, {id: "b", track: "cf", text: "Rating", auto: "cfRating", target: 1100}, {id: "c", track: "os", text: "OS", target: 3, value: 1, steps: [{text: "one", done: true}, {text: "two", done: false}, {text: "three", done: false}]}, {id: "d", track: "course", text: "Done", target: 2, value: 2}, {id: "e", track: "rnd", text: "Mails", target: 5, value: 2}], weeks: [{dates: "23–29 Dec", steps: []}, {dates: "30 Dec–5 Jan", steps: [{track: "cf", text: "DP", done: false}, {track: "cf", text: "old", done: true}]}]});
const val = g => ({cfSolvedMonth: 88, cfRating: 1242})[g.auto] ?? g.value ?? 0;
test("next month: only what is unfinished, with its weeks", () => {
  const n = C.draftMonth(MONTH(), val); assert.deepEqual([n.id, n.title], ["2027-01", "January 2027"]); assert.deepEqual(n.goals.map(g => [g.text, g.target]), [["~100 solved in January", 100], ["OS", 2], ["Mails", 3]]);
  assert.deepEqual(n.weeks.map(w => w.dates), ["30 Dec–5 Jan", "6–12 Jan", "13–19 Jan", "20–26 Jan", "27 Jan–2 Feb"]); assert.deepEqual(n.weeks[0].steps.map(s => s.text), ["DP"]);
  assert.deepEqual(C.draftMonth({...MONTH(), weeks: []}, val).weeks.map(w => w.dates)[0], "1–7 Jan");
});
test("switching months freezes the old numbers, and can be undone", () => {
  const D = {month: MONTH(), months: {"2027-01": C.draftMonth(MONTH(), val)}}, was = structuredClone(D); assert.equal(C.switchMonth(D, "2027-02", val), false); assert.equal(C.switchMonth(D, "2027-01", val), true);
  assert.equal(D.month.id, "2027-01"); assert.deepEqual([D.months["2026-12"].goals[0].value, D.months["2026-12"].goals[0].frozen, Object.keys(D.months)], [88, true, ["2026-12"]]); assert.ok(C.revert(D, C.changes(was, D))); assert.deepEqual(D, was);
});
test("finishing a scheduled task moves its goal, once", () => {
  const D = {month: MONTH()}, s = {goal: "c", step: "two", done: false}, u = {goal: "e", units: 2, done: false}; C.finish(D, s, true); C.finish(D, s, true); assert.equal(D.month.goals[2].value, 2); C.finish(D, s, false); assert.equal(D.month.goals[2].value, 1);
  C.finish(D, u, true); C.finish(D, u, true); assert.equal(D.month.goals[4].value, 4); C.finish(D, u, false); assert.equal(D.month.goals[4].value, 2); C.finish(D, {goal: "gone"}, true); C.finish(D, {goal: "a", units: 3}, true); assert.equal(D.month.goals[0].value, undefined);
});
test("goal tasks with the same words are never taken for a daily habit", () => assert.deepEqual([C.sameTask({text: "CF: 2 extra", goal: "a"}, {text: "CF: 2 extra", goal: "a"}), C.sameTask({text: "(carried) Z"}, {text: "Z"})], [false, true]));
test("one planned task stands for one step", () => {
  const q = (iso) => ({iso, tasks: [T(30, {track: "quant", text: "Probability practice"})]}), m = C.matchSteps(["Probability day 3: 23 Dec", "Probability day 4: 26 Dec", "Probability day 5: 30 Dec"], "quant", [q("2026-12-23"), q("2026-12-30")], "2026-12");
  assert.deepEqual([...m.values()].map(x => x?.iso), ["2026-12-23", "2026-12-30", undefined]);
});
