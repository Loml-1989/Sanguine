// Sanguine's dashboard. No libraries and no requests to other hosts. The browser remembers only how
// you like the page to look.
"use strict";

const $ = (id) => document.getElementById(id);

// h("button", { class: "solid", onclick }, "Save") makes an element. Text is always text, never markup.
function h(tag, props, ...inside) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...inside.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
const NS = "http://www.w3.org/2000/svg";
function svg(tag, props, ...inside) {
  const el = document.createElementNS(NS, tag);
  for (const k in props) el.setAttribute(k, props[k]);
  el.append(...inside);
  return el;
}

// ---------- words ----------

const count = (n) => n.toLocaleString();
const services = (n) => count(n) + (n === 1 ? " service" : " services");
const span = (s) => {
  s = Math.max(0, Math.round(s));
  if (s < 60) return s + " s";
  const m = Math.floor(s / 60);
  if (m < 60) return m + " min";
  const hours = Math.floor(m / 60);
  if (hours < 48) return hours + " h" + (m % 60 ? " " + (m % 60) + " min" : "");
  return Math.floor(hours / 24) + " days";
};
const clock = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const moment = (s) => new Date(s * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const dayName = (d) => new Date(d * 86400000).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const percent = (up, all) => (!all ? "–" : up === all ? "100%" : (Math.floor((up / all) * 10000) / 100).toFixed(2) + "%");
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const ended = (s) => sentence(s) + (/[.!?]$/.test(s) ? "" : ".");

// ---------- settings rules & backups ----------

const BACKUP_VERSION = 1;
const SETTINGS_KEYS = new Set(["version", "revision", "title", "show_targets", "monitors", "channels"]);

const slug = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const channelId = (c) => slug(c.id || (c.name && c.name.trim()) || c.type || "");
const isPlainObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const channelLabel = (c) => c.name || c.type || c.id || "unnamed";

/** Validates the JSON structure of a settings backup before applying it. */
function validateBackup(data) {
  if (!isPlainObject(data)) return { ok: false, error: "That file isn't a sanguine backup." };
  for (const key of Object.keys(data)) {
    if (!SETTINGS_KEYS.has(key)) return { ok: false, error: "That file isn't a sanguine backup." };
  }
  if (data.version !== BACKUP_VERSION) {
    return {
      ok: false,
      error: typeof data.version === "number"
        ? "That backup is from another version of sanguine."
        : "That file isn't a sanguine backup.",
    };
  }
  if (data.title !== undefined && typeof data.title !== "string") {
    return { ok: false, error: "That backup has an invalid dashboard name." };
  }
  if (data.show_targets !== undefined && typeof data.show_targets !== "boolean") {
    return { ok: false, error: "That backup has an invalid settings flag." };
  }
  if (data.revision !== undefined && (typeof data.revision !== "number" || !Number.isInteger(data.revision) || data.revision < 0)) {
    return { ok: false, error: "That backup has an invalid revision." };
  }
  if (!Array.isArray(data.monitors) || !Array.isArray(data.channels)) {
    return { ok: false, error: "That backup is missing its services or alerts list." };
  }
  for (const m of data.monitors) {
    if (!isPlainObject(m) || typeof m.name !== "string") {
      return { ok: false, error: "A service in that backup has an invalid shape." };
    }
    if ((m.id !== undefined && typeof m.id !== "string") || (m.type !== undefined && typeof m.type !== "string")) {
      return { ok: false, error: "A service in that backup has an invalid shape." };
    }
  }
  for (const c of data.channels) {
    if (!isPlainObject(c) || typeof c.type !== "string" || typeof c.url !== "string") {
      return { ok: false, error: "An alert channel in that backup has an invalid shape." };
    }
    if ((c.id !== undefined && typeof c.id !== "string") ||
        (c.name !== undefined && typeof c.name !== "string") ||
        (c.token !== undefined && typeof c.token !== "string") ||
        (c.has_token !== undefined && typeof c.has_token !== "boolean")) {
      return { ok: false, error: "An alert channel in that backup has an invalid shape." };
    }
  }
  return { ok: true };
}

/**
 * Prepares a validated backup for PUT /api/settings, clearing has_token on channels whose id+url
 * do not match a channel with a stored token in currentSettings.
 */
function prepareRestore(backup, currentSettings) {
  const check = validateBackup(backup);
  if (!check.ok) throw new Error(check.error);
  const current = (currentSettings && Array.isArray(currentSettings.channels)) ? currentSettings.channels : [];
  const needsToken = [];
  const channels = backup.channels.map((c) => {
    const copy = structuredClone(c);
    const cid = channelId(copy);
    if (copy.has_token && !copy.token) {
      const matches = current.some((cur) => cur.id === cid && cur.url === copy.url && cur.has_token);
      if (!matches) {
        copy.has_token = false;
        needsToken.push(channelLabel(copy));
      }
    }
    return copy;
  });
  return {
    settings: {
      version: BACKUP_VERSION,
      revision: currentSettings ? currentSettings.revision : 0,
      title: backup.title ?? "",
      show_targets: backup.show_targets ?? false,
      monitors: structuredClone(backup.monitors),
      channels,
    },
    needsToken,
  };
}

function describeBackupDownload(settings) {
  const missing = (settings?.channels || []).filter((c) => c.has_token).map(channelLabel);
  if (missing.length) {
    return "Backup downloaded. Keep it private: it holds push addresses. No alert tokens are included — when restoring elsewhere, enter the token again for: " + missing.join(", ") + ".";
  }
  return "Backup downloaded. Keep it private: it holds push addresses and no alert tokens.";
}

function describeBackupRestore(monitorCount, needsToken) {
  const base = "Restored " + services(monitorCount);
  return needsToken.length
    ? base + ". Enter the access token again for: " + needsToken.join(", ") + "."
    : base + ".";
}

function buildChannelAdd(fresh) {
  const name = fresh.name.trim() || (fresh.type === "ntfy" ? "ntfy" : "Webhook");
  const url = fresh.url.trim();
  const token = fresh.token || "";
  return { id: "", name, type: fresh.type, url, token, has_token: Boolean(token) };
}

function channelTokenHelp(draft) {
  if (!draft.hadToken) return "Only if the place asks for one.";
  if (draft.remove_token) return "The saved access token will be removed when you save.";
  if (draft.url.trim() !== draft.oldUrl) return "Changing the address requires typing the access token again (or removing it).";
  return "Leave empty to keep the saved token. Changing the address requires typing it again.";
}

function buildChannelEdit(editing) {
  const name = editing.name.trim() || (editing.type === "ntfy" ? "ntfy" : "Webhook");
  const url = editing.url.trim();
  const token = editing.remove_token ? "" : (editing.token || "");
  const urlChanged = url !== editing.oldUrl;
  if (editing.hadToken && !editing.remove_token && urlChanged && !token) {
    throw new Error("Changing the address requires typing the access token again, or remove the saved token.");
  }
  const has_token = editing.remove_token ? false : (Boolean(token) || Boolean(editing.hadToken));
  return { id: editing.id, name, type: editing.type, url, token, has_token };
}

// Fits what is being typed to `current`, the channel as another window left it, and says what to look
// at. The typed name, address and token stay.
function rebaseChannelEdit(draft, current) {
  if (!current) {
    draft.hadToken = false;
    draft.remove_token = false;
    draft.oldUrl = "";
    return "That channel was removed elsewhere; saving again will add it back.";
  }
  const had = draft.hadToken, was = draft.oldUrl;
  draft.hadToken = Boolean(current.has_token);
  draft.oldUrl = current.url;
  if (!draft.hadToken) draft.remove_token = false;
  if (current.url !== was) {
    // An address nobody touched here follows the change made there.
    if (draft.url.trim() === was) { draft.url = current.url; return "Its address was changed to the one shown now."; }
    return "Its address was changed elsewhere to " + current.url + "; saving again will use yours.";
  }
  return had !== draft.hadToken ? (draft.hadToken ? "It has an access token now." : "Its access token was removed.") : "";
}

function applyChannelEdit(channels, editing) {
  const updated = buildChannelEdit(editing);
  const out = channels.slice();
  const at = out.findIndex((c) => c.id === editing.id);
  if (at < 0) out.push(updated); else out[at] = updated;
  return out;
}

function formatConflictMessage(refetched, extra) {
  const base = refetched
    ? "Settings were changed elsewhere. The latest settings are now loaded — review and try saving again."
    : "Settings were changed elsewhere. Try again in a moment.";
  return extra ? base + " " + extra : base;
}

// ---------- what we know ----------

let shot = null; // the last answer from /api/status
let form = null; // the last answer from /api/settings
let offline = false;
let show = "all";
let words = "";
const like = { sort: "own", calm: false };
try { Object.assign(like, JSON.parse(localStorage.getItem("sanguine") || "{}")); } catch { /* the defaults do */ }
const remember = () => { try { localStorage.setItem("sanguine", JSON.stringify(like)); } catch { /* only for this visit, then */ } };

const stateOf = (m) => (m.paused ? "Paused" : m.health);
const find = (id) => shot && shot.monitors.find((m) => m.id === id);

async function api(method, path, body) {
  let answer;
  try {
    answer = await fetch(path, {
      method, cache: "no-store", signal: AbortSignal.timeout(12000),
      headers: { "X-Sanguine": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Sanguine didn't answer. Check that it is running, then try again.");
  }
  let data = null;
  try { data = JSON.parse(await answer.text()); } catch { /* not every answer is JSON */ }
  if (!answer.ok) {
    const err = new Error(ended((data && data.error) || "that didn't work (status " + answer.status + ")"));
    err.status = answer.status;
    throw err;
  }
  return data;
}

function toast(text) {
  const p = h("p", {}, text);
  const host = $("sheet").open ? $("sheet") : document.body;
  if ($("toasts").parentNode !== host) host.append($("toasts"));
  $("toasts").append(p);
  setTimeout(() => p.remove(), 3500);
}

// ---------- small pictures ----------

function scale(samples) {
  const ok = samples.filter((s) => s.ok).map((s) => s.ms).sort((a, b) => a - b);
  // One slow answer shouldn't flatten all the others.
  const top = Math.max(10, ok.length ? ok[Math.floor(ok.length * 0.95)] * 1.25 : 0);
  return { top, x: (i) => (samples.length < 2 ? 100 : (i / (samples.length - 1)) * 100), y: (ms, tall) => tall - 3 - Math.min(1, ms / top) * (tall - 8) };
}

// Response times as a pulse. Failed checks are a flat line.
function pulse(m) {
  const s = m.samples.slice(-40), tall = 52, base = tall - 3;
  if (m.kind === "push" || !s.length) return null;
  const { x, y } = scale(s);
  let line = "", flat = "", fill = "M0 " + tall, was = null;
  s.forEach((p, i) => {
    const at = x(i).toFixed(2) + " " + (p.ok ? y(p.ms, tall) : base).toFixed(2);
    if (p.ok) line += (was === true ? "L" : "M") + at;
    else flat += was === false ? "L" + at : "M" + x(Math.max(0, i - 0.6)).toFixed(2) + " " + base + "L" + at;
    fill += "L" + at;
    was = p.ok;
  });
  const el = svg("svg", { class: "beat", viewBox: "0 0 100 " + tall, preserveAspectRatio: "none", "aria-hidden": "true" },
    svg("path", { class: "fill", d: fill + "L100 " + tall + "Z" }), svg("path", { d: line }));
  if (flat) el.append(svg("path", { class: "flat", d: flat }));
  return el;
}

function dayBars(m, n, tall) {
  const today = Math.floor(shot.now / 86400), byDay = new Map(m.days.map((d) => [d.day, d])), all = [];
  const strip = h("div", { class: "days" + (tall ? " tall" : ""), "aria-hidden": "true" });
  for (let day = today - n + 1; day <= today; day++) {
    const d = byDay.get(day), bar = h("span");
    const part = (cls, size) => { const i = h("i", { class: cls }); i.style.flex = String(size); bar.append(i); };
    if (!d) part("", 1);
    else {
      const bad = d.down / (d.up + d.down);
      // A failure is never too small to see.
      if (d.down) part("bad", Math.max(0.3, bad));
      if (d.up) part("ok", d.down ? Math.min(0.7, 1 - bad) : 1);
    }
    strip.append(bar);
    all.push({ day, d, bar });
  }
  return { strip, all };
}

// Calls `say` with the index under the pointer, or null when it leaves.
function track(el, n, say) {
  const at = (e) => {
    const b = el.getBoundingClientRect();
    if (!b.width) return;
    say(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - b.left) / b.width) * n))));
  };
  el.addEventListener("pointermove", at);
  el.addEventListener("pointerdown", at);
  el.addEventListener("pointerleave", () => say(null));
}

