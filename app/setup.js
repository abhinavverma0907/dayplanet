"use strict";
/* setup.js: your name, when your day ends, your categories, and the two optional extras (Codeforces, a daily practice score).
   It opens by itself once, on a new planner, and later from Settings. Saving it can be undone like any other change. Loaded before app.js. */
const setupDlg = () => document.getElementById("setup");
const SETUP_COLOURS = ["#2f6fdf", "#1f9e6e", "#e07b1f", "#9b51e0", "#b01f86", "#b8860b", "#0f8a9c", "#6b7280"];
const trackUsed = k => k === "review" || Object.values(D.days).some(d => d.tasks.some(t => t.track === k)) || D.deadlines.some(x => x.track === k) || allMonths().some(m => m.goals.some(g => g.track === k) || m.weeks.some(w => w.steps?.some(s => s.track === k)));
const setupRow = (k, t) => `<li data-k="${esc(k)}"><input type="color" value="${esc(t.color)}" aria-label="Colour"><input class="field" type="text" value="${esc(t.name)}" maxlength="40" aria-label="Category name" placeholder="Name">${k && trackUsed(k) ? `<small>In use</small>` : `<button type="button" class="btn soft" data-setup="remove">Remove</button>`}</li>`;
function openSetup() {
  if (!D) return; const s = D.settings, first = !s.ready, el = setupDlg();
  el.innerHTML = `<form class="p-box r-box g-form"><header><div><h2 id="su-title">${first ? "Welcome to Dayplanet" : "Your setup"}</h2><p class="sub">${first ? "Four quick things. You can change them later in Settings." : "Saved in your own data file, on this computer."}</p></div></header><div class="r-list">
    <div class="two"><label>Your name<input class="field" name="who" type="text" value="${esc(s.name || "")}" maxlength="40" autocomplete="off" autofocus></label><label>Your day ends at<input class="field" name="end" type="time" value="${esc(s.dayEnd)}" required></label></div>
    <fieldset class="su-cats"><legend>Categories</legend><ul>${Object.entries(D.tracks).map(([k, t]) => setupRow(k, t)).join("")}</ul><button type="button" class="btn soft" data-setup="add">Add a category</button></fieldset>
    <label>Something you practise every day and score, if any<input class="field" name="practice" type="text" value="${esc(s.practice || "")}" maxlength="40" placeholder="For example: typing speed" autocomplete="off"></label>
    <label>Codeforces handle, if you have one<input class="field" name="cf" type="text" value="${esc(s.cfHandle || "")}" maxlength="40" pattern="[A-Za-z0-9_.\\-]*" title="Letters, digits, dots, dashes and underscores" autocomplete="off" spellcheck="false"></label>
    <p class="su-note">With a handle, contests appear in your plan and solved problems tick themselves. Without one, Dayplanet never goes online.</p></div>
    <footer><p role="alert"></p>${first ? "" : `<button type="button" class="btn" data-setup="close">Cancel</button>`}<button class="btn primary">${first ? "Start planning" : "Save"}</button></footer></form>`;
  if (!el.open) el.showModal();
}
async function saveSetup(f) {
  const rows = [...f.querySelectorAll(".su-cats li")].map(li => [li.dataset.k, li.querySelector("[type=text]").value.trim(), li.querySelector("[type=color]").value]).filter(r => r[1] || r[0]), empty = rows.find(r => !r[1]), say = m => f.querySelector("[role=alert]").textContent = m;
  if (empty) return say("Every category needs a name."); if (!rows.length) return say("Keep at least one category.");
  const cf = f.cf.value.trim(), was = D.settings.cfHandle || "", first = !D.settings.ready;
  const [, steps] = act(() => {
    const s = D.settings, next = {}; s.name = f.who.value.trim(); s.dayEnd = f.end.value; s.practice = f.practice.value.trim(); s.cfHandle = cf; s.ready = true;
    rows.forEach(([k, name, color], i) => next[k || `c-${Date.now().toString(36)}${i}`] = {name, color}); if (cf) next.cf ||= {name: "Codeforces", color: "#2f6fdf"}; D.tracks = next;
  });
  setupDlg().close(); await saveNow(); render(); if (!first && steps.length) toast("Setup saved", undoing(steps));
  if (cf !== was) { cfs = null; contests = []; if (cf) { loadContests(); fetch("/api/cf").then(r => r.json()).then(c => { if (!c.error) { cfs = c; render(); } }).catch(() => {}); } else render(); }
}
setupDlg().addEventListener("click", e => {
  const b = e.target.closest("[data-setup]"), ul = setupDlg().querySelector(".su-cats ul"); if (!b) return;
  if (b.dataset.setup === "close") return setupDlg().close();
  if (b.dataset.setup === "add") { ul.insertAdjacentHTML("beforeend", setupRow("", {name: "", color: SETUP_COLOURS[ul.children.length % SETUP_COLOURS.length]})); return ul.lastElementChild.querySelector("[type=text]").focus(); }
  const li = b.closest("li"), next = li.nextElementSibling || li.previousElementSibling; li.remove(); (next?.querySelector("[type=text]") || setupDlg().querySelector("[data-setup=add]")).focus();
});
setupDlg().addEventListener("submit", e => { e.preventDefault(); e.stopPropagation(); saveSetup(e.target); });
setupDlg().addEventListener("cancel", e => { if (!D.settings.ready) e.preventDefault(); });
/* on a new planner, once the opening has finished */
function firstSetup() {
  if (!D || document.documentElement.classList.contains("opening") || document.querySelector("dialog[open]")) return setTimeout(firstSetup, 300);
  if (!D.settings.ready) openSetup();
}
addEventListener("load", firstSetup);
const SETUP_CLICK = {"setup-open": openSetup};
