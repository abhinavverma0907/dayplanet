"""Builds the web demo into _site/:  python3 web/build.py   then   python3 -m http.server -d _site"""
import datetime, json, pathlib, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import demo as robin

# the same topics whatever the length of the month
TOPICS = [[{"track": k, "text": t, "done": False} for k, t in l] for l in robin.TOPICS]


def template(now=None):
    """demo.py's planner with every date written as days from today, so the page can place it around any day."""
    now = now or datetime.datetime.now()
    today, d = (now - datetime.timedelta(hours=4)).date(), robin.demo(now)
    away = lambda iso: (datetime.date.fromisoformat(iso) - today).days

    def task(t):
        t = dict(t)
        if "doneAt" in t:
            at = datetime.datetime.fromtimestamp(t.pop("doneAt") / 1000)
            t["at"] = at.hour * 60 + at.minute
        return t
    days = [[away(k), {**v, "tasks": [task(t) for t in v["tasks"]]}] for k, v in d.pop("days").items()]
    deadlines = [{**{k: v for k, v in x.items() if k != "date"}, "n": away(x["date"])} for x in d.pop("deadlines")]
    del d["settings"]["autoDay"]      # the page fills in its own day
    return {"data": d, "days": days, "deadlines": deadlines, "topics": TOPICS}


SITE = "https://abhinavverma0907.github.io/dayplanet/"
ABOUT = "A day planner that answers one question first: what do I do now?"
HEAD = f"""<meta name="description" content="{ABOUT}">
<meta property="og:title" content="Dayplanet"><meta property="og:description" content="{ABOUT}">
<meta property="og:type" content="website"><meta property="og:url" content="{SITE}"><meta property="og:image" content="{SITE}social.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="web/demo.css">
<script src="web/shim.js"></script>
"""


def build(out):
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(ROOT / "app", out / "app")
    (out / "web").mkdir()
    for f in ("shim.js", "demo.css"):
        shutil.copy(ROOT / "web" / f, out / "web")
    (out / "web" / "template.json").write_text(json.dumps(template(), ensure_ascii=False), encoding="utf-8")
    page = (out / "app" / "index.html").read_text(encoding="utf-8")
    (out / "app" / "index.html").unlink()
    assert page.count("</head>") == 1
    page = page.replace("</head>", HEAD + "</head>")
    shutil.copy(ROOT / "docs" / "social.jpg", out)
    (out / "index.html").write_text(page, encoding="utf-8")
    (out / ".nojekyll").touch()
    for f in ("LICENSE", "THIRD_PARTY.md"):
        shutil.copy(ROOT / f, out)


if __name__ == "__main__":
    build(ROOT / "_site")
    print("built", ROOT / "_site")
