#!/usr/bin/env python3
"""Dayplanet: a day planner that runs on your own computer.

    python3 dayplanet.py            start it and open it in the browser
    python3 dayplanet.py --demo     try it with an invented day; nothing is kept

Needs Python 3.9 or newer and nothing else. It listens on 127.0.0.1 only. Your data is one JSON file in ~/.dayplanet
(change that with --data). The only site it ever contacts is codeforces.com, and only if you enter a handle in Setup.
"""
import argparse, datetime, hashlib, json, mimetypes, os, re, shutil, tarfile, tempfile, threading, time
import urllib.parse, urllib.request, webbrowser, zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

APP = os.path.join(os.path.dirname(os.path.realpath(__file__)), "app")
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
         ".json": "application/json", ".woff2": "font/woff2", ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8"}
CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "connect-src 'self' https://codeforces.com; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
MAX_BODY = 32 * 1024 * 1024


def starter(today=None):
    """What a new planner begins with: this month, a few categories, and no tasks."""
    today = today or datetime.date.today()
    return {"version": 2, "settings": {"name": "", "dayEnd": "23:00"},
            "tracks": {"work": {"name": "Work", "color": "#2f6fdf"}, "study": {"name": "Study", "color": "#1f9e6e"},
                       "personal": {"name": "Personal", "color": "#e07b1f"}, "review": {"name": "Review and planning", "color": "#0f8a9c"}},
            "month": {"id": today.strftime("%Y-%m"), "title": today.strftime("%B %Y"), "note": "", "goals": [], "weeks": weeks(today)},
            "deadlines": [], "days": {}, "log": []}


def weeks(today):
    first = today.replace(day=1)
    last = (first + datetime.timedelta(days=31)).replace(day=1) - datetime.timedelta(days=1)
    out, a = [], first
    while a <= last:
        b = min(a + datetime.timedelta(days=6 - a.weekday()), last)
        out.append({"dates": f"{a.day}–{b.day} {b.strftime('%b')}", "steps": []})
        a = b + datetime.timedelta(days=1)
    return out


def write(path, raw):
    """Replaces the file in one step, so a crash never leaves half a file. Only you can read it."""
    fd = os.open(path + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())
    os.replace(path + ".tmp", path)


def version(raw):
    """Changes whenever the data file does, whoever wrote it (the page, or an editor)."""
    return f'"{hashlib.sha1(raw).hexdigest()}"'


def inside(root, rel):
    """The real path of root/rel, or None if it is not a file inside root."""
    root = os.path.realpath(root)
    path = os.path.realpath(os.path.join(root, rel))
    return path if path.startswith(root + os.sep) and os.path.isfile(path) else None


