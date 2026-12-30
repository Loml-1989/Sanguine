"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const APP_SOURCE = fs.readFileSync(path.join(__dirname, "..", "web", "app.js"), "utf8");

function matchesSelector(el, sel) {
  if (!el || !el.tagName) return false;
  sel = sel.trim();
  const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g;
  let rest = sel;
  const attrs = [];
  rest = rest.replace(attrRe, (_, name, val) => {
    attrs.push([name, val]);
    return "";
  });
  let cls = null;
  if (rest.includes(".")) {
    const parts = rest.split(".");
    rest = parts[0];
    cls = parts[1];
  }
  if (rest && el.tagName.toLowerCase() !== rest.toLowerCase()) return false;
  if (cls && !String(el.getAttribute("class") || "").split(/\s+/).includes(cls)) return false;
  for (const [name, val] of attrs) {
    if (name === "checked") {
      if (!el.checked) return false;
      continue;
    }
    const got = el.getAttribute(name);
    if (val === undefined ? got === null : got !== val) return false;
  }
  return true;
}

function createEnv(fetchImpl) {
  const docListeners = {};
  const winListeners = {};
  const timers = [];
  let activeElement = null;

  class MockElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.attrs = new Map();
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this.style = {};
      this.value = "";
      this.checked = false;
      this.disabled = false;
      this.hidden = false;
      this.open = false;
      this.scrollTop = 0;
      this._textContent = "";
      this.dataset = new Proxy({}, {
        get: (_, key) => {
          const attr = "data-" + String(key).replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
          return this.attrs.has(attr) ? this.attrs.get(attr) : undefined;
        },
        set: (_, key, val) => {
          const attr = "data-" + String(key).replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
          this.attrs.set(attr, String(val));
          return true;
        },
      });
    }
    get id() { return this.attrs.get("id") || ""; }
    set id(v) { this.attrs.set("id", String(v)); }
    get className() { return this.attrs.get("class") || ""; }
    set className(v) { this.attrs.set("class", String(v)); }
    get textContent() {
      if (this.children.length) return this.children.map((c) => c.textContent).join("");
      return this._textContent;
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? "");
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === "checked") this.checked = true;
      if (k === "disabled") this.disabled = true;
      if (k === "open") this.open = true;
      if (k === "hidden") this.hidden = true;
    }
    getAttribute(k) {
      if (k === "class" && this.attrs.has("class")) return this.attrs.get("class");
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatch(type, extra = {}) {
      const ev = {
        type,
        target: this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        ...extra,
      };
      for (const fn of this.listeners.get(type) || []) fn(ev);
      return ev;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n === null || n === undefined || n === false) continue;
        const child = typeof n === "string" ? new MockText(n) : n;
        if (child.parentNode && child.parentNode !== this) {
          child.parentNode.children = child.parentNode.children.filter((x) => x !== child);
        }
        child.parentNode = this;
        this.children.push(child);
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._textContent = "";
      this.append(...nodes);
    }
    replaceWith(node) {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) {
        this.parentNode.children[idx] = node;
        node.parentNode = this.parentNode;
        this.parentNode = null;
      }
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
      this.parentNode = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    focus() { activeElement = this; }
    blur() { if (activeElement === this) activeElement = document.body; }
    click() {
      this.dispatch("click");
      if (this.tagName === "A" && this.attrs.has("download")) {
        downloaded.push({ href: this.attrs.get("href"), download: this.attrs.get("download") });
      }
    }
    showModal() { this.open = true; }
    close() {
      if (!this.open) return;
      this.open = false;
      this.dispatch("close");
    }
    scrollIntoView() {}
    getBoundingClientRect() { return { left: 0, right: 400, top: 0, bottom: 400, width: 400, height: 400 }; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) {
      const parts = sel.split(/\s+/).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (c instanceof MockElement) {
            if (matchesSelector(c, parts[parts.length - 1])) {
              if (parts.length === 1 || hasAncestor(c, parts.slice(0, -1))) out.push(c);
            }
            walk(c);
          }
        }
      };
      const hasAncestor = (el, chain) => {
        let cur = el.parentNode;
        let idx = chain.length - 1;
        while (cur && idx >= 0) {
          if (matchesSelector(cur, chain[idx])) idx--;
          cur = cur.parentNode;
        }
        return idx < 0;
      };
      walk(this);
      return out;
    }
  }

  class MockText {
    constructor(text) {
      this.textContent = String(text);
      this.parentNode = null;
    }
  }

  const downloaded = [];
  const body = new MockElement("body");
  const makeById = (tag, id) => {
    const el = new MockElement(tag);
    el.id = id;
    body.append(el);
    return el;
  };
  const ids = {
    favicon: makeById("link", "favicon"),
    title: makeById("span", "title"),
    add: makeById("button", "add"),
    settings: makeById("button", "settings"),
    scene: makeById("canvas", "scene"),
    tags: makeById("div", "tags"),
    hint: makeById("p", "hint"),
    headline: makeById("h1", "headline"),
    summary: makeById("p", "summary"),
    tools: makeById("form", "tools"),
    search: makeById("input", "search"),
    chips: makeById("div", "chips"),
    sort: makeById("select", "sort"),
    list: makeById("div", "list"),
    events: makeById("section", "events"),
    foot: makeById("footer", "foot"),
    sheet: makeById("dialog", "sheet"),
    toasts: makeById("div", "toasts"),
  };
  ids.events.append(new MockElement("ol"));
  activeElement = body;

  const findById = (root, id) => {
    if (root instanceof MockElement && root.id === id) return root;
    for (const c of root.children || []) {
      const found = findById(c, id);
      if (found) return found;
    }
    return null;
  };

  const document = {
    body,
    hidden: false,
    title: "",
    get activeElement() { return activeElement; },
    getElementById: (id) => findById(body, id) || ids[id] || null,
    createElement: (tag) => new MockElement(tag),
    createElementNS: (_, tag) => new MockElement(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener: (t, fn) => { (docListeners[t] ||= []).push(fn); },
  };

  const SceneCalls = [];
  const context = {
    document,
    window: null,
    location: { origin: "http://127.0.0.1:8420" },
    CSS: { escape: (s) => String(s) },
    localStorage: { getItem: () => null, setItem: () => {} },
    crypto: crypto.webcrypto,
    AbortSignal: { timeout: () => undefined },
    Blob: class MockBlob { constructor(parts) { this.text = parts.join(""); } },
    URL: {
      _i: 0,
      createObjectURL: (b) => "blob:mock/" + (++context.URL._i) + ":" + b.text.length,
      revokeObjectURL: () => {},
    },
    Scene: {
      start: (o) => SceneCalls.push(["start", o]),
      set: (m) => SceneCalls.push(["set", m]),
      calm: (c) => SceneCalls.push(["calm", c]),
    },
    fetch: fetchImpl,
    addEventListener: (t, fn) => { (winListeners[t] ||= []).push(fn); },
    setTimeout: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    structuredClone,
    console,
    Map, Set, Array, Object, String, Number, Boolean, Date, Math, Error, Promise, JSON, RegExp,
    encodeURIComponent,
  };
  context.window = context;

  vm.runInNewContext(APP_SOURCE, context);
  return {
    context,
    document,
    ids,
    downloaded,
    timers,
    flush: () => new Promise((r) => setImmediate(r)),
  };
}

