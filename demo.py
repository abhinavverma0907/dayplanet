"""An invented person's planner, built around today's date. Used by `dayplanet.py --demo` and for the screenshots."""
import datetime, random

from dayplanet import starter

TRACKS = {"algo": ("Algorithms", "#2f6fdf"), "os": ("Operating systems", "#1f9e6e"), "app": ("Side project", "#e07b1f"),
          "read": ("Reading", "#9b51e0"), "fit": ("Fitness", "#b8860b"), "review": ("Review and planning", "#0f8a9c")}
POOL = [("algo", "Two pointers, 3 problems", 60), ("os", "Read chapter 4: threads", 45), ("app", "Fix the login form", 40), ("fit", "Run 5 km", 35),
        ("read", "Read 20 pages", 30), ("os", "Lab 2: a small shell", 90), ("app", "Write tests for the parser", 60), ("algo", "Binary search, 4 problems", 75), ("fit", "Stretch and core", 20)]

TOPICS = [[("os", "Processes"), ("algo", "Arrays")],
          [("os", "Threads"), ("algo", "Two pointers")],
          [("os", "Scheduling"), ("algo", "Sliding window")],
          [("os", "Locks"), ("app", "Search page")],
          [("app", "Release")]]


def demo(now=None):
    now = now or datetime.datetime.now()
    today = (now - datetime.timedelta(hours=4)).date()      # the planner's day runs from 4 am to 4 am
    d, r, day = starter(today), random.Random(7), lambda n: (today + datetime.timedelta(days=n)).isoformat()
    ids = iter(range(1, 999))
    task = lambda track, text, mins, slot="Any gap", **k: {"id": f"t{next(ids)}", "text": text, "track": track, "mins": mins, "slot": slot, "done": False, **k}
    steps = lambda *s: [{"text": t, "done": x} for t, x in s]
    d["settings"].update(name="Robin", dayEnd="23:30", practice="Mental maths", ready=True, autoDay=day(0))
    d["tracks"] = {k: {"name": n, "color": c} for k, (n, c) in TRACKS.items()}
    for n in range(-16, 0):
        tasks = []
        for i, (track, text, mins) in enumerate(r.sample(POOL, r.randint(4, 6))):
            t = task(track, text, mins, ("Morning", "Afternoon", "Late afternoon", "Evening", "Night", "Any gap")[i], done=r.random() < .82 or n == -1)
            if t["done"]:
                at = datetime.datetime.combine(today + datetime.timedelta(days=n), datetime.time(9 + 2 * i, r.randrange(60)))
                t.update(doneAt=int(at.timestamp() * 1000), spent=round(mins * r.uniform(.85, 1.4)))
            else:
                t["carried"] = True
            tasks.append(t)
        d["days"][day(n)] = {"status": "final", "focus": "", "tasks": tasks, "review": {"wins": "", "slipped": "", "energy": r.randint(2, 5), "practice": str(31 + n + 16 + r.randint(-3, 3))}}
    d["days"][day(0)] = {"status": "final", "focus": "Get the shell lab running", "review": {"wins": "", "slipped": "", "energy": 0, "practice": ""}, "tasks": [
        task("fit", "Run 5 km", 35, "Morning", done=True, spent=33), task("algo", "Warm-up: 2 easy problems", 30, "Morning", done=True, spent=38),
        task("os", "Lab 2: a small shell", 90, "Afternoon", sub=steps(("Read a line and split it into words", True), ("fork and exec", False), ("Wait for the child", False), ("cd and exit", False))),
        task("app", "Search page: show results while typing", 60, "Late afternoon", carries=3), task("algo", "Sliding window, 3 problems", 60, "Evening"),
        task("read", "Read 20 pages", 30, "Night"), task("algo", "Mental maths, 2 rounds", 10, "Night"), task("review", "Plan tomorrow", 10, "Night")]}
    d["days"][day(1)] = {"status": "draft", "focus": "", "review": {"wins": "", "slipped": "", "energy": 0, "practice": ""}, "tasks": [
        task("os", "Read chapter 5: scheduling", 45, "Morning"), task("app", "Release version 0.3", 60, "Afternoon", start="15:00"), task("fit", "Swim", 45, "Evening", start="18:30")]}
    d["days"][day(3)] = {"status": "draft", "focus": "", "review": {"wins": "", "slipped": "", "energy": 0, "practice": ""}, "tasks": [task("algo", "Practice contest", 120, "Evening", start="19:00")]}
    d["deadlines"] = [{"id": f"x{i}", "date": day(n), "text": t, "track": k, "done": False} for i, (n, k, t) in enumerate([
        (0, "app", "Reply to the design feedback"), (2, "os", "Lab 2: hand in the shell"), (6, "read", "Return the library books"), (11, "app", "Demo for the study group")])]
    d["month"]["goals"] = [
        {"id": "g1", "track": "algo", "text": "Solve 60 problems", "target": 60, "value": 41, "priority": "high"},
        {"id": "g2", "track": "os", "text": "Finish labs 1 to 4", "target": 4, "value": 1, "steps": steps(("Lab 1: processes", True), ("Lab 2: a small shell", False), ("Lab 3: a scheduler", False), ("Lab 4: locks", False))},
        {"id": "g3", "track": "app", "text": "Ship version 0.3", "target": 3, "value": 2, "steps": steps(("Login", True), ("Parser tests", True), ("Search page", False))},
        {"id": "g4", "track": "fit", "text": "Run 40 km", "target": 40, "value": 27}, {"id": "g5", "track": "read", "text": "Finish two books", "target": 2, "value": 2}]
    for w, l in zip(d["month"]["weeks"], TOPICS):
        w["steps"] = [{"track": k, "text": t, "done": False} for k, t in l]
    return d