class Codeforces:
    """Public contest list and solved problems, asked for only when a handle is set. Offline, it keeps what it had."""
    def __init__(self):
        self.list, self.at, self.stats = b"[]", 0, {}

    def get(self, call, timeout=12):
        with urllib.request.urlopen("https://codeforces.com/api/" + call, timeout=timeout) as r:
            return json.load(r)["result"]

    def contests(self):
        if time.time() - self.at > 3600:
            try:
                up = [{"id": c["id"], "name": c["name"], "start": c["startTimeSeconds"], "mins": c["durationSeconds"] // 60}
                      for c in self.get("contest.list?gym=false") if c["phase"] in ("BEFORE", "CODING")]
                self.list, self.at = json.dumps(sorted(up, key=lambda c: c["start"])).encode(), time.time()
            except Exception:
                pass
        return self.list

    def user(self, handle):
        old = self.stats.get(handle)
        if old and time.time() - old[0] < 600:
            return old[1]
        try:
            q, solved = urllib.parse.quote(handle, safe=""), {}
            info = self.get("user.info?handles=" + q)[0]
            for s in self.get("user.status?handle=" + q, 15):
                if s.get("verdict") == "OK":
                    k = f'{s["problem"].get("contestId")}{s["problem"]["index"]}'
                    solved[k] = min(solved.get(k, 1e18), s["creationTimeSeconds"])
            body = json.dumps({"rating": info.get("rating", 0), "rank": info.get("rank", ""), "solved": sorted(solved.values()),
                               "rounds": len(self.get("user.rating?handle=" + q))}).encode()
            self.stats[handle] = (time.time(), body)
            return body
        except Exception:
            return old[1] if old else b'{"error":"offline"}'


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port, folder, files=None, data=None):
        self.folder, self.files, self.cf, self.writing = folder, files, Codeforces(), threading.Lock()
        os.makedirs(folder, mode=0o700, exist_ok=True)
        self.data = os.path.join(folder, "data.json")
        if not os.path.exists(self.data):
            write(self.data, json.dumps(data or starter(), ensure_ascii=False, indent=1).encode())
        super().__init__(("127.0.0.1", port), Handler)
        self.hosts = {f"127.0.0.1:{self.server_port}", f"localhost:{self.server_port}"}

    def read(self):
        with open(self.data, "rb") as f:
            return f.read()

    def handle_name(self):
        name = str(json.loads(self.read()).get("settings", {}).get("cfHandle") or "").strip()
        return name if re.fullmatch(r"[A-Za-z0-9_.-]{1,40}", name) else ""


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body, ctype="application/json", etag=None):
        self.send_response(code)
        for k, v in {"Content-Type": ctype, "Content-Length": len(body), "Cache-Control": "no-store", "ETag": etag, "Content-Security-Policy": CSP,
                     "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer"}.items():
            if v is not None:
                self.send_header(k, str(v))
        self.end_headers()
        self.wfile.write(body)

    def ours(self):
        """Only this planner's own page may talk to the server, not other websites open in the browser."""
        origin, hosts = self.headers.get("Origin"), self.server.hosts
        if self.headers.get("Host") in hosts and (origin is None or origin in {"http://" + h for h in hosts}):
            return True
        self.send(403, b'{"error":"not allowed"}')
        return False

    def do_GET(self):
        if not self.ours():
            return
        p = urllib.parse.unquote(self.path.split("?")[0])
        if p == "/api/data":
            raw = self.server.read()
            return self.send(200, raw, etag=version(raw))
        if p == "/api/contests":
            return self.send(200, self.server.cf.contests() if self.server.handle_name() else b"[]")
        if p == "/api/cf":
            name = self.server.handle_name()
            return self.send(200, self.server.cf.user(name) if name else b'{"error":"no handle"}')
        body = None
        try:
            if p in ("/", "/index.html"):
                p, body = "/index.html", self.file(APP, "index.html")
            elif p.startswith("/app/"):
                body = self.file(APP, p[5:])
            elif p.startswith("/files/") and self.server.files:
                body = self.file(self.server.files, p[7:])
        except (KeyError, OSError, ValueError, tarfile.TarError, zipfile.BadZipFile):
            pass
        if body is None:
            return self.send(404, b"not found", "text/plain")
        ext = os.path.splitext(p)[1].lower()
        self.send(200, body, TYPES.get(ext) or mimetypes.guess_type(p)[0] or "application/octet-stream")

    @staticmethod
    def file(root, rel):
        """The bytes of root/rel, or None. 'notes.zip!/ch1.pdf' reads ch1.pdf out of the archive."""
        rel, _, member = rel.partition("!/")
        path = inside(root, rel)
        if not path:
            return None
        if not member:
            with open(path, "rb") as f:
                return f.read()
        if zipfile.is_zipfile(path):
            with zipfile.ZipFile(path) as z:
                return z.read(member)
        with tarfile.open(path) as t:
            m = t.extractfile(member)
            return m.read() if m else None

    def do_POST(self):
        """Saves the data. If-Match must name the version the page started from; if the file has changed since,
        the answer is 409 with the current data, and the page merges the two and tries again."""
        if not self.ours():
            return
        if self.path != "/api/data":
            return self.send(404, b"{}")
        if self.headers.get_content_type() != "application/json":
            return self.send(415, b'{"error":"json only"}')
        try:
            size = int(self.headers.get("Content-Length", 0))
        except ValueError:
            size = -1
        if not 0 <= size <= MAX_BODY:
            self.close_connection = True
            return self.send(413, b'{"error":"too large"}')
        raw = self.rfile.read(size)
        try:
            ok = isinstance(json.loads(raw).get("days"), dict)
        except (ValueError, AttributeError):
            ok = False
        if not ok:
            return self.send(400, b'{"error":"not planner data"}')
        base = self.headers.get("If-Match")
        if not base:
            return self.send(428, b'{"error":"reload the page"}')
        with self.server.writing:
            now = self.server.read()
            if version(now) != base:
                return self.send(409, now, etag=version(now))
            folder = os.path.join(self.server.folder, "backups")
            os.makedirs(folder, mode=0o700, exist_ok=True)
            copy = os.path.join(folder, f"data-{time.strftime('%Y-%m-%d')}.json")
            if not os.path.exists(copy):
                shutil.copy(self.server.data, copy)      # one backup a day, before the first save
            write(self.server.data, raw)
        self.send(200, b'{"ok":true}', etag=version(raw))


def main():
    a = argparse.ArgumentParser(prog="dayplanet", description="A day planner that runs on your own computer.")
    a.add_argument("--demo", action="store_true", help="start with an invented day; nothing is kept afterwards")
    a.add_argument("--data", metavar="DIR", default=os.environ.get("DAYPLANET_DATA") or os.path.join(os.path.expanduser("~"), ".dayplanet"), help="where your data is kept (default: ~/.dayplanet)")
    a.add_argument("--files", metavar="DIR", default=os.environ.get("DAYPLANET_FILES"), help="let tasks link to files in this folder as /files/...; off unless you set it")
    a.add_argument("--port", type=int, default=int(os.environ.get("DAYPLANET_PORT", 8790)))
    a.add_argument("--no-browser", action="store_true", help="do not open the browser")
    o, tmp, data = a.parse_args(), None, None
    if o.demo:
        from demo import demo
        tmp = tempfile.TemporaryDirectory(prefix="dayplanet-demo-")
        o.data, data = tmp.name, demo()
    try:
        s = Server(o.port, os.path.abspath(os.path.expanduser(o.data)), o.files and os.path.abspath(os.path.expanduser(o.files)), data)
    except OSError as e:
        raise SystemExit(f"Could not start on port {o.port}: {e.strerror}. Is Dayplanet already running? Try --port {o.port + 1}.")
    url = f"http://127.0.0.1:{s.server_port}"
    print(f"Dayplanet is on {url}  (Ctrl+C to stop)\n" + ("Demo: nothing is kept." if o.demo else f"Your data: {s.data}"), flush=True)
    if not o.no_browser:
        threading.Timer(.4, webbrowser.open, [url]).start()
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        s.server_close()
        if tmp:
            tmp.cleanup()


if __name__ == "__main__":
    main()