function makeStatus(overrides = {}) {
  return {
    title: "My services",
    version: "0.2.0",
    now: 1700000000,
    up: 1,
    down: 0,
    waiting: 0,
    paused: 0,
    monitors: [
      {
        id: "web",
        name: "Web",
        group: "",
        kind: "http",
        target: "https://example.com",
        locked: false,
        paused: false,
        muted_until: 0,
        depends_on: "",
        health: "Up",
        since: 1699990000,
        interval_s: 60,
        last_ms: 42,
        reason: "",
        uptime: 10000,
        samples: [{ at: 1700000000, ms: 42, ok: true }],
        days: [{ day: Math.floor(1700000000 / 86400), up: 10, down: 0, ms: 420 }],
        outages: [],
      },
    ],
    tests: [],
    ...overrides,
  };
}

function makeSettings(overrides = {}) {
  return {
    can_edit: true,
    why_not: "",
    file_channels: [],
    settings: {
      version: 1,
      revision: 1,
      title: "My services",
      show_targets: false,
      monitors: [
        { id: "web", name: "Web", group: "", type: "http", url: "https://example.com", host: "", port: 0, interval: 60, timeout: 10, retries: 2, status: "200-399", keyword: "", redirects: 5, token: "", grace: 30, depends_on: "" },
      ],
      channels: [
        { id: "phone", name: "Phone", type: "ntfy", url: "https://ntfy.sh/secret", token: "", has_token: true },
      ],
    },
    ...overrides,
  };
}

