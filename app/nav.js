/* nav.js: the way between the screens. Your five screens sit on one orbit; a small planet travels along it to the screen you are on.
   On a wide window the orbit curves down the left side, on a phone it curves over the bar at the bottom. Only the drawing is made here:
   the buttons are the ones in index.html, and app.js marks the current one with aria-current. */
(() => {
  const side = document.querySelector(".side"), nav = side.querySelector("nav"), tabs = [...nav.querySelectorAll("button")], NS = "http://www.w3.org/2000/svg", phone = matchMedia("(max-width: 860px)");
  const svg = document.createElementNS(NS, "svg"), line = document.createElementNS(NS, "path"), lit = document.createElementNS(NS, "path"), dots = tabs.map(() => document.createElementNS(NS, "circle")), planet = document.createElement("i");
  svg.setAttribute("aria-hidden", "true"); svg.classList.add("orbit"); line.classList.add("orbit-line"); lit.classList.add("orbit-lit"); planet.className = "planet"; planet.setAttribute("aria-hidden", "true"); svg.append(line, lit, ...dots);
  document.documentElement.classList.remove("rail"); try { localStorage.removeItem("planner-rail"); } catch { /* private window */ }      // there is no panel left to fold away
  let at = [], total = 1, first = true;

  function layout() {
    const flat = phone.matches, home = flat ? nav : side; if (svg.parentNode !== home) home.prepend(svg, planet);
    const box = home.getBoundingClientRect(), w = box.width, h = box.height; if (!w || !h) return; svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    // one big circle whose centre is far outside; X or Y gives the line's place at a height or across the bar
    const R = flat ? w * 1.9 : Math.max(430, h * .56), peak = flat ? 8 : 40, mid = flat ? w / 2 : h / 2, off = d => R - Math.sqrt(Math.max(0, R * R - d * d));
    const pt = s => flat ? [s, peak + off(s - mid)] : [peak - off(s - mid), s], reach = flat ? w / 2 - 14 : Math.min(h / 2, Math.sqrt(R * R - (R - peak - 30) ** 2)), a = pt(mid - reach), b = pt(mid + reach);
    const d = `M${a[0].toFixed(1)} ${a[1].toFixed(1)}A${R.toFixed(1)} ${R.toFixed(1)} 0 0 1 ${b[0].toFixed(1)} ${b[1].toFixed(1)}`; line.setAttribute("d", d); lit.setAttribute("d", d); total = line.getTotalLength(); planet.style.offsetPath = `path("${d}")`;
    at = tabs.map((t, i) => {
      const r = t.getBoundingClientRect(), s = flat ? r.left - box.left + r.width / 2 : r.top - box.top + r.height / 2, [x, y] = pt(s); t.style.setProperty("--x", flat ? "0px" : x.toFixed(1) + "px"); dots[i].setAttribute("cx", x); dots[i].setAttribute("cy", y);
      return R * (Math.asin(Math.max(-1, Math.min(1, (s - mid) / R))) + Math.asin(Math.min(1, reach / R)));
    });
    mark();
  }
  function mark() {
    const n = tabs.findIndex(t => t.hasAttribute("aria-current")); if (n < 0 || !at.length) return; const arm = phone.matches ? 26 : 74;
    if (first) { side.classList.add("still"); requestAnimationFrame(() => requestAnimationFrame(() => side.classList.remove("still"))); first = false; }
    planet.style.offsetDistance = at[n].toFixed(1) + "px"; lit.style.strokeDasharray = `${2 * arm} ${(total + 4 * arm).toFixed(0)}`; lit.style.strokeDashoffset = (arm - at[n]).toFixed(1); dots.forEach((c, i) => c.classList.toggle("on", i === n));
  }
  new MutationObserver(mark).observe(nav, {subtree: true, attributes: true, attributeFilter: ["aria-current"]}); new ResizeObserver(() => { side.classList.add("still"); layout(); requestAnimationFrame(() => side.classList.remove("still")); }).observe(side);
  document.fonts?.ready.then(layout); layout();
})();
