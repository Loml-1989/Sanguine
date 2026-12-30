#!/usr/bin/env node
// Checks that the WebAssembly build of scene/pulse.blood and its JS translation (web/pulse.js)
// stay free of NaN and agree within sensible tolerances across a multi-phase simulation.
// Individual particles use chance() which crosses floor() boundaries between f32 and f64, so
// we verify every float is finite and compare header state, cells, and particle ensemble stats.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const wasmPath = process.argv[2];
if (!wasmPath) {
  console.error("usage: node tools/scene_parity.mjs <path/to/pulse.wasm>");
  process.exit(2);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const pulseJsPath = path.resolve(here, "../web/pulse.js");
const pulseSource = fs.readFileSync(pulseJsPath, "utf8");
const Pulse = vm.runInNewContext(`${pulseSource}\n;Pulse;`);

const wasmBytes = fs.readFileSync(wasmPath);
const wasmModule = new WebAssembly.Module(wasmBytes);
const imports = WebAssembly.Module.imports(wasmModule);
if (imports.length > 0) {
  console.error("unexpected wasm imports:", imports);
  process.exit(1);
}

const instance = await WebAssembly.instantiate(wasmModule, {});
const blood = instance.exports;
blood.__wasm_call_ctors?.();

const REQUIRED = [
  "memory",
  "blood_alloc",
  "pulse_total",
  "pulse_scratch",
  "pulse_start",
  "pulse_bounds",
  "pulse_cells",
  "pulse_health",
  "pulse_finger",
  "pulse_splash",
  "pulse_step",
];
for (const name of REQUIRED) {
  if (!(name in blood)) {
    console.error(`missing wasm export: ${name}`);
    process.exit(1);
  }
}

const total = blood.pulse_total() >>> 0;
const scratchLen = blood.pulse_scratch() >>> 0;
if (total !== Pulse.pulse_total() || scratchLen !== Pulse.pulse_scratch()) {
  console.error(
    `size mismatch: wasm=(${total}, ${scratchLen}) js=(${Pulse.pulse_total()}, ${Pulse.pulse_scratch()})`
  );
  process.exit(1);
}

const at = blood.blood_alloc(total * 4, 16) >>> 0;
const scratch = blood.blood_alloc(scratchLen * 4, 16) >>> 0;
if (!at || !scratch) {
  console.error("blood_alloc failed");
  process.exit(1);
}

const wasm = {
  start: () => blood.pulse_start(at, total),
  bounds: (l, r, b, t) => blood.pulse_bounds(at, total, l, r, b, t),
  cells: (n) => blood.pulse_cells(at, total, n),
  health: (c, s) => blood.pulse_health(at, total, c, s),
  finger: (m, x, y, vx, vy) => blood.pulse_finger(at, total, m, x, y, vx, vy),
  splash: (x, y, f) => blood.pulse_splash(at, total, x, y, f),
  step: () => blood.pulse_step(at, total, scratch, scratchLen),
  numbers: () => new Float32Array(blood.memory.buffer, at, total),
};

const jsNumbers = new Float32Array(total);
const jsScratch = new Uint32Array(scratchLen);
const js = {
  start: () => Pulse.pulse_start(jsNumbers),
  bounds: (l, r, b, t) => Pulse.pulse_bounds(jsNumbers, l, r, b, t),
  cells: (n) => Pulse.pulse_cells(jsNumbers, n),
  health: (c, s) => Pulse.pulse_health(jsNumbers, c, s),
  finger: (m, x, y, vx, vy) => Pulse.pulse_finger(jsNumbers, m, x, y, vx, vy),
  splash: (x, y, f) => Pulse.pulse_splash(jsNumbers, x, y, f),
  step: () => Pulse.pulse_step(jsNumbers, jsScratch),
  numbers: () => jsNumbers,
};

const HEADER = 16;
const PARTICLES = 900;
const PER_PARTICLE = 10;
const CELLS_AT = 9016;
const PER_CELL = 12;
const CELL_COUNT = 8;

const LIMITS = {
  header: 0.05,
  cellMeta: 0.005,
  cellPos: 0.25,
  ensemble: 0.08,
};

let stepCount = 0;
const peak = { header: 0, cellMeta: 0, cellPos: 0, ensemble: 0 };

function ensemble(w) {
  let sx = 0, sy = 0, sz = 0, r2sum = 0, clotSum = 0;
  for (let i = 0; i < PARTICLES; i++) {
    const p = HEADER + i * PER_PARTICLE;
    const x = w[p], y = w[p + 1], z = w[p + 2];
    sx += x; sy += y; sz += z;
    r2sum += x * x + y * y + z * z;
    clotSum += w[p + 3];
  }
  return [sx / PARTICLES, sy / PARTICLES, sz / PARTICLES, Math.sqrt(r2sum / PARTICLES), clotSum / PARTICLES];
}

function fail(msg) {
  console.error(`parity failure (step ${stepCount}): ${msg}`);
  process.exit(1);
}

function check(phase) {
  const wn = wasm.numbers();
  const jn = js.numbers();
  for (let i = 0; i < total; i++) {
    if (!Number.isFinite(wn[i])) fail(`${phase}: non-finite wasm value at ${i}: ${wn[i]}`);
    if (!Number.isFinite(jn[i])) fail(`${phase}: non-finite js value at ${i}: ${jn[i]}`);
  }
  for (let i = 0; i < HEADER; i++) {
    const d = Math.abs(wn[i] - jn[i]);
    if (d > peak.header) peak.header = d;
    if (d > LIMITS.header) fail(`${phase}: header[${i}] diff ${d} > ${LIMITS.header} (wasm=${wn[i]} js=${jn[i]})`);
  }
  for (let k = 0; k < CELL_COUNT; k++) {
    const c = CELLS_AT + k * PER_CELL;
    for (let o = 0; o < 3; o++) {
      const d = Math.abs(wn[c + o] - jn[c + o]);
      if (d > peak.cellPos) peak.cellPos = d;
      if (d > LIMITS.cellPos) fail(`${phase}: cell ${k} pos[${o}] diff ${d} > ${LIMITS.cellPos}`);
    }
    for (const o of [3, 7, 8, 9, 10]) {
      const d = Math.abs(wn[c + o] - jn[c + o]);
      if (d > peak.cellMeta) peak.cellMeta = d;
      if (d > LIMITS.cellMeta) fail(`${phase}: cell ${k} meta[${o}] diff ${d} > ${LIMITS.cellMeta}`);
    }
  }
  const we = ensemble(wn);
  const je = ensemble(jn);
  for (let i = 0; i < we.length; i++) {
    const d = Math.abs(we[i] - je[i]);
    if (d > peak.ensemble) peak.ensemble = d;
    if (d > LIMITS.ensemble) fail(`${phase}: ensemble[${i}] diff ${d} > ${LIMITS.ensemble} (wasm=${we[i]} js=${je[i]})`);
  }
}

function advance(n, phase) {
  for (let i = 0; i < n; i++) {
    wasm.step();
    js.step();
    stepCount++;
    check(phase);
  }
}

function both(fn) {
  fn(wasm);
  fn(js);
}

both((e) => {
  e.start();
  e.bounds(-2.2, 2.2, -1.6, 1.6);
  e.cells(CELL_COUNT);
});
check("init");
advance(80, "settle");

both((e) => e.health(0, 1.0));
advance(100, "clot");

both((e) => e.finger(2.0, 0.35, -0.2, 1.5, -0.8));
advance(40, "hold");

both((e) => e.finger(1.0, -0.4, 0.3, -2.0, 1.2));
advance(20, "brush");

both((e) => {
  e.finger(0.0, 0.0, 0.0, 0.0, 0.0);
  e.health(0, 0.0);
});
advance(60, "recover");

both((e) => e.splash(-0.2, 0.15, 1.2));
advance(80, "splash");

console.log(
  `scene_parity: ok (${stepCount} steps; max header=${peak.header.toExponential(3)}, ` +
    `cellPos=${peak.cellPos.toExponential(3)}, cellMeta=${peak.cellMeta.toExponential(3)}, ` +
    `ensemble=${peak.ensemble.toExponential(3)})`
);
