"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const Demo = require("../demo/demo.js");

test("the demo answers with every field the program does", () => {
  const source = fs.readFileSync(path.join(ROOT, "src", "state.blood"), "utf8");
  const fields = (name) => [...source.split("pub struct " + name + " {")[1].split("\n}")[0].matchAll(/^ {4}pub (\w+):/gm)].map((m) => m[1]).sort();
  const shot = Demo.answer("GET", "/api/status");
  assert.deepEqual(Object.keys(shot).sort(), fields("Snapshot"));
  for (const m of shot.monitors) assert.deepEqual(Object.keys(m).sort(), fields("MonitorView"));
  assert.equal(shot.up + shot.down + shot.waiting + shot.paused, shot.monitors.length);
  assert.equal(shot.down, 1);
});

test("services in the demo can be added, paused and deleted", () => {
  const edit = (change) => {
    const next = structuredClone(Demo.answer("GET", "/api/settings").settings);
    change(next);
    return Demo.answer("PUT", "/api/settings", next);
  };
  const service = (id) => Demo.answer("GET", "/api/status").monitors.find((m) => m.id === id);
  edit((s) => s.monitors.push({ ...s.monitors[1], id: "", name: "My Wiki" }));
  assert.equal(service("my-wiki").health, "Waiting");
  Demo.answer("POST", "/api/monitors/my-wiki/check");
  assert.equal(service("my-wiki").health, "Up");
  Demo.answer("POST", "/api/monitors/my-wiki/pause");
  assert.equal(service("my-wiki").paused, true);
  assert.throws(() => edit((s) => { s.monitors[1].url = "nonsense"; }), { status: 422 });
  assert.throws(() => edit((s) => { s.revision = 0; }), { status: 409 });
  edit((s) => { s.monitors = s.monitors.filter((m) => m.id !== "my-wiki"); });
  assert.equal(service("my-wiki"), undefined);
  assert.throws(() => Demo.answer("POST", "/api/monitors/nobody/check"), { status: 404 });
});

test("the built demo works in a folder of a site", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "sanguine-demo-"));
  try {
    execFileSync("python3", [path.join(ROOT, "demo", "build.py"), out]);
    const read = (name) => fs.readFileSync(path.join(out, name), "utf8");
    assert.doesNotMatch(read("index.html"), /(href|src)="\//);
    assert.doesNotMatch(read("scene.js"), /"\/pulse/);
    assert.doesNotMatch(read("demo.js"), /@VERSION@/);
  } finally {
    fs.rmSync(out, { recursive: true });
  }
});