test("addChannel failure preserves typed fields even when same-named channel exists", async () => {
  let settingsView = makeSettings();
  const putPayloads = [];
  const env = createEnv(async (url, opts = {}) => {
    if (url === "/api/status") return { ok: true, status: 200, text: async () => JSON.stringify(makeStatus()) };
    if (url === "/api/settings" && (!opts.method || opts.method === "GET")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(settingsView) };
    }
    if (url === "/api/settings" && opts.method === "PUT") {
      putPayloads.push(JSON.parse(opts.body));
      return { ok: false, status: 422, text: async () => JSON.stringify({ error: 'two notification channels are called "Phone"' }) };
    }
    throw new Error("unexpected fetch " + url);
  });

  await env.flush();
  env.ids.settings.click();
  await env.flush();

  const urlInput = env.document.getElementById("f-add-url");
  const nameInput = env.document.getElementById("f-add-name");
  const tokenInput = env.document.getElementById("f-add-token");
  urlInput.value = "https://ntfy.sh/other";
  urlInput.dispatch("input");
  nameInput.value = "Phone";
  nameInput.dispatch("input");
  tokenInput.value = "tok123";
  tokenInput.dispatch("input");

  const addForm = urlInput.parentNode.parentNode;
  addForm.dispatch("submit");
  await env.flush();

  assert.equal(putPayloads.length, 1);
  // Error shown and typed values survived instead of resetting.
  const problem = env.ids.sheet.querySelector(".problem");
  assert.ok(problem);
  assert.match(problem.textContent, /Phone/);
  assert.equal(env.document.getElementById("f-add-url").value, "https://ntfy.sh/other");
  assert.equal(env.document.getElementById("f-add-name").value, "Phone");
  assert.equal(env.document.getElementById("f-add-token").value, "tok123");
});

test("channel edit: keeps unchanged token, explains URL change, and can remove token", async () => {
  let settingsView = makeSettings();
  const putPayloads = [];
  const env = createEnv(async (url, opts = {}) => {
    if (url === "/api/status") return { ok: true, status: 200, text: async () => JSON.stringify(makeStatus()) };
    if (url === "/api/settings" && (!opts.method || opts.method === "GET")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(settingsView) };
    }
    if (url === "/api/settings" && opts.method === "PUT") {
      const next = JSON.parse(opts.body);
      putPayloads.push(next);
      settingsView = makeSettings({ settings: { ...next, revision: next.revision + 1, channels: next.channels.map((c) => ({ ...c, token: "" })) } });
      return { ok: true, status: 200, text: async () => JSON.stringify(settingsView) };
    }
    throw new Error("unexpected fetch " + url);
  });

  await env.flush();
  env.ids.settings.click();
  await env.flush();

  // Open editor for Phone channel.
  const editBtn = env.ids.sheet.querySelector('[data-focus="ch-edit-phone"]');
  editBtn.click();

  const editName = env.document.getElementById("f-edit-name");
  const editUrl = env.document.getElementById("f-edit-url");
  const editToken = env.document.getElementById("f-edit-token");
  assert.ok(editName && editUrl && editToken);

  // Rename only with empty token -> keeps has_token: true and original id.
  editName.value = "My Phone";
  editName.dispatch("input");
  const editForm = editName.parentNode.parentNode;
  editForm.dispatch("submit");
  await env.flush();

  assert.equal(putPayloads.length, 1);
  assert.deepEqual(putPayloads[0].channels[0], {
    id: "phone",
    name: "My Phone",
    type: "ntfy",
    url: "https://ntfy.sh/secret",
    token: "",
    has_token: true,
  });

  // Re-open editor, change URL without token -> live help says so and submit fails without losing URL.
  env.ids.sheet.querySelector('[data-focus="ch-edit-phone"]').click();
  const editUrl2 = env.document.getElementById("f-edit-url");
  editUrl2.value = "https://ntfy.sh/new-topic";
  editUrl2.dispatch("input");
  const helpSmall = env.document.getElementById("f-edit-token").parentNode.querySelector("small");
  assert.match(helpSmall.textContent, /address.*token/i);
  editUrl2.parentNode.parentNode.dispatch("submit");
  await env.flush();
  assert.equal(putPayloads.length, 1);
  assert.match(env.ids.sheet.querySelector(".problem").textContent, /address.*token/i);
  assert.equal(env.document.getElementById("f-edit-url").value, "https://ntfy.sh/new-topic");

  // Toggle "Remove saved token" and save -> sends has_token: false.
  const rmCheckbox = env.ids.sheet.querySelector(".channel .switch input");
  rmCheckbox.checked = true;
  rmCheckbox.dispatch("change");
  assert.equal(env.document.getElementById("f-edit-token").disabled, true);
  env.document.getElementById("f-edit-url").parentNode.parentNode.dispatch("submit");
  await env.flush();

  assert.equal(putPayloads.length, 2);
  assert.deepEqual(putPayloads[1].channels[0], {
    id: "phone",
    name: "My Phone",
    type: "ntfy",
    url: "https://ntfy.sh/new-topic",
    token: "",
    has_token: false,
  });
});