// ---------- the first screen ----------

function headline() {
  const s = shot, n = s.monitors.length;
  if (!n) return "Nothing to watch yet";
  if (s.down === 1) return s.monitors.find((m) => stateOf(m) === "Down").name + " is down";
  if (s.down) return services(s.down) + " are down";
  if (s.paused === n) return "Everything is paused";
  if (!s.up) return "Taking the pulse";
  return s.up === 1 ? "All good" : "All " + count(s.up) + " are up";
}

function summary() {
  const s = shot;
  if (offline) return "Can't reach sanguine. This is what it knew at " + clock(s.now) + ".";
  if (!s.monitors.length) return "Add a website, a server or a backup job, and see its pulse here.";
  if (s.down === 1) {
    const m = s.monitors.find((x) => stateOf(x) === "Down");
    return "For " + span(s.now - m.since) + ". " + ended(m.reason);
  }
  if (s.down) return count(s.up) + " of " + count(s.monitors.length) + " still answer.";
  if (s.waiting) return services(s.waiting) + " waiting for a first check.";
  const last = Math.max(0, ...s.monitors.flatMap((m) => m.outages.map((o) => o.end)));
  return last ? "The last outage ended " + span(s.now - last) + " ago." : "No outage on record.";
}

function line(m) {
  if (m.paused) return "Not being checked";
  if (m.health === "Waiting") return m.kind === "push" ? "Waiting for its first report" : "Waiting for its first check";
  const time = "For " + span(shot.now - m.since);
  if (m.health === "Down") return time + ". " + ended(m.reason);
  return time + (m.muted_until > shot.now ? ", alerts muted" : "");
}

