"use strict";
/* The browser demo must show the same invented planner as `dayplanet.py --demo`, on any date. */
const test = require("node:test"), assert = require("node:assert"), {execFileSync} = require("node:child_process"), path = require("node:path");
const {placeDemo} = require("../web/shim.js"), ROOT = path.join(__dirname, "..");
const python = code => JSON.parse(execFileSync(process.env.PYTHON || (process.platform === "win32" ? "python" : "python3"), ["-B", "-c", `import sys, json, datetime; sys.path[:0] = [".", "web"]; ${code}`], {cwd: ROOT, encoding: "utf8", env: {...process.env, PYTHONIOENCODING: "utf-8"}}));
const T = python("import build; print(json.dumps(build.template()))");

for (const at of ["2026-12-23T11:00", "2027-02-01T03:00", "2028-02-29T12:00", "2027-05-31T23:30", "2027-08-01T04:00"])
  test("same planner as demo.py on " + at, () => assert.deepStrictEqual(placeDemo(T, new Date(at)), python(`import demo; print(json.dumps(demo.demo(datetime.datetime.fromisoformat("${at}"))))`)));

test("the template has no fixed dates", () => assert.ok(!/20\d\d-\d\d-\d\d/.test(JSON.stringify(T))));
