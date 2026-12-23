"use strict";
/* shim.js: lets the app run from a plain web page. It answers the few requests that dayplanet.py answers, from memory, so nothing
   leaves this browser tab. The invented day comes from template.json (written by web/build.py from demo.py) and is placed around today. */
function placeDemo(T, now = new Date()) {
  const at = new Date(now.getTime() - 4 * 36e5), Y = at.getFullYear(), M = at.getMonth(), day = n => new Date(Y, M, at.getDate() + n, 12), p2 = n => String(n).padStart(2, "0"), iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;   // the planner's day runs from 4 am to 4 am
  const D = structuredClone(T.data), name = (m, o) => new Date(Y, m, 1, 12).toLocaleDateString("en-GB", {month: o}).slice(0, o === "short" ? 3 : 20), last = new Date(Y, M + 1, 0).getDate(), weeks = [];
  for (let a = 1; a <= last;) { const b = Math.min(a + 6 - (new Date(Y, M, a).getDay() + 6) % 7, last); weeks.push({dates: `${a}–${b} ${name(M, "short")}`, steps: T.topics[weeks.length] || []}); a = b + 1; }
  D.month = {...D.month, id: `${Y}-${p2(M + 1)}`, title: `${name(M, "long")} ${Y}`, weeks};
  D.days = Object.fromEntries(T.days.map(([n, d]) => [iso(day(n)), {...d, tasks: d.tasks.map(({at, ...t}) => { if (at == null) return t; const x = day(n); x.setHours(0, at, 0, 0); return {...t, doneAt: x.getTime()}; })}]));
  D.settings.autoDay = iso(day(0)); D.deadlines = T.deadlines.map(({n, ...x}) => ({...x, date: iso(day(n))})); return D;
}
if (typeof module !== "undefined") module.exports = {placeDemo};
else (() => {
  const real = window.fetch.bind(window), KEY = "dayplanet-web-demo"; let raw = null, n = 0;
  const first = real("web/template.json").then(r => r.json()).then(T => { const today = new Date(Date.now() - 4 * 36e5).toDateString(); try { const s = JSON.parse(sessionStorage.getItem(KEY)); if (s?.day === today) raw = s.raw; } catch { /* start fresh */ } raw ||= JSON.stringify(placeDemo(T)); return today; });
  const reply = (body, status = 200) => new Response(body, {status, headers: {"Content-Type": "application/json", ETag: `"${n}"`}});
  window.fetch = async (url, o = {}) => {
    const path = typeof url === "string" ? url : ""; if (!path.startsWith("api/")) return /^https?:/.test(path) && !path.startsWith(location.origin) ? Promise.reject(new TypeError("off in the web demo")) : real(url, o);
    if (path === "api/contests") return reply("[]"); if (path !== "api/data") return reply('{"error":"off in the web demo"}');
    const day = await first; if (o.method !== "POST") return reply(raw);
    if (o.headers["If-Match"] !== `"${n}"`) return reply(raw, 409); raw = o.body; n++; try { sessionStorage.setItem(KEY, JSON.stringify({day, raw})); } catch { /* full or blocked: memory is enough */ } return reply('{"ok":true}');
  };
  addEventListener("DOMContentLoaded", () => {
    const e = document.createElement("aside"); e.className = "web-demo"; e.setAttribute("aria-label", "About this demo");
    e.innerHTML = `<p><b>Demo.</b> Robin is invented, and your changes stay in this tab.</p><a class="btn" href="https://github.com/abhinavverma0907/dayplanet">Get Dayplanet</a><button class="btn soft" type="button">Start over</button><button class="btn soft" type="button" aria-label="Hide this note">Hide</button>`;
    const [again, hide] = e.querySelectorAll("button"); again.onclick = () => { sessionStorage.removeItem(KEY); localStorage.removeItem("planner-open"); location.reload(); }; hide.onclick = () => e.remove(); document.querySelector("main").before(e);
  });
})();
