"use strict";
/* Things the planner does by itself. Runs every minute while a tab is open, hidden or not, and when you come back to it.
   Switches: D.settings.auto = {cf, practice, carry, draft, remind}; a missing switch means on. D.log keeps what was done, why, and how to undo it.
   Every run starts from the newest data.json, and one tab works at a time. */

const AUTO = {
  cf: ["Tick solved Codeforces problems", "When a problem is accepted, its step ticks itself. Checked every 5 minutes, if you gave a handle in Settings, Your setup."],
  practice: ["Tick your daily practice when you log its score", "Filling in the score in the night review ticks that day's practice task. Name the practice in Settings, Your setup."],
  carry: ["Carry unfinished tasks to the new day", "Runs once after 4 am, for yesterday only. Skips tasks the new day already has."],
  draft: ["Write down the day's results", "After 4 am, fills empty review boxes with what got done and what didn't."],
  tired: ["Ask about tasks that keep slipping", "After a task is carried over 3 times, you choose: split, shorten, reschedule or drop it."],
  learn: ["Suggest better durations", "Compares planned with real time. Needs 3 finished tasks in an area with the focus timer or minutes from the review."],
  review: ["Offer the evening review", "From an hour before your day ends. It drafts tomorrow and waits for your approval."],
  remind: ["Desktop reminders", "Tasks with a set time, contests 15 minutes ahead, deadlines due today, and once a day when there is more work than time. Needs a planner tab open."],
};
const autoOn = k => D.settings.auto?.[k] !== false;
const autoDlg = () => document.getElementById("auto");
const practice = () => (D.settings.practice || "").trim();       // what you practise and score every day, from Setup; "" = nothing
const isPractice = t => !!practice() && t.text.toLowerCase().includes(practice().toLowerCase());
const problemId = l => { const m = String(l || "").match(/codeforces\.com\/(?:contest\/(\d+)\/problem|problemset\/problem\/(\d+))\/([A-Z]\d?)/i); return m ? (m[1] || m[2]) + m[3].toUpperCase() : ""; };
/* Does `fn`, which returns what it did in words ("" = nothing). Logs it with the reason and the way back, and returns the log line. */
function auto(kind, why, fn, keep = []) {
  const [text, ops] = act(fn, keep); if (!text) return null;
  return addLog(D, {id: `l-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, t: Date.now(), kind, text, why, ops});
}
function undoLog(id) {            // false = something in it has changed since, so nothing was touched
  const e = D.log.find(x => x.id === id); if (!e?.ops || !revert(D, e.ops)) return false;
  delete e.ops; e.undone = Date.now(); return true;
}

/* ---------- Codeforces ---------- */
let cfAt = 0;
async function fetchSolved() {
  if (Date.now() - cfAt < 29e4 || !D.settings.cfHandle) return null;
  cfAt = Date.now();
  try {
    const r = await (await fetch(`https://codeforces.com/api/user.status?handle=${encodeURIComponent(D.settings.cfHandle)}&from=1&count=2000`)).json(); if (r.status !== "OK") return null;
    const m = new Map(); r.result.forEach(s => { if (s.verdict !== "OK") return; const k = `${s.problem.contestId}${s.problem.index}`; m.set(k, Math.min(m.get(k) ?? Infinity, s.creationTimeSeconds)); });
    return m;
  } catch { return null; }          // offline: try again in 5 minutes
}
function tickSolved(solved) {     // s.auto: ticked once; if you untick or undo it, it stays that way
  const names = new Set();
  return auto("cf", "Codeforces shows an accepted solution", () => {
    for (const d of Object.values(D.days)) for (const t of d.tasks) {
      let hit = false;
      for (const s of t.sub || []) if (!s.done && !s.auto && solved.has(problemId(s.link))) { s.done = s.auto = hit = true; names.add(problemId(s.link)); }
      if (!t.sub?.length && !t.done && !t.auto && solved.has(problemId(t.link))) { t.auto = true; finish(D, t, true); names.add(problemId(t.link)); }
      else if (hit && !t.done && t.sub.every(s => s.done)) finish(D, t, true);
    }
    return names.size ? `${[...names].join(", ")} solved and ticked` : "";
  }, ["auto"]);
}

/* ---------- the daily practice ---------- */
function tickPractice() {
  return auto("practice", `You logged a score for ${practice()} in the review`, () => {
    let n = 0;
    for (const k of [logicalDay(), addDays(logicalDay(), -1)]) { const d = D.days[k]; if (parseFloat(d?.review?.practice) > 0) d.tasks.filter(t => isPractice(t) && !t.done && !t.auto).forEach(t => { t.auto = true; finish(D, t, true); t.sub?.forEach(s => s.done = true); n++; }); }
    return n ? `${practice()} ticked` : "";
  }, ["auto"]);
}

/* ---------- a new day starts at 4 am, because the night plan runs past midnight ---------- */
const logicalDay = () => isoOf(new Date(Date.now() - 4 * 36e5));
function dayResults(iso) {
  const d = peek(iso), name = t => bare(t.text).replace(/\.$/, ""), real = d.tasks.filter(t => t.track !== "review"), by = iso in cfByDay() ? cfByDay()[iso] : 0, spent = sum(d.tasks, t => t.spent);
  return [[...real.filter(t => t.done).map(name), by ? `${plural(by, "Codeforces problem")} solved` : "", spent ? `${spentText(spent)} on the focus timer` : ""].filter(Boolean).join("\n"), real.filter(t => !t.done).map(t => { const s = t.sub || [], n = s.filter(x => x.done).length; return name(t) + (n ? ` (${n} of ${s.length} steps done)` : ""); }).join("\n")];
}
function writeResults(iso) {       // fills only the boxes that are still empty
  const d = D.days[iso]; if (!d?.tasks.length) return false;
  const r = d.review ||= blankDay().review, [won, slipped] = dayResults(iso), a = !r.wins && won, b = !r.slipped && slipped;
  if (a) r.wins = won; if (b) r.slipped = slipped;
  return !!(a || b);
}
function carryOver(from, to, why) {   // used by the automation and by the button in the night review
  const src = D.days[from]; if (!src) return null;
  const there = peek(to).tasks, left = src.tasks.filter(t => !t.done && !t.carried && !t.contest && t.track !== "review" && !there.some(x => sameTask(x, t) || isPractice(x) && isPractice(t)));
  if (!left.length) return null;
  day(to);                         // made first, so undoing the carry never removes the day itself
  const e = auto("carry", why, () => {
    left.forEach((t, n) => { day(to).tasks.push(carriedCopy(t, `${to}-a${Date.now()}${n}`)); t.carried = true; });
    return `${plural(left.length, "task")} carried over from ${nice(from, SHORT)}`;
  });
  return {id: e.id, count: left.length};
}
function newDay() {                // returns the log lines it made
  const iso = logicalDay(), prev = addDays(iso, -1); if (D.settings.autoDay === iso) return null;
  D.settings.autoDay = iso; const made = [];
  if (autoOn("draft")) made.push(auto("draft", "The review was still empty when the new day began", () => writeResults(prev) ? `Results written for ${nice(prev, SHORT)}` : ""));
  if (autoOn("carry")) { const c = carryOver(prev, iso, `Unfinished at the end of the day, and not already on the list for ${nice(iso, SHORT)}`); if (c) made.push(D.log.find(x => x.id === c.id)); }
  return made.filter(Boolean);
}

/* ---------- reminders ---------- */
const canNotify = () => "Notification" in window && Notification.permission === "granted";
function notify(key, title, body, go) {
  const sent = JSON.parse(localStorage.getItem("planner-sent") || "[]"); if (key && sent.includes(key)) return;
  if (key) localStorage.setItem("planner-sent", JSON.stringify([key, ...sent].slice(0, 80)));
  const n = new Notification(title, {body, tag: key || "planner"}); n.onclick = () => { window.focus(); go?.(); n.close(); };
}
function remind() {
  if (!autoOn("remind") || !canNotify()) return;
  const now = Date.now(), due = ms => now >= ms && now - ms < 5 * 6e4;
  for (const iso of [addDays(todayISO(), -1), todayISO()]) for (const t of peek(iso).tasks) {
    const s = !t.done && !t.carried && startOf(t); if (!s) continue;
    const at = new Date(iso + "T00:00:00").getTime() + s[0] * 36e5;
    if (due(at)) notify(`t:${t.id}:${at}`, bare(t.text), `Starts now${t.mins ? `, ${duration(t.mins)}` : ""}`, () => findOnDay(iso, t.id));
  }
  groupsOf(contests).forEach(c => { const at = c.start * 1000 - 9e5; if (now >= at && now < c.start * 1000) notify("c:" + c.start, groupName(c), `Starts at ${clock(c.start)}`); });
  if (overNow() && hoursOn(logicalDay(), now) >= 12) notify("r:" + logicalDay(), "More work than time left today", "Open Rescue my day to see a plan that fits.", openRescue);
  if (reviewDue()) notify("v:" + logicalDay(), "Evening review", "Under a minute. It ends today and drafts tomorrow.", openReview);
  if (new Date().getHours() >= 8) deadlinesOn(todayISO()).filter(x => !x.done).forEach(x => notify(`d:${x.date}:${x.text}`, x.text, "Deadline today", () => findDeadline(D.deadlines.indexOf(x))));
}

/* ---------- the run ---------- */
const busy = () => drag || rdlg().open || gdlg().open || sdlg().open || dirty || isEditing() || adding !== null;
async function runAuto() {
  if (!D || busy()) return;
  const work = async () => {
    const solved = autoOn("cf") ? await fetchSolved() : null; let moved; try { moved = await pull(); } catch { return; }
    if (busy()) return;
    if (solved && cfs) cfs.solved = [...solved.values()].sort((a, b) => a - b);
    const fresh = newDay(), made = [rollMonth(), solved && tickSolved(solved), autoOn("practice") && tickPractice(), ...(fresh || [])].filter(Boolean), open = document.activeElement?.closest?.(".field");
    if (made.length || fresh) await saveNow();
    if ((made.length || moved || solved) && !open) render();
    if (fdlg().open && F && made.length) { drawFocus(); tickFocus(); }
    if (made.length) {
      const msg = made.map(e => e.text).join(". ");
      toast(msg, () => made.map(e => undoLog(e.id)).some(Boolean)); if (document.hidden && autoOn("remind") && canNotify()) notify("", "Dayplanet", msg);
    }
    remind();
  };
  navigator.locks ? await navigator.locks.request("planner-auto", {ifAvailable: true}, l => l && work()) : await work();
}
function startAuto() { runAuto(); setInterval(runAuto, 6e4); addEventListener("focus", () => setTimeout(runAuto, 600)); }

/* ---------- switches ---------- */
function drawAuto(msg = "") {
  const perm = "Notification" in window ? Notification.permission : "denied", log = D.log;
  autoDlg().innerHTML = `<div class="p-box a-box"><header><div><h2 id="a-title">Automations</h2><p class="sub">These run while a planner tab is open.</p></div>${iconBtn("x", "Close", {act: "auto-close"})}</header>
    <ul class="a-list">${Object.entries(AUTO).map(([k, [t, d]]) => `<li><label><span><b>${t}</b><small>${d}</small></span><input type="checkbox" class="switch" role="switch" data-act="auto-set" data-k="${k}" ${autoOn(k) && (k !== "remind" || perm === "granted") ? "checked" : ""}></label>${k === "remind" && perm === "denied" ? `<p class="a-warn">Notifications are blocked for this page. Allow them in your browser's site settings.</p>` : ""}</li>`).join("")}</ul>
    <h3>Recent activity</h3><p class="a-msg" role="status">${esc(msg)}</p>${log.length ? `<ul class="a-log">${log.slice(0, 20).map(x => `<li><time>${new Date(x.t).toLocaleString("en-IN", {day: "numeric", month: "short", hour: "numeric", minute: "2-digit"})}</time><span>${esc(x.text)}${x.why ? `<small>${esc(x.why)}</small>` : ""}</span>${x.undone ? `<em>Undone</em>` : x.ops ? `<button class="btn soft" data-act="log-undo" data-id="${esc(x.id)}" aria-label="Undo: ${esc(x.text)}">Undo</button>` : ""}${x.items ? `<details class="a-items"><summary>Every change and its reason</summary><ul>${x.items.map(y => `<li>${esc(y.text)}<small>${esc(y.why)}</small></li>`).join("")}</ul></details>` : ""}</li>`).join("")}</ul>` : `<p class="sub">Nothing yet. Anything done for you is listed here.</p>`}</div>`;
}
const AUTO_CLICK = {
  "auto-open": () => { if (!D) return; drawAuto(); autoDlg().showModal(); }, "auto-close": () => autoDlg().close(),
  "log-undo": d => { const ok = undoLog(d.id); if (ok) { save(); render(); } drawAuto(ok ? "Undone." : "Not undone, because it has changed since."); autoDlg().querySelector("[data-act=auto-close]").focus(); },
  "draft": () => { const [ok, steps] = act(() => writeResults(cur)); if (ok) { save(); render(); toast("Review filled in from the day", undoing(steps)); } else toast("Both boxes already have text, or there is nothing to write"); },
};
async function setAuto(k, v) {
  if (k === "remind" && v && "Notification" in window && Notification.permission === "default") await Notification.requestPermission();
  (D.settings.auto ||= {})[k] = v; await saveNow(); drawAuto(); if (v) { if (k === "cf") cfAt = 0; runAuto(); }
}
autoDlg().addEventListener("click", e => { if (e.target === autoDlg()) autoDlg().close(); });
