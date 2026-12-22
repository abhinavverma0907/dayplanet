"""Run from the project folder:  python3 tests/test_server.py   (uses a temporary folder, never your data)"""
import json, os, pathlib, sys, tempfile, threading, unittest, urllib.error, urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
import dayplanet
from demo import demo


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); root = pathlib.Path(self.tmp.name); self.dir = root / "data"; files = root / "notes"; files.mkdir()
        (files / "a.txt").write_text("hello"); (root / "secret.txt").write_text("secret")
        self.s = self.start(files=str(files))

    def start(self, **k):
        s = dayplanet.Server(0, str(self.dir), **k); threading.Thread(target=s.serve_forever, daemon=True).start(); self.addCleanup(lambda: (s.shutdown(), s.server_close())); return s

    def tearDown(self):
        self.doCleanups(); self.tmp.cleanup()

    def get(self, path, server=None, **h):
        r = urllib.request.Request(f"http://127.0.0.1:{(server or self.s).server_port}{path}", headers={k.replace("_", "-"): v for k, v in h.items()})
        try:
            with urllib.request.urlopen(r) as x:
                return x.status, x.read(), x.headers
        except urllib.error.HTTPError as e:
            return e.code, e.read(), e.headers

    def call(self, body=None, **h):
        h = {k.replace("_", "-"): v for k, v in h.items()}
        if body is not None:
            h.setdefault("Content-Type", "application/json")
        r = urllib.request.Request(f"http://127.0.0.1:{self.s.server_port}/api/data", None if body is None else json.dumps(body).encode(), h)
        try:
            with urllib.request.urlopen(r) as x:
                return x.status, x.headers.get("ETag"), json.load(x)
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("ETag"), json.loads(e.read())

    def test_first_run_makes_an_empty_planner(self):
        d = self.call()[2]; self.assertEqual((d["days"], d["deadlines"], d["month"]["goals"]), ({}, [], [])); self.assertNotIn("ready", d["settings"])
        if os.name == "posix":
            self.assertEqual((self.dir / "data.json").stat().st_mode & 0o777, 0o600)

    def test_save_conflict_and_daily_backup(self):
        tag = self.call()[1]; self.assertEqual(self.call({"days": {"a": 1}}, If_Match=tag)[0], 200)
        code, now, body = self.call({"days": {"b": 1}}, If_Match=tag); self.assertEqual((code, body), (409, {"days": {"a": 1}}))
        self.assertEqual(self.call({"days": {"b": 1}}, If_Match=now)[0], 200); self.assertEqual(len(list((self.dir / "backups").iterdir())), 1)

    def test_an_edit_in_an_editor_is_noticed(self):
        tag = self.call()[1]; (self.dir / "data.json").write_text('{"days": {"mine": 1}}'); self.assertEqual(self.call({"days": {}}, If_Match=tag)[0], 409)

    def test_only_one_of_many_simultaneous_saves_wins(self):
        tag, codes = self.call()[1], []
        ts = [threading.Thread(target=lambda i=i: codes.append(self.call({"days": {str(i): 1}}, If_Match=tag)[0])) for i in range(12)]
        [t.start() for t in ts]; [t.join() for t in ts]; self.assertEqual(sorted(codes), [200] + [409] * 11)

    def test_other_sites_and_bad_requests_are_refused(self):
        tag, ok = self.call()[1], {"days": {}}
        for h in ({"Origin": "https://evil.example"}, {"Origin": "null"}, {"Host": "evil.example"}):
            self.assertEqual(self.call(ok, If_Match=tag, **h)[0], 403)
        self.assertEqual(self.get("/api/data", Host="evil.example")[0], 403)
        self.assertEqual(self.call(ok, If_Match=tag, Content_Type="text/plain")[0], 415); self.assertEqual(self.call(ok)[0], 428)
        self.assertEqual(self.call({"x": 1}, If_Match=tag)[0], 400); self.assertEqual(self.call([], If_Match=tag)[0], 400)

    def test_only_the_app_and_the_chosen_folder_can_be_read(self):
        self.assertEqual(self.get("/")[0], 200); self.assertEqual(self.get("/app/core.js")[2]["Content-Type"], "text/javascript; charset=utf-8"); self.assertEqual(self.get("/files/a.txt")[1], b"hello")
        for p in ("/files/../secret.txt", "/files/%2e%2e/secret.txt", "/files//etc/hostname", "/app/../dayplanet.py", "/app/%2e%2e/dayplanet.py", "/data.json", "/app/", "/files/"):
            self.assertEqual(self.get(p)[0], 404, p)
        (self.dir / "data.json").write_text('{"days": {}}'); self.assertEqual(self.get("/files/a.txt", self.start())[0], 404)      # off unless a folder is chosen

    def test_a_link_out_of_the_folder_is_not_followed(self):
        try:
            os.symlink(pathlib.Path(self.tmp.name) / "secret.txt", pathlib.Path(self.tmp.name) / "notes" / "link.txt")
        except OSError:
            self.skipTest("no symlinks here")
        self.assertEqual(self.get("/files/link.txt")[0], 404)

    def test_no_handle_means_no_network(self):
        self.s.cf.get = lambda *a: self.fail("went online"); self.assertEqual(self.get("/api/contests")[1], b"[]"); self.assertEqual(json.loads(self.get("/api/cf")[1]), {"error": "no handle"})

    def test_the_demo_is_complete(self):
        d = demo(); used = {t["track"] for x in d["days"].values() for t in x["tasks"]} | {x["track"] for x in d["deadlines"]} | {g["track"] for g in d["month"]["goals"]}
        self.assertLessEqual(used, set(d["tracks"])); ids = [t["id"] for x in d["days"].values() for t in x["tasks"]]; self.assertEqual(len(ids), len(set(ids)))


if __name__ == "__main__":
    unittest.main()