test("409 conflict refetches settings, explains, keeps typed data, and retry succeeds", async () => {
  let serverRevision = 1;
  let settingsView = makeSettings();
  let conflictOnce = true;
  const putRevisions = [];

  const env = createEnv(async (url, opts = {}) => {
    if (url === "/api/status") return { ok: true, status: 200, text: async () => JSON.stringify(makeStatus()) };
    if (url === "/api/settings" && (!opts.method || opts.method === "GET")) {
      settingsView.settings.revision = serverRevision;
      return { ok: true, status: 200, text: async () => JSON.stringify(settingsView) };
    }
    if (url === "/api/settings" && opts.method === "PUT") {
      const body = JSON.parse(opts.body);
      putRevisions.push(body.revision);
      if (conflictOnce) {
        conflictOnce = false;
        serverRevision = 2;
        return { ok: false, status: 409, text: async () => JSON.stringify({ error: "the settings were changed in another window; reload and try again" }) };
      }
      serverRevision = body.revision + 1;
      settingsView = makeSettings({ settings: { ...body, revision: serverRevision } });
      return { ok: true, status: 200, text: async () => JSON.stringify(settingsView) };
    }
    throw new Error("unexpected fetch " + url);
  });

  await env.flush();
  env.ids.add.click();
  await env.flush();

  const nameInput = env.document.getElementById("f-name");
  const urlInput = env.document.getElementById("f-url");
  nameInput.value = "Blog";
  nameInput.dispatch("input");
  urlInput.value = "https://blog.example.com";
  urlInput.dispatch("input");

  const editForm = env.document.getElementById("edit");
  editForm.dispatch("submit");
  await env.flush();

  // First PUT had revision 1 -> 409 -> refetched revision 2 -> typed fields survived.
  assert.deepEqual(putRevisions, [1]);
  assert.match(env.ids.sheet.querySelector(".problem").textContent, /latest settings/i);
  assert.equal(env.document.getElementById("f-name").value, "Blog");
  assert.equal(env.document.getElementById("f-url").value, "https://blog.example.com");

  // Retry immediately -> sends revision 2 and succeeds.
  env.document.getElementById("edit").dispatch("submit");
  await env.flush();
  assert.deepEqual(putRevisions, [1, 2]);
  assert.equal(env.ids.sheet.open, false);
});