const totals = (days) => days.reduce((t, d) => ({ up: t.up + d.up, all: t.all + d.up + d.down }), { up: 0, all: 0 });

function card(m) {
  const state = stateOf(m), t = totals(m.days);
  return h("button", { class: "card" + (state === "Down" ? " down" : state === "Paused" ? " off" : ""), type: "button", "data-id": m.id, onclick: () => openDetail(m.id) },
    h("header", {}, h("strong", {}, m.name), h("span", { class: "pill " + state.toLowerCase() }, state)),
    h("p", { class: "say" }, line(m)),
    pulse(m),
    dayBars(m, 45).strip,
    h("footer", {}, h("span", {}, h("b", {}, percent(t.up, t.all)), " uptime"),
      m.kind === "push" ? h("span", {}, "reports in") : state === "Up" && h("span", {}, h("b", {}, count(m.last_ms)), " ms")));
}

const share = (m) => { const t = totals(m.days); return t.all ? t.up / t.all : 2; };
const SORTS = {
  own: () => 0,
  name: (a, b) => a.name.localeCompare(b.name),
  slow: (a, b) => b.last_ms - a.last_ms,
  uptime: (a, b) => share(a) - share(b),
};

function drawList() {
  const wanted = shot.monitors.filter((m) => (show === "all" || stateOf(m) === show) && (!words || (m.name + " " + m.group + " " + m.target).toLowerCase().includes(words)));
  const focused = document.activeElement?.dataset?.id;
  const inEmpty = !focused && $("list").contains(document.activeElement);
  const out = [];
  if (!shot.monitors.length) {
    out.push(h("div", { class: "empty" }, h("h2", {}, "Add your first service"),
      h("p", {}, "It can be a website, a server at home, or a job that should report in. Sanguine checks it around the clock and tells you when it stops."),
      h("button", { class: "solid", type: "button", onclick: () => openForm() }, "Add service")));
  } else if (!wanted.length) {
    out.push(h("div", { class: "empty" }, h("h2", {}, "No match"),
      h("p", {}, words ? "No service here has “" + $("search").value.trim() + "” in its name or group." : "No service is in this state right now."),
      h("button", { class: "quiet", type: "button", onclick: showAll }, "Show all")));
  } else {
    const groups = new Map();
    for (const m of wanted) {
      const key = like.sort === "own" ? m.group : "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(m);
    }
    for (const [name, members] of groups) {
      members.sort(SORTS[like.sort] || SORTS.own);
      members.sort((a, b) => (stateOf(b) === "Down") - (stateOf(a) === "Down"));
      out.push(h("section", { class: "group" }, name && h("h2", {}, name), h("div", { class: "grid" }, members.map(card))));
    }
  }
  $("list").replaceChildren(...out);
  if (focused) document.querySelector('.card[data-id="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
  else if (inEmpty) $("list").querySelector(".empty button")?.focus({ preventScroll: true });
}

function showAll() {
  show = "all";
  words = "";
  $("search").value = "";
  drawChips();
  drawList();
}

function drawChips() {
  const s = shot, focused = document.activeElement?.dataset?.chip;
  const all = [["all", "All", s.monitors.length], ["Down", "Down", s.down], ["Up", "Up", s.up], ["Paused", "Paused", s.paused]];
  $("chips").replaceChildren(...all.filter(([key, , n]) => n || key === "all" || key === show).map(([key, label, n]) =>
    h("button", { type: "button", "data-chip": key, "aria-pressed": String(show === key), onclick: () => { show = key; drawChips(); drawList(); } }, label, h("b", {}, count(n)))));
  if (focused) document.querySelector('[data-chip="' + CSS.escape(focused) + '"]')?.focus();
}

function drawEvents() {
  const all = shot.monitors.flatMap((m) => m.outages.map((o) => ({ m, o }))).sort((a, b) => b.o.start - a.o.start).slice(0, 8);
  $("events").hidden = !all.length;
  $("events").querySelector("ol").replaceChildren(...all.map(({ m, o }) =>
    h("li", {}, h("button", { type: "button", onclick: () => openDetail(m.id) },
      h("time", {}, moment(o.start)), h("span", {}, h("b", {}, m.name), " ", h("em", {}, o.reason)),
      h("span", { class: "for" + (o.end ? "" : " now") }, o.end ? span(o.end - o.start) : "still down")))));
}

const ALARM = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#e01733"/><path d="M9 9l14 14M23 9L9 23" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>');
const RANK = ["Down", "Up", "Waiting", "Paused"];

function draw() {
  const s = shot;
  document.title = (s.down ? "(" + s.down + " down) " : "") + s.title;
  $("favicon").href = s.down ? ALARM : "/icon.svg";
  $("title").textContent = s.title;
  if ($("headline").textContent !== headline()) $("headline").textContent = headline();
  if ($("summary").textContent !== summary()) $("summary").textContent = summary();
  $("tools").hidden = !s.monitors.length;
  drawChips();
  drawList();
  drawEvents();
  $("foot").replaceChildren(
    h("span", {}, h("i"), "Checks passed"), h("span", {}, h("i", { class: "bad" }), "Checks failed"), h("span", {}, h("i", { class: "none" }), "No checks"),
    h("span", {}, "Read at " + clock(s.now) + " from sanguine " + s.version));
  if (typeof Scene !== "undefined") {
    Scene.set(s.monitors.slice().sort((a, b) => RANK.indexOf(stateOf(a)) - RANK.indexOf(stateOf(b)))
      .map((m) => ({ id: m.id, name: m.name, health: stateOf(m), beat: m.samples.length ? m.samples[m.samples.length - 1].at : 0 })));
  }
}

// ---------- the sheet ----------

let view = null; // { kind: "detail", id, range }, { kind: "form", more } or { kind: "settings", ... }
let opener = null;
let sheetSeq = 0;

function captureOpener() {
  const active = document.activeElement;
  if (active?.dataset?.id) return { type: "card", id: active.dataset.id };
  if (active?.id) return { type: "id", id: active.id };
  return null;
}

function restoreOpener() {
  if (!opener) return;
  const target = opener.type === "card"
    ? document.querySelector('.card[data-id="' + CSS.escape(opener.id) + '"]')
    : $(opener.id);
  opener = null;
  target?.focus({ preventScroll: true });
}

function sheet(title, body, foot) {
  const el = $("sheet"), top = el.querySelector(".sheet-body")?.scrollTop || 0, again = el.open && el.dataset.kind === view.kind;
  const active = el.open && el.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = active?.dataset?.focus || null;
  if (!el.open) opener = captureOpener();
  if ($("toasts").parentNode !== document.body) document.body.append($("toasts"));
  el.dataset.kind = view.kind;
  el.replaceChildren(
    h("div", { class: "sheet-top" }, h("h2", { id: "sheet-title" }, title),
      h("button", { class: "round", type: "button", "aria-label": "Close", "data-focus": "sheet-close", onclick: () => el.close() }, svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: "M6 6l12 12M18 6L6 18" })))),
    h("div", { class: "sheet-body" }, body));
  if (foot) el.append(h("div", { class: "sheet-foot" }, foot));
  if (!el.open) el.showModal();
  if (again) el.querySelector(".sheet-body").scrollTop = top;
  if (focusKey) el.querySelector('[data-focus="' + CSS.escape(focusKey) + '"]')?.focus({ preventScroll: true });
  el.append($("toasts"));
}

