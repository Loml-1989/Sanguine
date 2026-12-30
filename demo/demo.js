/* The demo's stand-in for the program: it answers the dashboard's requests with made-up services.
 * Nothing is checked, sent or stored, and reloading the page starts anew. */
"use strict";

const Demo = (() => {
  const README = "https://github.com/Loml-1989/Sanguine#readme";
  const DAY = 86400;
  const now = () => Math.floor(Date.now() / 1000);
  const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "service";
  const refused = (status, error) => { throw Object.assign(new Error(error), { status }); };

  const born = now();
  const basics = { group: "", type: "http", url: "", host: "", port: 443, interval: 5, timeout: 10, retries: 2, status: "200-399", keyword: "", redirects: 5, token: "", grace: 300, depends_on: "" };
  const settings = {
    version: 1, revision: 1, title: "Homelab", show_targets: true,
    monitors: [
      { name: "Router", group: "Network", type: "tcp", host: "192.168.1.1", port: 53, usual: 3 },
      { name: "Pi-hole", group: "Network", url: "http://192.168.1.2/admin/", depends_on: "router", usual: 11 },
      { name: "Internet", group: "Network", type: "tcp", host: "1.1.1.1", depends_on: "router", usual: 14 },
      { name: "NAS", group: "Home apps", type: "tcp", host: "192.168.1.10", port: 445, usual: 5 },
      { name: "Jellyfin", group: "Home apps", url: "http://192.168.1.10:8096/health", keyword: "Healthy", usual: 24 },
      { name: "Photos", group: "Home apps", url: "http://192.168.1.10:2283", usual: 48 },
      { name: "My website", group: "Internet", url: "https://example.com", keyword: "Example Domain", interval: 30, depends_on: "internet", usual: 96 },
      { name: "Nightly backup", group: "Jobs", type: "push", interval: DAY, grace: 3600, token: "made-up-token-for-the-demo", usual: 0 },
    ].map((m) => ({ ...basics, id: slug(m.name), ...m })),
    channels: [{ id: "my-phone", name: "My phone", type: "ntfy", url: "http://ntfy.lan/homelab", token: "", has_token: false }],
  };
  let tests = [];
  const lives = new Map();

  const speed = (usual) => Math.max(1, Math.round(usual * (0.8 + Math.random() * 0.5)));

  function past(m) {
    const usual = m.usual;
    const today = Math.floor(born / DAY);
    const perDay = Math.max(1, Math.round(DAY / Math.max(m.interval, 60)));
    const outages = [];
    const days = Array.from({ length: 90 }, (_, i) => {
      const day = today - 89 + i;
      const down = i < 89 && Math.random() < 0.04 ? Math.ceil(perDay * 0.02) : 0;
      if (down) {
        const start = day * DAY + 3600 * Math.floor(Math.random() * 20);
        outages.push({ start, end: start + down * Math.max(m.interval, 60), reason: m.type === "push" ? "no report for 25 h 0 min" : "timed out while connecting" });
      }
      return { day, up: perDay - down, down, ms: (perDay - down) * speed(usual) };
    });
    const samples = Array.from({ length: 60 }, (_, i) => ({ at: born - (60 - i) * m.interval, ms: speed(usual), ok: true }));
    return { health: "Up", since: outages.length ? outages.at(-1).end : born - 90 * DAY, samples, days, outages, reason: "", paused: false, muted_until: 0, due: born + m.interval };
  }

  for (const m of settings.monitors) {
    const life = past(m);
    if (m.id === "photos") {
      life.samples.splice(-9, 9, ...life.samples.slice(-9).map((s) => ({ ...s, ms: 0, ok: false })));
      goDown(life, "status 502", born - 9 * m.interval);
    }
    lives.set(m.id, life);
  }
  for (const m of settings.monitors) { lives.get(m.id).usual = m.usual; delete m.usual; }

  function goDown(life, reason, at) {
    Object.assign(life, { health: "Down", since: at, reason });
    life.outages.push({ start: at, end: 0, reason });
  }

  // Photos recovers soon after the page opens; then the NAS fails for a while, every two minutes.
  function fault(id, t) {
    const age = t - born;
    if (id === "photos" && age < 25) return "status 502";
    if (id === "nas" && age >= 60 && (age - 60) % 120 < 30) return "timed out while connecting";
    return "";
  }

  function check(id, life, t) {
    const reason = fault(id, t);
    const ok = !reason;
    const ms = ok ? speed(life.usual) : 0;
    life.samples = [...life.samples, { at: t, ms, ok }].slice(-60);
    const today = Math.floor(t / DAY);
    if (life.days.at(-1)?.day !== today) life.days = [...life.days, { day: today, up: 0, down: 0, ms: 0 }].slice(-90);
    const day = life.days.at(-1);
    if (ok) { day.up++; day.ms += ms; } else day.down++;
    if (ok && life.health !== "Up") {
      if (life.health === "Down") life.outages.at(-1).end = t;
      Object.assign(life, { health: "Up", since: t, reason: "" });
    } else if (!ok && life.health !== "Down") goDown(life, reason, t);
  }

  function status() {
    const t = now();
    const count = { up: 0, down: 0, waiting: 0, paused: 0 };
    const monitors = settings.monitors.map((m) => {
      const life = lives.get(m.id);
      if (!life.paused && t >= life.due) {
        check(m.id, life, t);
        life.due = t + m.interval;
      }
      count[life.paused ? "paused" : life.health.toLowerCase()]++;
      const up = life.days.reduce((n, d) => n + d.up, 0), all = life.days.reduce((n, d) => n + d.up + d.down, 0);
      return {
        id: m.id, name: m.name, group: m.group, kind: m.type,
        target: !settings.show_targets || m.type === "push" ? "" : m.type === "tcp" ? m.host + ":" + m.port : m.url,
        locked: false, paused: life.paused, muted_until: life.muted_until, depends_on: m.depends_on,
        health: life.health, since: life.since, interval_s: m.interval, last_ms: life.samples.at(-1)?.ms || 0, reason: life.reason,
        uptime: all ? Math.floor((up * 10000) / all) : null, samples: life.samples, days: life.days, outages: life.outages.slice(-20),
      };
    });
    tests = tests.map((x) => (x.at || t <= x.asked ? x : { ...x, at: t, fault: "this is a demo, so nothing was sent" }));
    return { title: settings.title || "My services", version: "@VERSION@", now: t, ...count, monitors, tests };
  }

  const view = () => ({ can_edit: true, why_not: "", settings, file_channels: [] });

  function named(items, what) {
    const ids = new Set();
    for (const x of items) {
      x.name = String(x.name || "").trim();
      if (!x.name) refused(422, "every " + what + " needs a name");
      x.id = x.id || slug(x.name);
      if (ids.has(x.id)) refused(422, "there are two of the " + what + " " + x.name);
      ids.add(x.id);
    }
    return items;
  }

  function change(asked) {
    if (asked.revision !== settings.revision) refused(409, "the settings were changed in another window; reload and try again");
    const next = structuredClone(asked);
    named(next.monitors, "service");
    for (const m of next.monitors) {
      if (m.type === "http" && !/^https?:\/\/[^/]/i.test(m.url)) refused(422, m.name + " needs an address that starts with http:// or https://");
      if (m.type === "tcp" && !m.host) refused(422, m.name + " needs a host");
    }
    named(next.channels, "channel");
    for (const c of next.channels) {
      c.has_token = Boolean(c.token || c.has_token);
      c.token = "";
    }
    Object.assign(settings, next, { revision: settings.revision + 1 });
    for (const m of settings.monitors) {
      if (lives.has(m.id)) continue;
      const t = now();
      lives.set(m.id, { health: "Waiting", since: t, samples: [], days: [], outages: [], reason: "", paused: false, muted_until: 0, due: t + 2, usual: 40 });
    }
    return view();
  }

  function answer(method, path, body) {
    if (path === "/api/status") return status();
    if (path === "/api/settings") return method === "PUT" ? change(body) : view();
    const [, , what, id, action, minutes] = path.split("/").map(decodeURIComponent);
    if (what === "channels" && action === "test") {
      tests = [...tests.filter((x) => x.channel !== id), { channel: id, asked: now(), at: 0, fault: "" }];
      return {};
    }
    const life = what === "monitors" && lives.get(id);
    if (!life) refused(404, "that monitor no longer exists");
    if (action === "pause") life.paused = true;
    if (action === "resume") { life.paused = false; life.due = 0; }
    if (action === "check") life.due = 0;
    if (action === "mute") life.muted_until = Number(minutes) ? now() + Number(minutes) * 60 : 0;
    return {};
  }

  const json = (code, value) => new Response(JSON.stringify(value), { status: code, headers: { "Content-Type": "application/json" } });

  function install(page) {
    const real = page.fetch.bind(page);
    page.fetch = async (path, options = {}) => {
      if (!String(path).startsWith("/api/")) return real(path, options);
      try {
        return json(200, answer(options.method || "GET", path, options.body && JSON.parse(options.body)));
      } catch (e) {
        return json(e.status || 500, { error: e.message });
      }
    };
    // The program's own pages, such as /metrics, don't exist here.
    page.document.addEventListener("click", (e) => {
      const link = e.target.closest?.("a[href^='/']");
      if (link) { e.preventDefault(); page.open(README, "_blank", "noopener"); }
    });
  }

  return { answer, install };
})();

if (typeof window !== "undefined") Demo.install(window);
if (typeof module === "object" && module.exports) module.exports = Demo;