test("backup download and restore warn about push privacy and missing channel tokens", async () => {
  let settingsView = makeSettings();
  const putPayloads = [];
  const env = createEnv(async (url, opts = {}) => {
    if (url === "/api/status") return { ok: true, status: 200, text: async () => JSON.stringify(makeStatus()) };
    if (url === "/api/settings" && (!opts.method || opts.method === "GET")) {
      return { ok: true, status: 200, text: async () => JSON.stringify(settingsView) };
    }
    if (url === "/api/settings" && opts.method === "PUT") {
      const body = JSON.parse(opts.body);
      putPayloads.push(body);
      settingsView = makeSettings({ settings: { ...body, revision: body.revision + 1 } });
      return { ok: true, status: 200, text: async () => JSON.stringify(settingsView) };
    }
    throw new Error("unexpected fetch " + url);
  });

  await env.flush();
  env.ids.settings.click();
  await env.flush();

  // Download shows notice with Phone + push addresses privacy warning.
  env.ids.sheet.querySelector('[data-focus="backup-download"]').click();
  assert.equal(env.downloaded.length, 1);
  const dlNotice = env.ids.sheet.querySelector(".notice");
  assert.ok(dlNotice);
  assert.match(dlNotice.textContent, /private/i);
  assert.match(dlNotice.textContent, /Phone/);

  // Restore invalid backup is rejected before PUT.
  const restoreInput = env.document.getElementById("restore");
  restoreInput.files = [{ text: async () => JSON.stringify({ version: 99, monitors: [], channels: [] }) }];
  restoreInput.dispatch("change");
  await env.flush();
  assert.equal(putPayloads.length, 0);
  assert.match(env.ids.sheet.querySelector(".problem").textContent, /another version/i);
  assert.equal(restoreInput.value, "");

  // Restore valid backup: Phone matches id+url (keeps has_token), Work does not (clears has_token and reports Work).
  const backup = {
    version: 1,
    monitors: [{ id: "api", name: "API", type: "http", url: "https://api.example.com" }],
    channels: [
      { id: "phone", name: "Phone", type: "ntfy", url: "https://ntfy.sh/secret", token: "", has_token: true },
      { id: "work", name: "Work", type: "webhook", url: "https://hooks.example.com/1", token: "", has_token: true },
    ],
  };
  restoreInput.files = [{ text: async () => JSON.stringify(backup) }];
  restoreInput.dispatch("change");
  await env.flush();

  assert.equal(putPayloads.length, 1);
  assert.equal(putPayloads[0].channels[0].has_token, true);
  assert.equal(putPayloads[0].channels[1].has_token, false);
  const restNotice = env.ids.sheet.querySelector(".notice");
  assert.match(restNotice.textContent, /Restored 1 service/);
  assert.match(restNotice.textContent, /Work/);
  assert.doesNotMatch(restNotice.textContent, /Phone/);
});

test("polling races and focus preservation across detail redraw and dialog close", async () => {
  let resolveSlow;
  let statusCalls = 0;
  const env = createEnv(async (url) => {
    if (url === "/api/status") {
      statusCalls++;
      if (statusCalls === 1) return { ok: true, status: 200, text: async () => JSON.stringify(makeStatus({ now: 1700000000 })) };
      if (statusCalls === 2) {
        return {
          ok: true,
          status: 200,
          text: () => new Promise((r) => { resolveSlow = () => r(JSON.stringify(makeStatus({ title: "STALE", now: 1700000001 }))); }),
        };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(makeStatus({ title: "FRESH", now: 1700000100 })) };
    }
    if (url === "/api/settings") {
      return { ok: true, status: 200, text: async () => JSON.stringify(makeSettings()) };
    }
    throw new Error("unexpected fetch " + url);
  });

  await env.flush();
  const card = env.ids.list.querySelector('.card[data-id="web"]');
  card.focus();
  card.click();
  await env.flush();

  // Focus Pause button inside detail sheet, then trigger two overlapping refreshes.
  const pauseBtn = env.ids.sheet.querySelector('[data-focus="pause"]');
  pauseBtn.focus();
  const pSlow = env.context.refresh();
  const pFast = env.context.refresh();
  await pFast;
  assert.equal(env.ids.title.textContent, "FRESH");
  // Now resolve the slower, older refresh -> must NOT overwrite FRESH with STALE.
  resolveSlow();
  await pSlow;
  assert.equal(env.ids.title.textContent, "FRESH");
  // Focus on Pause button survived polling redraw of detail sheet.
  assert.equal(env.document.activeElement.getAttribute("data-focus"), "pause");

  // Closing sheet restores focus to the newly rendered .card[data-id="web"].
  env.ids.sheet.close();
  assert.equal(env.document.activeElement.getAttribute("data-id"), "web");
});