// Runs `job` with `button` out of reach, and says what went wrong if it fails.
async function busy(button, job) {
  button.disabled = true;
  try { await job(); } catch (e) { toast(e.message); }
  button.disabled = false;
}

function choose(name, options, now, change, small, label, focusPrefix) {
  return h("div", { class: "pick" + (small ? " small" : ""), role: "radiogroup", "aria-label": label }, options.map(([value, text]) =>
    h("label", {}, h("input", {
      type: "radio",
      name,
      value,
      "data-focus": focusPrefix ? focusPrefix + value : undefined,
      checked: value === now,
      onchange: () => change(value),
    }), h("span", {}, text))));
}

function copyLine(text) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied");
    } catch {
      // Browsers allow the clipboard only over HTTPS or on the machine itself.
      const box = h("textarea", {});
      box.value = text;
      $("sheet").append(box);
      box.select();
      toast(document.execCommand("copy") ? "Copied" : "Select the text to copy it");
      box.remove();
    }
  };
  return h("div", { class: "copy" }, h("code", {}, text), h("button", { class: "quiet", type: "button", "data-focus": "copy", onclick: copy }, "Copy"));
}

// ---------- one service ----------

function openDetail(id) {
  sheetSeq++;
  view = { kind: "detail", id, range: "checks" };
  drawDetail();
  const m = find(id);
  if (!form || (m && !m.locked && !form.settings.monitors.some((f) => f.id === id))) {
    api("GET", "/api/settings").then((f) => {
      form = f;
      if ($("sheet").open && view?.kind === "detail" && view.id === id) drawDetail();
    }, () => {});
  }
}

const actionOf = (m, path) => api("POST", "/api/monitors/" + encodeURIComponent(m.id) + "/" + path);

function chart(m) {
  const long = view.range === "days";
  const s = long ? m.days.map((d) => ({ ok: d.up > 0, ms: d.up ? Math.round(d.ms / d.up) : 0, day: d.day })) : m.samples;
  if (!s.length) return h("p", { class: "muted" }, "No checks yet.");
  const tall = 150, { top, x, y } = scale(s), read = h("p", { class: "read" });
  let path = "", fill = "", pen = false;
  const bad = [];
  s.forEach((p, i) => {
    if (p.ok) {
      const at = x(i).toFixed(2) + " " + y(p.ms, tall).toFixed(2);
      if (!pen) fill += "M" + x(i).toFixed(2) + " " + tall;
      path += (pen ? "L" : "M") + at;
      fill += "L" + at;
      if (i === s.length - 1) fill += "L" + x(i).toFixed(2) + " " + tall + "Z";
    } else {
      if (pen) fill += "L" + x(i - 1).toFixed(2) + " " + tall + "Z";
      bad.push(svg("line", { class: "bad", x1: x(i), x2: x(i), y1: tall - 22, y2: tall - 3 }));
    }
    pen = p.ok;
  });
  const cursor = svg("line", { class: "cursor", y1: 0, y2: tall, x1: 0, x2: 0, visibility: "hidden" });
  const el = svg("svg", { viewBox: "0 0 100 " + tall, preserveAspectRatio: "none", "aria-hidden": "true" },
    svg("line", { class: "axis", x1: 0, x2: 100, y1: tall - 1, y2: tall - 1 }), svg("path", { class: "fill", d: fill }), ...bad, svg("path", { class: "line", d: path }), cursor);
  track(el, s.length, (i) => {
    cursor.setAttribute("visibility", i === null ? "hidden" : "visible");
    read.textContent = "";
    if (i === null) return;
    cursor.setAttribute("x1", x(i));
    cursor.setAttribute("x2", x(i));
    read.textContent = (long ? dayName(s[i].day) : moment(s[i].at)) + ": " + (s[i].ok ? count(s[i].ms) + " ms" + (long ? " on average" : "") : "failed");
  });
  return h("div", { class: "chart" }, h("span", { class: "most" }, count(Math.round(top)) + " ms"), el, read);
}

