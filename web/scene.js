// Draws the drop of blood. How it moves is decided in Blood (scene/pulse.blood); this lends it the
// memory, passes on the finger, and turns what comes back into something wet. Every service is one
// of the cells afloat on it: red when up, bone and clotted when down, dark when paused.
"use strict";

const Scene = (() => {
  const HEADER = 16, PARTICLES = 900, PER_PARTICLE = 10, CELLS_AT = 9016, PER_CELL = 12, BEAT = 10;

  // The particles are drawn as soft bumps that add up. The sums of exp(k * height) give the smooth
  // front and back of the liquid, which is what lets drops melt into each other.
  const BLOB_V = `#version 300 es
precision highp float;
layout(location=0) in vec4 place;  // x, y, z, clotted
uniform vec2 scale, origin;
out vec2 q; out vec2 what;
const float SIZE = 0.265;
void main() {
  q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  what = place.zw;
  gl_Position = vec4((place.xy + q * SIZE) * scale + origin, 0.0, 1.0);
}`;
  const BLOB_F = `#version 300 es
precision highp float;
in vec2 q; in vec2 what;
out vec4 sum;
void main() {
  float f = 1.0 - dot(q, q);
  if (f <= 0.0) discard;
  float w = f * f, bulge = 0.21 * f;
  float top = w * exp(4.0 * min(what.x + bulge, 1.45));
  sum = vec4(w, top, w * exp(4.0 * min(bulge - what.x, 1.45)), top * what.y);
}`;

  // A photographer's studio, seen only as reflections: two soft boxes, a strip and a red floor.
  const STUDIO = `
float panel(vec3 r, vec3 at, vec2 size) {
  float z = dot(r, at);
  if (z <= 0.0) return 0.0;
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.001), at)), up = cross(at, side);
  vec2 d = abs(vec2(dot(r, side), dot(r, up)) / z) - size;
  return smoothstep(0.10, -0.06, max(d.x, d.y));
}
vec3 studio(vec3 r) {
  vec3 c = vec3(0.020, 0.004, 0.008) + vec3(0.36, 0.012, 0.04) * pow(max(0.0, -r.y), 1.6);
  c += vec3(1.0, 0.93, 0.90) * 1.35 * panel(r, normalize(vec3(-0.62, 0.66, 0.50)), vec2(0.34, 0.20));
  c += vec3(1.0, 0.62, 0.58) * 0.75 * panel(r, normalize(vec3(0.92, 0.18, 0.30)), vec2(0.10, 0.62));
  c += vec3(1.0, 0.30, 0.30) * 0.40 * panel(r, normalize(vec3(-0.85, -0.42, 0.10)), vec2(0.34, 0.34));
  return c;
}`;

  const LIQUID_V = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
  const LIQUID_F = `#version 300 es
precision highp float;
uniform sampler2D field;
uniform vec2 screen, middle;   // size and middle of the drop, in pixels
uniform float unit, time, beat;
out vec4 color;
${STUDIO}
float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float front(vec2 uv) { return log(texture(field, uv).g + 0.0012) * 0.25; }
// The slope of the skin, over a few pixels so that no single particle shows.
vec2 lean(vec2 uv, vec2 e) {
  float a = front(uv + vec2(-e.x, -e.y)), b = front(uv + vec2(0.0, -e.y)), c = front(uv + vec2(e.x, -e.y)), d = front(uv + vec2(-e.x, 0.0)),
        f = front(uv + vec2(e.x, 0.0)), g = front(uv + vec2(-e.x, e.y)), h = front(uv + vec2(0.0, e.y)), i = front(uv + e);
  return vec2(c + 2.0 * f + i - a - 2.0 * d - g, g + 2.0 * h + i - a - 2.0 * b - c) / (8.0 * e * screen / unit);
}
void main() {
  vec2 uv = gl_FragCoord.xy / screen, p = (gl_FragCoord.xy - middle) / unit;
  float far = length(p);
  // The room behind: a breath of warm light, and other drops, far out of focus.
  vec3 c = vec3(0.085, 0.012, 0.026) + vec3(0.30, 0.016, 0.040) * exp(-far * far * 0.42) * (0.75 + 0.25 * beat);
  for (int i = 0; i < 9; i++) {
    float k = float(i), big = 0.13 + 0.30 * hash(vec2(k, 3.1));
    vec2 at = vec2(mod(hash(vec2(k, 1.7)) * 7.0 + time * (0.02 + 0.03 * hash(vec2(k, 5.0))), 7.0) - 3.5,
                   (hash(vec2(k, 9.2)) - 0.5) * 3.4 + 0.12 * sin(time * 0.3 + k));
    float d = length(p - at);
    c += vec3(0.24, 0.014, 0.034) * smoothstep(big, big * 0.80, d) * (0.35 + 0.65 * smoothstep(big * 0.35, big, d)) * 0.34;
  }
  vec4 f = texture(field, uv);
  c += vec3(0.42, 0.012, 0.045) * smoothstep(0.0, 0.62, f.r) * 0.30;
  float edge = max(fwidth(f.r) * 0.8, 0.01), inside = smoothstep(0.62 - edge, 0.62 + edge, f.r);
  if (inside > 0.0) {
    vec2 e = 0.030 * unit / screen, slope = mix(lean(uv, e), lean(uv, e * 2.2), 0.45);
    // Fine ripples run over the skin.
    slope += 0.022 * vec2(sin(p.y * 11.0 + time * 1.7 + 3.0 * sin(p.x * 3.0)), sin(p.x * 12.0 - time * 1.4 + 3.0 * sin(p.y * 4.0)));
    vec3 n = normalize(vec3(-slope, 1.0));
    float clot = clamp(f.a / max(f.g, 0.001), 0.0, 1.0);
    clot = smoothstep(0.06, 0.42, clot);
    float thick = max(0.0, (log(f.g) + log(f.b + 0.0001)) * 0.25 - 0.70);
    vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
    float rim = 1.0 - n.z, fresnel = 0.035 + 0.965 * pow(rim, 4.0);
    float lit = max(0.0, dot(n, normalize(vec3(-0.45, 0.72, 0.55))));
    // Thin blood glows, thick blood swallows the light.
    vec3 body = mix(vec3(1.0, 0.085, 0.095), vec3(0.33, 0.002, 0.022), 1.0 - exp(-thick * 1.7));
    body *= 0.30 + 1.05 * lit;
    body += vec3(0.95, 0.05, 0.07) * pow(max(0.0, dot(n, normalize(vec3(0.55, -0.75, 0.35)))), 2.2) * 0.55;
    vec3 wet = body + studio(r) * (0.42 + fresnel) * 1.15;
    wet += vec3(1.0, 0.95, 0.92) * pow(max(0.0, dot(r, normalize(vec3(-0.50, 0.62, 0.60)))), 340.0) * 2.2;
    // A clot is dry, dark and rough.
    float grain = hash(floor(gl_FragCoord.xy / 2.0)) * 0.10 + 0.95;
    vec3 dry = vec3(0.200, 0.045, 0.045) * (0.35 + 0.95 * lit) * grain + vec3(0.55, 0.22, 0.18) * pow(rim, 2.0) * 0.35;
    c = mix(c, mix(wet, dry, clot * 0.86), inside);
  }
  c = c / (1.0 + 0.16 * c);
  c += (hash(gl_FragCoord.xy) - 0.5) / 160.0;
  color = vec4(c, 1.0);
}`;

  const CELL_V = `#version 300 es
precision highp float;
layout(location=0) in vec2 uv;
layout(location=1) in vec4 place;  // x, y, z, size
layout(location=2) in vec4 state;  // drained, resting, glow, phase
layout(location=3) in vec3 facing;
uniform vec2 scale, origin;
out vec3 vNormal; out vec4 vState; out float vRim, vHeight;
const float PI = 3.14159265;
vec3 surface(vec2 p, float dry) {
  float a = p.x * 2.0 * PI, f = p.y * PI, r = sin(f), c = cos(f), r2 = r * r;
  // The Evans-Fung profile of a human red blood cell.
  float h = 0.62 * c * (0.207 + 2.003 * r2 - 1.123 * r2 * r2);
  float spikes = pow(abs(sin(a * 4.0) * sin(f * 5.0)), 1.6) * smoothstep(0.0, 0.35, r);
  return mix(vec3(r * cos(a), r * sin(a), h), vec3(r * cos(a), r * sin(a), c) * 0.68 * (1.0 + 0.42 * spikes), dry);
}
void main() {
  float dry = state.x, e = 0.004;
  vec2 q = vec2(uv.x, clamp(uv.y, 0.006, 0.994));
  vec3 p = surface(uv, dry);
  vec3 n = normalize(cross(surface(q + vec2(0.0, e), dry) - surface(q - vec2(0.0, e), dry),
                           surface(q + vec2(e, 0.0), dry) - surface(q - vec2(e, 0.0), dry)));
  vec3 z = normalize(facing), x = normalize(cross(vec3(0.0, 1.0, 0.0), z)), y = cross(z, x);
  float a = state.w;
  mat3 m = mat3(x, y, z) * mat3(cos(a), sin(a), 0.0, -sin(a), cos(a), 0.0, 0.0, 0.0, 1.0);
  vec3 at = place.xyz + m * p * place.w;
  vNormal = m * n; vRim = length(p.xy); vState = state; vHeight = at.z;
  gl_Position = vec4(at.xy * scale + origin, -at.z * 0.3, 1.0);
}`;
  const CELL_F = `#version 300 es
precision highp float;
in vec3 vNormal; in vec4 vState; in float vRim, vHeight;
uniform sampler2D field;
uniform vec2 screen;
out vec4 color;
${STUDIO}
void main() {
  vec3 n = normalize(vNormal), light = normalize(vec3(-0.45, 0.72, 0.55)), r = reflect(vec3(0.0, 0.0, -1.0), n);
  float dry = vState.x, rest = vState.y, lit = max(0.0, (dot(n, light) + 0.40) / 1.40), rim = 1.0 - max(0.0, n.z);
  vec3 base = mix(vec3(1.0, 0.150, 0.120), vec3(1.0, 0.885, 0.810), dry);
  base = mix(base, vec3(0.30, 0.075, 0.095), rest * 0.92);
  // The hollow in the middle is thinner, so more light comes through.
  float hollow = (1.0 - smoothstep(0.05, 0.62, vRim)) * (1.0 - dry);
  vec3 c = base * mix(vec3(0.30, 0.16, 0.18), vec3(1.05), lit) * (1.0 - 0.30 * hollow);
  c += mix(vec3(1.0, 0.34, 0.28), vec3(1.0, 0.72, 0.62), dry) * pow(rim, 2.4) * (0.55 + 0.6 * vState.z) * (1.0 - 0.6 * rest);
  c += studio(r) * (0.10 + 0.45 * pow(rim, 3.0)) * (1.0 - 0.75 * dry);
  c += vec3(1.0, 0.95, 0.92) * pow(max(0.0, dot(r, light)), 90.0) * 0.55 * (1.0 - 0.8 * dry);
  // What lies under the blood is seen through it.
  vec4 f = texture(field, gl_FragCoord.xy / screen);
  float under = smoothstep(0.5, 0.8, f.r) * max(0.0, log(f.g + 0.0012) * 0.25 - vHeight - 0.34);
  color = vec4(c, exp(-under * 6.0));
}`;

  let gl, canvas, tags, hint, blob, liquid, cellProgram, cellMesh, blobShape, blobData, cellData, field, target;
  let engine = null, w = null, frame = 0, before = 0, spare = 0, visible = true, tick = 0;
  let quality = 1, slow = 0, touched = 0, unit = 100, origin = [0, 0], size = [1, 1], fieldSize = null;
  let hover = null, onPick = () => {}, calmed = false, press = null;
  let resizeObs = null, visObs = null, signals = null;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const calm = () => calmed || reduced.matches;
  const cells = new Map();
  let order = [], waiting = [];

  // ---------------------------------------------------------------- the simulation

  // Runs the WebAssembly built from scene/pulse.blood, or its translation where there is none.
  async function connect() {
    try {
      const answer = await fetch("/pulse.wasm");
      if (answer.status === 200) {
        const bytes = await answer.arrayBuffer();
        if (bytes.byteLength > 0) {
          const { instance } = await WebAssembly.instantiate(bytes, {});
          return lend(instance.exports);
        }
      }
    } catch (e) { console.info("sanguine: running the scene without WebAssembly:", e?.message || e); }
    if (typeof Pulse === "undefined") await new Promise((done, fail) => {
      const script = document.createElement("script");
      script.src = "/pulse.js";
      script.onload = done;
      script.onerror = () => { script.remove(); fail(new Error("failed to load /pulse.js")); };
      document.head.append(script);
    });
    if (typeof Pulse === "undefined") throw new Error("no pulse simulation available");
    const numbers = new Float32Array(Pulse.pulse_total()), scratch = new Uint32Array(Pulse.pulse_scratch());
    const call = (name) => (...rest) => Pulse["pulse_" + name](numbers, ...rest);
    return { ...calls(call), step: () => Pulse.pulse_step(numbers, scratch), numbers: () => numbers };
  }
  const calls = (call) => Object.fromEntries(["start", "bounds", "cells", "health", "finger", "splash"].map((n) => [n, call(n)]));
  function lend(blood) {
    blood.__wasm_call_ctors?.();
    const many = blood.pulse_total(), more = blood.pulse_scratch();
    const at = blood.blood_alloc(many * 4, 16) >>> 0, scratch = blood.blood_alloc(more * 4, 16) >>> 0;
    if (!at || !scratch) throw new Error("no memory for the scene");
    const call = (name) => (...rest) => blood["pulse_" + name](at, many, ...rest);
    // The memory can move when it grows, so the view is made anew each time.
    return { ...calls(call), step: () => blood.pulse_step(at, many, scratch, more), numbers: () => new Float32Array(blood.memory.buffer, at, many) };
  }

  // ---------------------------------------------------------------- setting up

  function build(vertex, fragment) {
    const program = gl.createProgram();
    const shaders = [];
    try {
      for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(kind);
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || "shader compile failed");
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "program link failed");
      const names = {};
      for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
        const u = gl.getActiveUniform(program, i).name;
        names[u] = gl.getUniformLocation(program, u);
      }
      return { program, names };
    } catch (e) {
      gl.deleteProgram(program);
      throw e;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
    }
  }

  function shapes() {
    const across = 44, along = 26, grid = [], index = [];
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) grid.push(i / across, j / along);
    for (let j = 0; j < along; j++) for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i, b = a + across + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const attribute = (at, count, stride, from, each) => {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, count, gl.FLOAT, false, stride, from);
      gl.vertexAttribDivisor(at, each);
    };
    const gridBuf = gl.createBuffer(), indexBuf = gl.createBuffer();
    cellMesh = { vao: gl.createVertexArray(), count: index.length, gridBuf, indexBuf };
    gl.bindVertexArray(cellMesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(grid), gl.STATIC_DRAW);
    attribute(0, 2, 0, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, (cellData = gl.createBuffer()));
    attribute(1, 4, 44, 0, 1); attribute(2, 4, 44, 16, 1); attribute(3, 3, 44, 32, 1);
    gl.bindVertexArray((blobShape = gl.createVertexArray()));
    gl.bindBuffer(gl.ARRAY_BUFFER, (blobData = gl.createBuffer()));
    attribute(0, 4, PER_PARTICLE * 4, 0, 1);
    gl.bindVertexArray(null);
  }

  function disposeGL() {
    if (gl && !gl.isContextLost()) {
      for (const p of [blob, liquid, cellProgram]) if (p?.program) gl.deleteProgram(p.program);
      for (const b of [cellMesh?.gridBuf, cellMesh?.indexBuf, cellData, blobData]) if (b) gl.deleteBuffer(b);
      for (const v of [cellMesh?.vao, blobShape]) if (v) gl.deleteVertexArray(v);
      if (field) gl.deleteTexture(field);
      if (target) gl.deleteFramebuffer(target);
    }
    blob = liquid = cellProgram = cellMesh = blobShape = blobData = cellData = field = target = null;
    fieldSize = null;
  }

  function teardown() {
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    resizeObs?.disconnect(); resizeObs = null;
    visObs?.disconnect(); visObs = null;
    signals?.abort(); signals = null;
    disposeGL();
  }

  function setupGL() {
    if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("no float textures");
    blob = build(BLOB_V, BLOB_F);
    liquid = build(LIQUID_V, LIQUID_F);
    cellProgram = build(CELL_V, CELL_F);
    shapes();
    field = gl.createTexture();
    target = gl.createFramebuffer();
  }

  function suspend(why) {
    if (why) console.info("sanguine: the scene is off:", why.message || why);
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    gl = null; press = null; hover = null;
    // Nobody is left to let go of the blood.
    if (engine) engine.finger(0, 0, 0, 0, 0);
    if (canvas) { canvas.style.cursor = ""; canvas.hidden = true; }
    if (hint) hint.hidden = true;
    tags?.replaceChildren();
    blob = liquid = cellProgram = cellMesh = blobShape = blobData = cellData = field = target = null;
    fieldSize = null;
  }

  function give_up(why) {
    teardown();
    suspend(why);
  }

  // Makes everything anew after the browser gave the graphics back. If they are lost again meanwhile,
  // the next "webglcontextrestored" comes here once more.
  function restore() {
    gl = canvas.getContext("webgl2");
    if (!gl) return give_up("no WebGL 2");
    try {
      setupGL();
    } catch (e) { return gl.isContextLost() ? suspend(e) : give_up(e); }
    canvas.hidden = false;
    hint.hidden = calm() || touched > 0;
    resize();
    wake();
  }

  async function start(options) {
    teardown();
    canvas = options.canvas; tags = options.tags; hint = options.hint; onPick = options.pick; calmed = options.calm;
    if (!canvas) return;
    gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "low-power" });
    // The list below carries the same information, so a lost scene is only a plain background.
    if (!gl) return give_up("no WebGL 2");
    signals = new AbortController();
    const sig = { signal: signals.signal };
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      suspend("the browser took the graphics away");
    }, sig);
    // While `connect` is under way there is nothing to draw yet; what follows it looks again.
    canvas.addEventListener("webglcontextrestored", () => { if (engine) restore(); }, sig);
    try {
      try { setupGL(); } catch (e) { if (!gl.isContextLost()) throw e; }
      engine = await connect();
      engine.start();
      for (let i = 0; i < 70; i++) engine.step();
    } catch (e) { return give_up(e); }
    resizeObs = new ResizeObserver(resize);
    resizeObs.observe(canvas);
    visObs = new IntersectionObserver((entries) => {
      visible = entries.at(-1)?.isIntersecting ?? true;
      syncVisibility();
    });
    visObs.observe(canvas);
    document.addEventListener("visibilitychange", syncVisibility, sig);
    reduced.addEventListener("change", refreshCalm, sig);
    hint.hidden = calm() || !gl;
    listen(sig);
    if (gl && field && !gl.isContextLost()) resize();
    else if (!canvas.getContext("webgl2").isContextLost()) restore();
    set(waiting);
  }

  function resize() {
    if (!gl || gl.isContextLost()) return;
    const width = canvas.clientWidth, height = canvas.clientHeight, dense = Math.min(devicePixelRatio || 1, 2) * quality;
    if (!width || !height) return;
    size = [width, height];
    canvas.width = Math.max(1, Math.round(width * dense));
    canvas.height = Math.max(1, Math.round(height * dense));
    // Beside the headline where there is room, above it where there is not.
    const wide = width > 760;
    unit = wide ? Math.min(height / 2.75, width / 4.2) : Math.min(width / 2.55, height / 3.55);
    origin = wide ? [width * 0.66, height * 0.49] : [width * 0.5, height * 0.415];
    engine.bounds(-origin[0] / unit + 0.06, (width - origin[0]) / unit - 0.06, -(height * (wide ? 0.98 : 0.80) - origin[1]) / unit, origin[1] / unit - 0.06);
    const fw = Math.max(1, Math.round(width * Math.min(1, dense) * 0.8)), fh = Math.max(1, Math.round(height * Math.min(1, dense) * 0.8));
    if (!fieldSize || fieldSize[0] !== fw || fieldSize[1] !== fh) {
      gl.bindTexture(gl.TEXTURE_2D, field);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.HALF_FLOAT, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, field, 0);
      const works = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!works) {
        if (gl.isContextLost()) return;
        return give_up("this graphics chip cannot draw it");
      }
      fieldSize = [fw, fh];
    }
    wake();
  }

  // ---------------------------------------------------------------- hands

  function listen(sig) {
    const place = (e) => {
      const b = canvas.getBoundingClientRect();
      return [(e.clientX - b.left - origin[0]) / unit, (origin[1] - e.clientY + b.top) / unit];
    };
    let last = null;
    const move = (e, mode) => {
      const [x, y] = place(e), t = performance.now(), dt = last ? Math.max(0.008, (t - last.t) / 1000) : 1;
      const vx = last ? (x - last.x) / dt : 0, vy = last ? (y - last.y) / dt : 0;
      last = { x, y, t };
      touched = t;
      if (!calm()) engine.finger(mode, x, y, vx, vy);
    };
    const leave = () => {
      last = null; press = null; touched = performance.now();
      canvas.style.cursor = hover ? "pointer" : "";
      if (engine) engine.finger(0, 0, 0, 0, 0);
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (!gl || e.button) return;
      press = { x: e.clientX, y: e.clientY, t: performance.now(), far: false };
      canvas.setPointerCapture?.(e.pointerId);
      last = null;
      move(e, 2);
      hint.hidden = true;
      wake();
    }, sig);
    canvas.addEventListener("pointermove", (e) => {
      if (!gl) return;
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 9) press.far = true;
      const beforeHover = hover;
      hover = find(e);
      canvas.style.cursor = hover ? "pointer" : press ? "grabbing" : "";
      move(e, press ? 2 : 1);
      if (!calm() || hover !== beforeHover) wake();
    }, sig);
    canvas.addEventListener("pointerup", (e) => {
      if (!gl) return;
      const tap = press && !press.far && performance.now() - press.t < 350, id = tap && find(e);
      const beforeHover = hover;
      if (e.pointerType !== "mouse") hover = null;
      leave();
      if (id) onPick(id);
      else if (tap && !calm()) { const [x, y] = place(e); engine.splash(x, y, 1); }
      if (!calm() || hover !== beforeHover) wake();
    }, sig);
    for (const gone of ["pointercancel", "pointerleave"]) canvas.addEventListener(gone, () => {
      if (!gl) return;
      const beforeHover = hover;
      hover = null;
      leave();
      if (!calm() || beforeHover !== null) wake();
    }, sig);
    // A quick swipe scrolls the page; a finger that rests first has taken hold of the blood.
    canvas.addEventListener("touchmove", (e) => { if (press && !calm() && performance.now() - press.t > 180 && e.cancelable) e.preventDefault(); }, { passive: false, signal: signals.signal });
    canvas.addEventListener("contextmenu", (e) => { if (press) e.preventDefault(); }, sig);
  }

  // ---------------------------------------------------------------- services

  const CODE = (health) => (health === "Up" ? 0 : health === "Down" ? 1 : 2);

  // `list` holds { id, name, health, beat }, with the ones that need attention first.
  function set(list) {
    waiting = list;
    if (!engine) return;
    const few = list.slice(0, 18), now = few.map((m) => m.id);
    // Cells keep their places while the same services are shown.
    const moved = now.slice().sort().join() !== order.slice().sort().join();
    let changed = moved;
    if (moved) { order = now; engine.cells(order.length); }
    for (const id of Array.from(cells.keys())) if (!now.includes(id)) { cells.delete(id); changed = true; }
    if (hover && !cells.has(hover)) hover = null;
    for (const m of few) {
      const at = order.indexOf(m.id), code = CODE(m.health);
      let c = cells.get(m.id);
      if (!c) { cells.set(m.id, (c = { dry: +(code === 1), rest: +(code === 2), glow: 0, last: m.beat })); changed = true; }
      else if (c.code !== code) changed = true;
      // Places change hands when the list does: nobody recovered, so there is nothing to celebrate.
      if (moved) engine.health(at, 2);
      engine.health(at, code);
      if (c.last !== m.beat && code === 0 && !calm()) {
        const k = CELLS_AT + at * PER_CELL, n = engine.numbers();
        engine.splash(n[k], n[k + 1], 0.22);
      }
      Object.assign(c, { last: m.beat, name: m.name, code });
    }
    if (calm() && changed) for (let i = 0; i < 90; i++) engine.step();
    wake();
  }

  // ---------------------------------------------------------------- every frame

  function syncVisibility() {
    if (!visible || document.hidden) {
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      return;
    }
    wake();
  }

  function refreshCalm() {
    if (calm()) {
      press = null;
      if (canvas) canvas.style.cursor = hover ? "pointer" : "";
      if (engine) engine.finger(0, 0, 0, 0, 0);
    }
    if (hint) hint.hidden = calm() || touched > 0;
    wake();
  }

  function wake() {
    if (frame || !gl || !engine || !visible || document.hidden) return;
    before = performance.now();
    frame = requestAnimationFrame(draw);
  }

  function draw(t) {
    frame = 0;
    if (!gl || !visible || document.hidden || gl.isContextLost()) return;
    if (!fieldSize) { resize(); if (!fieldSize) return; }
    const still = calm(), passed = Math.min(0.05, Math.max(0, (t - before) / 1000));
    // Left alone, thirty pictures a second are plenty.
    if (!still && performance.now() - touched > 4000 && ++tick % 2 && passed < 0.025) { frame = requestAnimationFrame(draw); return; }
    before = t;
    if (!still) {
      spare = Math.min(spare + passed, 0.05);
      while (spare >= 1 / 60) { engine.step(); spare -= 1 / 60; }
      measure(passed);
      if (!gl || !fieldSize) return;
    }
    w = engine.numbers();
    paint(still, passed);
    label();
    if (!still && !frame) frame = requestAnimationFrame(draw);
  }

  // A device that cannot keep up gets a coarser picture rather than a jerky one.
  function measure(passed) {
    slow = slow * 0.95 + (passed > 0.042 ? 0.05 : 0);
    if (slow > 0.6 && quality > 0.45) { quality *= 0.75; slow = 0; resize(); }
  }

  function paint(still, passed) {
    if (!fieldSize) return;
    const [width, height] = size, scale = [(2 * unit) / width, (2 * unit) / height];
    const shift = [(2 * origin[0]) / width - 1, 1 - (2 * origin[1]) / height];
    const place = (p) => { gl.uniform2f(p.names.scale, ...scale); gl.uniform2f(p.names.origin, ...shift); };
    // First the sums, on their own small picture.
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, ...fieldSize);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(blob.program);
    place(blob);
    gl.bindVertexArray(blobShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, blobData);
    gl.bufferData(gl.ARRAY_BUFFER, w.subarray(HEADER, HEADER + PARTICLES * PER_PARTICLE), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, PARTICLES);
    // Then the liquid they stand for.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, field);
    gl.bindVertexArray(null);
    const dense = canvas.width / width;
    gl.useProgram(liquid.program);
    gl.uniform1i(liquid.names.field, 0);
    gl.uniform2f(liquid.names.screen, canvas.width, canvas.height);
    gl.uniform2f(liquid.names.middle, origin[0] * dense, (height - origin[1]) * dense);
    gl.uniform1f(liquid.names.unit, unit * dense);
    gl.uniform1f(liquid.names.time, still ? 0 : w[0] % 3000);
    gl.uniform1f(liquid.names.beat, still ? 0 : w[BEAT]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!order.length) return;
    // And the cells afloat on it.
    const data = new Float32Array(order.length * 11), time = still ? 0 : w[0];
    const ease = (from, to, rate) => (still ? to : from + (to - from) * (1 - Math.exp(-passed * rate)));
    order.forEach((id, i) => {
      const c = cells.get(id), k = CELLS_AT + i * PER_CELL;
      c.dry = ease(c.dry, +(c.code === 1), 2.2);
      c.rest = ease(c.rest, +(c.code === 2), 2.2);
      c.glow = ease(c.glow, +(hover === id), 10);
      c.now = [w[k], w[k + 1], w[k + 2], w[k + 3] * (1 + 0.08 * c.glow)];
      const wave = i * 2.4;
      data.set([...c.now, c.dry, c.rest, c.glow, wave + time * 0.25 * (1 - c.dry),
        w[k] * 0.75 + 0.30 * Math.sin(time * 0.8 + wave) + w[k + 4] * 0.22,
        w[k + 1] * 0.75 + 0.30 * Math.cos(time * 0.65 + wave * 1.7) + w[k + 5] * 0.22, 0.85], i * 11);
    });
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(cellProgram.program);
    place(cellProgram);
    gl.uniform1i(cellProgram.names.field, 0);
    gl.uniform2f(cellProgram.names.screen, canvas.width, canvas.height);
    gl.bindVertexArray(cellMesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cellData);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.drawElementsInstanced(gl.TRIANGLES, cellMesh.count, gl.UNSIGNED_SHORT, 0, order.length);
  }

  const project = ([x, y]) => [origin[0] + x * unit, origin[1] - y * unit];

  function find(e) {
    const b = canvas.getBoundingClientRect();
    let best = null, near = Infinity;
    for (const id of order) {
      const c = cells.get(id);
      if (!c?.now) continue;
      const [x, y] = project(c.now), d = Math.hypot(e.clientX - b.left - x, e.clientY - b.top - y);
      if (d < Math.max(20, c.now[3] * unit) && d < near) { near = d; best = id; }
    }
    return best;
  }

  // Names the cells that are down, up to three, and the one pointed at.
  function label() {
    const named = order.filter((id) => cells.get(id).code === 1).slice(0, 3);
    if (hover && cells.has(hover) && !named.includes(hover)) named.push(hover);
    while (tags.children.length > named.length) tags.lastChild.remove();
    while (tags.children.length < named.length) tags.append(document.createElement("span"));
    named.forEach((id, i) => {
      const c = cells.get(id), tag = tags.children[i];
      if (!c.now) return;
      if (tag.textContent !== c.name) tag.textContent = c.name;
      const [x, y] = project(c.now), half = tag.offsetWidth / 2;
      const left = Math.min(size[0] - half - 12, Math.max(half + 12, x));
      tag.style.transform = "translate(" + (left - half).toFixed(1) + "px," + (y + c.now[3] * unit * 0.95 + 4).toFixed(1) + "px)";
    });
  }

  return { start, set, calm(on) { calmed = on; refreshCalm(); } };
})();
