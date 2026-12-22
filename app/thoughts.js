/* thoughts.js: "Thought for today" on Home. thoughts.json holds passages copied word for word from public-domain books
   ({q: text, a: author, w: work and place, t: translator, when: m morning, n night, h a full or slipping day, d all done}).
   The card picks one that suits the moment and keeps it for that part of the day. "Another" walks through all of them. */
let thoughts = [], thoughtStep = 0, thoughtOpen = false;
fetch("/app/thoughts.json").then(r => r.ok ? r.json() : []).then(l => { thoughts = Array.isArray(l) ? l.filter(x => x?.q && x?.a) : []; if (typeof D !== "undefined" && D && view === "home") render(); }).catch(() => {});

const THOUGHT_FOR = {m: "To start the day", n: "For the end of the day", h: "For a full day", d: "After a finished day", "": "Thought for today"};
function thoughtMoment(iso) {
  const [a, b] = count(day(iso)), h = new Date().getHours(); if (b && a === b) return "d";
  if (h >= 4 && h < 11) return "m"; if (h >= 22 || h < 4) return "n";
  return isOver(planOf(iso)) ? "h" : "";
}
function thoughtOf(iso) {
  const when = thoughtMoment(iso), mix = [...thoughts.keys()], seed = Math.floor(noon(iso) / 864e5); let x = (seed * 7919 + 17) % 2147483648;
  for (let i = mix.length - 1; i > 0; i--) { x = (x * 1103515245 + 12345) % 2147483648; const j = x % (i + 1); [mix[i], mix[j]] = [mix[j], mix[i]]; }
  const fits = i => when && thoughts[i].when.includes(when), order = [...mix.filter(fits), ...mix.filter(i => !fits(i))], n = order.length, k = thoughtStep;
  return n ? {...thoughts[order[k % n]], label: k ? THOUGHT_FOR[""] : THOUGHT_FOR[when]} : null;
}
function thoughtCard(iso) {
  const t = thoughtOf(iso); if (!t) return ""; const long = t.q.split(/\s/).length > 62, from = [t.a, t.w].filter(Boolean).map(esc).join(", ");
  return `<figure class="thought" aria-label="${t.label}"><p class="thought-for">${t.label}</p>
    <blockquote class="${t.q.includes("\n") ? "poem" : t.q.length < 130 ? "brief" : ""} ${long && !thoughtOpen ? "cut" : ""}" id="thought-text">${esc(t.q)}</blockquote>
    <figcaption><cite>${from}</cite>${t.t ? `<span>Translated by ${esc(t.t)}</span>` : ""}
      <span class="thought-do">${long ? `<button class="btn quiet" data-act="thought-more" data-fk="th-more" aria-expanded="${thoughtOpen}" aria-controls="thought-text">${thoughtOpen ? "Show less" : "Read all"}</button>` : ""}<button class="btn quiet" data-act="quote" data-fk="th-next">Another</button></span></figcaption></figure>`;
}
const THOUGHT_CLICK = {
  "quote": () => { thoughtStep++; thoughtOpen = false; render(); },
  "thought-more": () => { thoughtOpen = !thoughtOpen; render(); },
};