function drawDetail() {
  const m = find(view.id);
  if (!m) { $("sheet").close(); return; }
  const state = stateOf(m), today = Math.floor(shot.now / 86400), muted = m.muted_until > shot.now;
  const mine = form?.settings.monitors.find((f) => f.id === m.id);
  const over = (n) => { const t = totals(m.days.filter((d) => d.day > today - n)); return percent(t.up, t.all); };
  const run = (path, said) => (e) => busy(e.currentTarget, async () => { await actionOf(m, path); await refresh(); toast(said); });

  const bars = dayBars(m, 90, true), read = h("p", { class: "read" });
  track(bars.strip, 90, (i) => {
    bars.all.forEach((b, k) => b.bar.classList.toggle("on", k === i));
    const at = i === null ? null : bars.all[i];
    read.textContent = !at ? "" : dayName(at.day) + ": " + (!at.d ? "no checks"
      : at.d.down ? count(at.d.down) + " of " + count(at.d.up + at.d.down) + " checks failed" : "all " + count(at.d.up) + " checks passed");
  });

  const mute = h("select", { class: "mute", "aria-label": "Mute alerts", "data-focus": "mute", onchange: (e) => {
    const minutes = e.target.value;
    if (!minutes) return;
    busy(e.target, async () => {
      await actionOf(m, "mute/" + minutes);
      await refresh();
      if ($("sheet").open && view?.kind === "detail" && view.id === m.id) drawDetail();
      toast(minutes === "0" ? "Alerts are on again" : "Alerts muted");
    });
  } }, h("option", { value: "" }, muted ? "Muted until " + moment(m.muted_until) : "Mute alerts"),
    [...(muted ? [["0", "Unmute"]] : []), ["60", "for 1 hour"], ["480", "for 8 hours"], ["1440", "for a day"], ["10080", "for a week"]].map(([v, t]) => h("option", { value: v }, t)));

  sheet(m.name, [
    h("div", {}, h("p", {}, h("span", { class: "pill " + state.toLowerCase() }, state), " ", line(m)), m.target && h("p", { class: "muted where" }, m.target)),
    form?.can_edit && h("div", { class: "actions" },
      m.paused ? h("button", { class: "solid", type: "button", "data-focus": "resume", onclick: run("resume", "Watching " + m.name + " again") }, "Resume") : null,
      !m.paused && m.kind !== "push" ? h("button", { class: "solid", type: "button", "data-focus": "check", onclick: (e) => { run("check", "Checking now")(e); setTimeout(refresh, 1500); } }, "Check now") : null,
      !m.paused ? h("button", { class: "quiet", type: "button", "data-focus": "pause", onclick: run("pause", m.name + " is paused") }, "Pause") : null,
      mine && h("button", { class: "quiet", type: "button", "data-focus": "edit", onclick: () => openForm(mine) }, "Edit"),
      mute),
    h("dl", { class: "figures" }, [["7 days", 7], ["30 days", 30], ["90 days", 90]].map(([t, n]) => h("div", {}, h("dt", {}, t), h("dd", {}, over(n))))),
    mine && m.kind === "push" && h("div", {}, h("h3", {}, "Have the job run this when it's done"), copyLine("curl -fsS -X POST " + location.origin + "/api/push/" + mine.token)),
    m.kind !== "push" && h("div", {}, h("div", { class: "between" }, h("h3", {}, "Response time"),
      choose("range", [["checks", "Latest"], ["days", "90 days"]], view.range, (v) => { view.range = v; drawDetail(); }, true, "Response time range", "range-")), chart(m)),
    h("div", {}, h("h3", {}, "Last 90 days"), bars.strip, read),
    h("div", {}, h("h3", {}, "Outages"), m.outages.length
      ? h("ul", { class: "outages" }, m.outages.slice().reverse().map((o) => h("li", {}, h("b", {}, moment(o.start) + (o.end ? ", for " + span(o.end - o.start) : ", still down")), h("p", {}, ended(o.reason)))))
      : h("p", { class: "muted" }, "None on record.")),
    m.locked && h("p", { class: "muted" }, "This one is set in sanguine.toml, so it can only be changed there."),
  ]);
}

// ---------- adding and editing ----------

const NEW = { id: "", name: "", group: "", type: "http", url: "", host: "", port: 443, interval: 60, timeout: 10, retries: 2, status: "200-399", keyword: "", redirects: 5, token: "", grace: 300, depends_on: "" };
const secret = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const EVERY = [[10, "10 seconds"], [30, "30 seconds"], [60, "minute"], [300, "5 minutes"], [900, "15 minutes"], [3600, "hour"], [21600, "6 hours"], [86400, "day"], [604800, "week"]];

// A labelled input that fills `into[key]`, which is what gets saved.
function field(into, key, label, { options, numeric, idPrefix, oninput, ...props }, help) {
  const id = (idPrefix || "f-") + key;
  const take = (e) => {
    into[key] = numeric ? (e.target.value === "" ? 0 : Number(e.target.value)) : e.target.value;
    if (oninput) oninput(e);
  };
  const input = options
    ? h("select", { id, onchange: take }, options.map(([v, t]) => h("option", { value: String(v), selected: String(v) === String(into[key]) }, t)))
    : h("input", { id, ...props, value: String(into[key]), oninput: take });
  return h("div", { class: "field" }, h("label", { for: id }, label), input, help && h("small", {}, help));
}

// Sends the settings after `change` has been made to a copy of them.
async function save(change) {
  const next = structuredClone(form.settings);
  change(next);
  try {
    form = await api("PUT", "/api/settings", next);
  } catch (err) {
    if (err.status === 409) {
      let refetched = false;
      try {
        form = await api("GET", "/api/settings");
        refetched = true;
      } catch { /* keep the error clear even if refetching failed */ }
      const conflict = new Error(formatConflictMessage(refetched));
      conflict.status = 409;
      conflict.refetched = refetched;
      throw conflict;
    }
    throw err;
  }
  await refresh();
}

async function openForm(old) {
  const seq = ++sheetSeq;
  try {
    const fetched = await api("GET", "/api/settings");
    if (seq !== sheetSeq) return;
    form = fetched;
    if (!form.can_edit) throw new Error(form.why_not);
  } catch (e) { toast(e.message); return; }
  if (old) {
    // Another window may have changed it since the page last asked.
    old = form.settings.monitors.find((f) => f.id === old.id);
    if (!old) { toast("That service was deleted in another window."); refresh(); return; }
  }
  view = { kind: "form", more: false };
  const draft = { ...NEW, ...(old || {}) };
  if (!draft.token) draft.token = secret();
  drawForm(draft, old);
  if (!old) $("f-name")?.focus();
}

function drawForm(draft, old, problem) {
  const push = draft.type === "push", web = draft.type === "http";
  const every = EVERY.some(([s]) => s === draft.interval) ? EVERY : [[draft.interval, span(draft.interval)], ...EVERY];
  const monitors = shot?.monitors || [];
  const others = monitors.filter((m) => m.id !== draft.id).map((m) => [m.id, m.name]);
  const groups = [...new Set(monitors.map((m) => m.group).filter(Boolean))];
  const submit = h("button", { class: "solid", type: "submit", form: "edit" }, old ? "Save changes" : "Start watching");

  const remove = old && h("button", { class: "quiet", type: "button", onclick: async (e) => {
    const b = e.currentTarget;
    if (b.className !== "danger") { b.className = "danger"; b.textContent = "Delete with its history"; return; }
    b.disabled = true;
    try {
      await save((s) => { s.monitors = s.monitors.filter((f) => f.id !== old.id); });
      $("sheet").close();
      toast(old.name + " is deleted");
    } catch (err) {
      if (err.status === 409 && err.refetched && !form.settings.monitors.some((f) => f.id === old.id)) {
        await refresh();
        $("sheet").close();
        toast(old.name + " was already deleted");
        return;
      }
      drawForm(draft, old, err.message);
      $("sheet").querySelector(".problem")?.scrollIntoView({ block: "center" });
    }
  } }, "Delete");

  const change = (type) => {
    draft.type = type;
    if (!old) draft.interval = type === "push" ? 86400 : 60;
    drawForm(draft, old);
    $("sheet").querySelector("[name=type]:checked")?.focus();
  };

  const send = async (e) => {
    e.preventDefault();
    const ready = { ...draft, name: draft.name.trim(), group: draft.group.trim(), url: draft.url.trim(), host: draft.host.trim() };
    if (web && ready.url && !/^[a-z]+:\/\//i.test(ready.url)) ready.url = "https://" + ready.url;
    if (!push) ready.token = "";
    submit.disabled = true;
    try {
      await save((s) => {
        const at = old ? s.monitors.findIndex((f) => f.id === old.id) : -1;
        if (at < 0) s.monitors.push(ready); else s.monitors[at] = ready;
      });
    } catch (err) {
      let msg = err.message;
      if (err.status === 409 && err.refetched && old && !form.settings.monitors.some((f) => f.id === old.id)) {
        msg = formatConflictMessage(true, "That service was removed elsewhere; saving again will add it back.");
      }
      drawForm(draft, old, msg);
      $("sheet").querySelector(".problem")?.scrollIntoView({ block: "center" });
      return;
    }
    // A job needs its address next, and somebody who edited wants to see the result.
    const made = form.settings.monitors[old ? form.settings.monitors.findIndex((f) => f.id === old.id) : form.settings.monitors.length - 1];
    if (made && (push || old)) openDetail(made.id); else $("sheet").close();
    toast(old ? "Saved" : "Watching " + ready.name);
  };

  sheet(old ? "Edit " + old.name : "Add service", h("form", { id: "edit", class: "fields", novalidate: true, onsubmit: send },
    problem && h("p", { class: "problem", role: "alert" }, problem),
    choose("type", [["http", "Website"], ["tcp", "Port"], ["push", "Job"]], draft.type, change, false, "Service type", "type-"),
    h("p", { class: "muted" }, web ? "Opens an address and checks the answer." : push ? "Waits for a backup or a scheduled job to report in, and tells you when it's late."
      : "Checks that something is listening, such as a database, a game server or a router."),
    field(draft, "name", "Name", { autocomplete: "off", placeholder: web ? "My website" : push ? "Nightly backup" : "NAS" }),
    web && field(draft, "url", "Address", { type: "url", inputmode: "url", autocapitalize: "none", placeholder: "https://example.com" }),
    draft.type === "tcp" && h("div", { class: "two" }, field(draft, "host", "Host", { autocapitalize: "none", placeholder: "192.168.1.10" }), field(draft, "port", "Port", { numeric: true, type: "number", min: 1, max: 65535 })),
    field(draft, "interval", push ? "Expected every" : "Check every", { options: every, numeric: true }),
    field(draft, "group", "Group", { list: "groups", autocomplete: "off", placeholder: "Home, Internet…" }),
    h("datalist", { id: "groups" }, groups.map((g) => h("option", { value: g }))),
    h("details", { open: view.more, ontoggle: (e) => { view.more = e.target.open; } }, h("summary", {}, "More options"), h("div", { class: "fields" },
      web && field(draft, "keyword", "The page must contain", { autocomplete: "off" }, "Leave empty to accept any page."),
      web && h("div", { class: "two" }, field(draft, "status", "Status that is fine", { autocomplete: "off" }), field(draft, "redirects", "Redirects to follow", { numeric: true, type: "number", min: 0, max: 10 })),
      push ? field(draft, "grace", "Seconds it may be late", { numeric: true, type: "number", min: 0 })
        : h("div", { class: "two" }, field(draft, "timeout", "Seconds to wait", { numeric: true, type: "number", min: 1, max: 120 }), field(draft, "retries", "Failures to forgive", { numeric: true, type: "number", min: 0, max: 20 })),
      field(draft, "depends_on", "Reached through", { options: [["", "Nothing in particular"], ...others] }, "While that one is down, you get no alert for this one."))),
  ), [remove, submit]);
}

// ---------- settings ----------

const blank = (type) => ({ id: "", name: "", type, url: "", token: "", has_token: false });

async function openSettings() {
  const seq = ++sheetSeq;
  try {
    const fetched = await api("GET", "/api/settings");
    if (seq !== sheetSeq) return;
    form = fetched;
  } catch (e) { toast(e.message); return; }
  view = {
    kind: "settings",
    general: { title: form.settings.title || shot?.title || "", show_targets: form.settings.show_targets },
    channel: blank("ntfy"),
    adding: !form.file_channels.length && !form.settings.channels.length,
    editing: null,
    backupNote: "",
  };
  drawSettings();
}

// Says how the test of channel `id` went, once it is known.
async function testResult(id) {
  for (let i = 0; i < 40; i++) {
    await new Promise((done) => setTimeout(done, 750));
    await refresh();
    const t = shot?.tests.find((x) => x.channel === id);
    if (t && t.at) return t.fault ? "The test failed: " + t.fault : "The test alert was sent. Did it arrive?";
  }
  return "The test is taking long. Try again in a minute.";
}

function drawSettings(problem) {
  const can = form.can_edit, s = form.settings, fresh = view.channel, general = view.general;

  const syncGeneral = () => {
    view.general = { title: form.settings.title || shot?.title || "", show_targets: form.settings.show_targets };
  };

  const apply = async (change, said, onSuccess) => {
    try {
      await save(change);
    } catch (e) {
      drawSettings(e.message);
      $("sheet").querySelector(".problem")?.scrollIntoView({ block: "center" });
      return false;
    }
    syncGeneral();
    if (onSuccess) onSuccess();
    drawSettings();
    if (said) toast(said);
    return true;
  };

  const test = (c) => (e) => {
    const b = e.currentTarget;
    busy(b, async () => {
      b.textContent = "Sending…";
      await api("POST", "/api/channels/" + encodeURIComponent(c.id) + "/test");
      toast(await testResult(c.id));
    }).then(() => { b.textContent = "Send a test"; });
  };

  const startEditChannel = (c) => {
    view.editing = {
      id: c.id,
      type: c.type,
      oldUrl: c.url,
      hadToken: Boolean(c.has_token),
      name: c.name || "",
      url: c.url || "",
      token: "",
      remove_token: false,
    };
    drawSettings();
    $("f-edit-name")?.focus();
  };

  const channelEditor = (c) => {
    const draft = view.editing;
    const isNtfy = draft.type === "ntfy";
    const helpEl = h("small", {}, channelTokenHelp(draft));
    const tokenField = field(draft, "token", "Access token", {
      idPrefix: "f-edit-",
      type: "password",
      autocomplete: "off",
      disabled: draft.remove_token,
      placeholder: draft.hadToken && !draft.remove_token && draft.url.trim() === draft.oldUrl ? "Leave empty to keep saved token" : "",
    }, " ");
    tokenField.querySelector("small").replaceWith(helpEl);
    const tokenInput = tokenField.querySelector("input");

    const updateTokenState = () => {
      helpEl.textContent = channelTokenHelp(draft);
      tokenInput.disabled = Boolean(draft.remove_token);
      tokenInput.placeholder = draft.hadToken && !draft.remove_token && draft.url.trim() === draft.oldUrl
        ? "Leave empty to keep saved token"
        : "";
    };

    const urlField = field(draft, "url", isNtfy ? "Topic address" : "Address", {
      idPrefix: "f-edit-",
      type: "url",
      inputmode: "url",
      autocapitalize: "none",
      placeholder: isNtfy ? "https://ntfy.sh/a-name-nobody-guesses" : "http://homeassistant.lan:8123/api/webhook/…",
      oninput: updateTokenState,
    });

    const saveEdit = async (e) => {
      e.preventDefault();
      try {
        buildChannelEdit(draft);
      } catch (err) {
        drawSettings(err.message);
        $("sheet").querySelector(".problem")?.scrollIntoView({ block: "center" });
        return;
      }
      try {
        await save((x) => { x.channels = applyChannelEdit(x.channels, draft); });
      } catch (err) {
        let msg = err.message;
        if (err.status === 409 && err.refetched) {
          const extra = rebaseChannelEdit(draft, form.settings.channels.find((x) => x.id === draft.id));
          msg = formatConflictMessage(true, extra);
        }
        drawSettings(msg);
        $("sheet").querySelector(".problem")?.scrollIntoView({ block: "center" });
        return;
      }
      syncGeneral();
      view.editing = null;
      drawSettings();
      toast("Saved");
    };

    return h("div", { class: "channel" },
      h("div", { class: "between" }, h("b", {}, c.name || c.type), h("span", { class: "pill" }, c.type)),
      h("form", { class: "fields", novalidate: true, onsubmit: saveEdit },
        field(draft, "name", "Name", { idPrefix: "f-edit-", autocomplete: "off", placeholder: isNtfy ? "My phone" : "Home Assistant" }),
        urlField,
        tokenField,
        draft.hadToken && h("label", { class: "switch" },
          h("span", {}, "Remove saved token", h("small", {}, "Save without an access token for this channel.")),
          h("input", {
            type: "checkbox",
            checked: draft.remove_token,
            onchange: (e) => {
              draft.remove_token = e.target.checked;
              if (draft.remove_token) {
                draft.token = "";
                tokenInput.value = "";
              }
              updateTokenState();
            },
          })),
        h("div", { class: "actions" },
          h("button", { class: "solid", type: "submit" }, "Save"),
          h("button", { class: "quiet", type: "button", onclick: () => {
            view.editing = null;
            drawSettings();
            $("sheet").querySelector('[data-focus="ch-edit-' + CSS.escape(c.id) + '"]')?.focus();
          } }, "Cancel"))));
  };

  const channel = (c, editable) => {
    if (editable && view.editing?.id === c.id) return channelEditor(c);
    return h("div", { class: "channel" },
      h("div", { class: "between" }, h("b", {}, c.name || c.type), h("span", { class: "pill" }, c.type)),
      h("p", {}, c.url || "Set in sanguine.toml"),
      editable && c.has_token && h("p", { class: "muted" }, "Access token saved."),
      can && h("div", { class: "actions" },
        h("button", { class: "quiet", type: "button", "data-focus": "ch-test-" + c.id, onclick: test(c) }, "Send a test"),
        editable && h("button", { class: "quiet", type: "button", "data-focus": "ch-edit-" + c.id, onclick: () => startEditChannel(c) }, "Edit"),
        editable && h("button", { class: "quiet", type: "button", "data-focus": "ch-remove-" + c.id, onclick: () => apply((x) => { x.channels = x.channels.filter((y) => y.id !== c.id); }, (c.name || c.type) + " is removed") }, "Remove")));
  };

  const addChannel = (e) => {
    e.preventDefault();
    const ready = buildChannelAdd(fresh);
    apply((x) => { x.channels.push(ready); }, "Added. Send a test to be sure it works.", () => {
      view.channel = blank(fresh.type);
      view.adding = false;
    });
  };

  const download = () => {
    const href = URL.createObjectURL(new Blob([JSON.stringify(s, null, 2)], { type: "application/json" }));
    const link = h("a", { href, download: "sanguine-settings.json" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    const note = describeBackupDownload(s);
    view.backupNote = note;
    drawSettings();
    toast(note);
  };

  const restore = async (e) => {
    const input = e.target;
    const file = input.files[0];
    if (!file) return;
    let old;
    try {
      old = JSON.parse(await file.text());
    } catch {
      input.value = "";
      drawSettings("That file isn't a sanguine backup.");
      return;
    }
    input.value = "";
    let prepared;
    try {
      prepared = prepareRestore(old, s);
    } catch (err) {
      drawSettings(err.message);
      return;
    }
    const note = describeBackupRestore(prepared.settings.monitors.length, prepared.needsToken);
    await apply(
      (x) => Object.assign(x, prepared.settings, { revision: x.revision }),
      note,
      () => {
        view.editing = null;
        view.backupNote = note;
      }
    );
  };

  const ntfy = fresh.type === "ntfy", all = [
    ...form.file_channels.map((c) => channel(c, false)),
    ...s.channels.map((c) => channel(c, true)),
  ];
  sheet("Settings", [
    problem && h("p", { class: "problem", role: "alert" }, problem),
    !can && h("p", { class: "problem" }, form.why_not),
    can && h("form", { class: "fields", onsubmit: (e) => { e.preventDefault(); apply((x) => Object.assign(x, general), "Saved"); } },
      field(general, "title", "Name of this dashboard", { maxlength: 100, autocomplete: "off" }),
      h("label", { class: "switch" }, h("span", {}, "Show addresses", h("small", {}, "Everyone who can open this page sees the URLs and hosts being watched.")),
        h("input", { type: "checkbox", checked: general.show_targets, onchange: (e) => { general.show_targets = e.target.checked; } })),
      h("div", {}, h("button", { class: "solid", type: "submit" }, "Save"))),
    h("div", {}, h("h3", {}, "Alerts"),
      !all.length && h("p", { class: "muted gap" }, "Nobody is told about outages yet." + (can ? " Add an ntfy topic to get them on your phone, or a webhook for Home Assistant and others." : "")),
      all,
      can && h("details", { open: view.adding, ontoggle: (e) => { view.adding = e.target.open; } }, h("summary", {}, "Add a place to send alerts"),
        h("form", { class: "fields", novalidate: true, onsubmit: addChannel },
          choose("channel", [["ntfy", "ntfy"], ["webhook", "Webhook"]], fresh.type, (v) => { fresh.type = v; drawSettings(); }, false, "Alert type", "ch-type-"),
          field(fresh, "url", ntfy ? "Topic address" : "Address", { idPrefix: "f-add-", type: "url", inputmode: "url", autocapitalize: "none", placeholder: ntfy ? "https://ntfy.sh/a-name-nobody-guesses" : "http://homeassistant.lan:8123/api/webhook/…" }, ntfy ? "Subscribe to the same topic in the ntfy app." : "It gets a JSON message with POST."),
          field(fresh, "name", "Name", { idPrefix: "f-add-", autocomplete: "off", placeholder: ntfy ? "My phone" : "Home Assistant" }),
          field(fresh, "token", "Access token", { idPrefix: "f-add-", type: "password", autocomplete: "off" }, "Only if the place asks for one."),
          h("div", {}, h("button", { class: "solid", type: "submit" }, "Add"))))),
    h("div", {}, h("h3", {}, "This browser"),
      h("label", { class: "switch" }, h("span", {}, "Calm picture", h("small", {}, "Stops the bloodstream from moving. Saves battery too.")),
        h("input", { type: "checkbox", id: "calm", checked: like.calm, onchange: (e) => { like.calm = e.target.checked; remember(); if (typeof Scene !== "undefined") Scene.calm(like.calm); } }))),
    can && h("div", {}, h("h3", {}, "Backup"),
      h("p", { class: "muted gap" }, "The file holds the services and alerts made here, with the jobs' secret addresses (keep it private) and without access tokens."),
      view.backupNote && h("p", { class: "notice gap", role: "status" }, view.backupNote),
      h("div", { class: "actions" },
        h("button", { class: "quiet", type: "button", "data-focus": "backup-download", onclick: download }, "Download"),
        h("button", { class: "quiet", type: "button", "data-focus": "backup-restore", onclick: () => $("restore").click() }, "Restore from a file"),
        h("input", { id: "restore", type: "file", accept: ".json,application/json", hidden: true, onchange: restore }))),
    h("div", {}, h("h3", {}, "Keyboard"), h("dl", { class: "keys" },
      [["/", "Find a service"], ["N", "Add a service"], ["S", "Settings"], ["R", "Read again now"], ["Esc", "Close"]].map(([k, t]) => [h("dt", {}, h("kbd", {}, k)), h("dd", {}, t)]))),
    h("p", { class: "muted" }, "Sanguine " + (shot?.version || "") + ". Other programs can read ", h("a", { href: "/api/status" }, "/api/status"), " and ", h("a", { href: "/metrics" }, "/metrics"), "."),
  ]);
}

// ---------- keeping up ----------

let timer = 0;
let refreshSeq = 0;

async function refresh() {
  clearTimeout(timer);
  const seq = ++refreshSeq;
  try {
    const nextShot = await api("GET", "/api/status");
    if (seq !== refreshSeq) return;
    shot = nextShot;
    offline = false;
  } catch (e) {
    if (seq !== refreshSeq) return;
    offline = true;
    if (!shot) $("summary").textContent = e.message;
  }
  if (shot) {
    draw();
    // Forms are left alone, so that nothing typed is lost.
    if ($("sheet").open && view?.kind === "detail" && !$("sheet").querySelector("select:focus")) drawDetail();
  }
  if (!document.hidden && seq === refreshSeq) timer = setTimeout(refresh, shot?.waiting ? 3000 : 10000);
}

function boot() {
  words = $("search").value.trim().toLowerCase();
  $("add").addEventListener("click", () => openForm());
  $("settings").addEventListener("click", openSettings);
  $("tools").addEventListener("submit", (e) => e.preventDefault());
  $("search").addEventListener("input", (e) => { words = e.target.value.trim().toLowerCase(); drawList(); });
  $("sort").value = like.sort;
  $("sort").addEventListener("change", (e) => { like.sort = e.target.value; remember(); drawList(); });
  $("sheet").addEventListener("click", (e) => {
    // A click beside the sheet closes it, unless something typed could be lost.
    if (e.target !== $("sheet") || view?.kind === "form") return;
    if (view?.kind === "settings" && (view.editing || (view.adding && (view.channel.url || view.channel.name || view.channel.token)))) return;
    const b = $("sheet").getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) $("sheet").close();
  });
  $("sheet").addEventListener("close", () => {
    if ($("toasts").parentNode !== document.body) document.body.append($("toasts"));
    view = null;
    restoreOpener();
  });
  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || $("sheet").open || !shot || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const go = {
      "/": () => !$("tools").hidden && $("search").focus(),
      n: () => openForm(),
      s: openSettings,
      r: () => refresh().then(() => toast(offline ? "Sanguine didn't answer" : "Read again")),
    }[e.key.toLowerCase()];
    if (go) { e.preventDefault(); go(); }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });

  if (typeof Scene !== "undefined") {
    Scene.start({ canvas: $("scene"), tags: $("tags"), hint: $("hint"), calm: like.calm, pick: openDetail });
  }
  refresh();
  api("GET", "/api/settings").then((f) => {
    if (!form) {
      form = f;
      if ($("sheet").open && view?.kind === "detail") drawDetail();
    }
  }, () => {});
}

if (typeof document !== "undefined" && $("add")) boot();

if (typeof module === "object" && module.exports) {
  module.exports = {
    slug,
    channelId,
    validateBackup,
    prepareRestore,
    describeBackupDownload,
    describeBackupRestore,
    buildChannelAdd,
    channelTokenHelp,
    buildChannelEdit,
    applyChannelEdit,
    rebaseChannelEdit,
    formatConflictMessage,
  };
}
