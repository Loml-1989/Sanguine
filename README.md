# Sanguine

An uptime monitor for your homelab and for services on the internet, written in [Blood](https://github.com/anomalyco/blood). It is one program with one settings file and one small history file: no database, no account, no telemetry.

<a href="https://loml-1989.github.io/Sanguine/trailer.html"><picture><source media="(prefers-reduced-motion: reduce)" srcset="docs/trailer.jpg"><img src="docs/trailer.webp" width="960" alt="Scenes from the trailer: a glossy drop of blood with a red cell for every service; one cell dries out and the words &quot;NAS is down&quot; appear; the drop splashes and the cell recovers"></picture></a>

**[Watch the trailer](https://loml-1989.github.io/Sanguine/trailer.html)** (37 seconds, with sound), which is [made in Blood too](trailer/source), or **[try the demo](https://loml-1989.github.io/Sanguine/)**, which shows the real dashboard with made-up services.

![The dashboard: a glossy drop of blood with eight red cells afloat on it, one of them pale and spiky, beside the words "NAS is down"](docs/dashboard.png)

The picture is a drop of blood that beats, and every service is a red cell afloat on it. One that goes down drains to the colour of bone, and the blood around it clots. When it comes back, it makes a splash. Tap a cell to open its history.

It is also there to play with: tap the drop to splash it, or hold it and pull. Calm mode, under Settings, turns it into a still picture.

## What it does

- Watches anything it can reach: apps at home, your website, an API or somebody else's service
- Checks **HTTP** and HTTPS addresses (status and keyword, following redirects), **TCP** ports, and **push** monitors for cron jobs and backups
- Forgives a set number of failures before it calls a service down, looking again after 10 seconds
- Knows the difference between "the site is down" and "my internet is down" (`depends_on`)
- Alerts through **ntfy** or a JSON **webhook**, both of which you can host yourself. An alert that can't be delivered is tried again for about a day, also after a restart, and never holds up the checks. Up to 1000 wait for each channel; beyond that its oldest are dropped, and the log says so
- Is set up **from the dashboard**: add, edit, pause and mute services, choose where alerts go and send a test, all without a restart or a settings file
- Finds a service by typing `/`, shows only what is down, sorts by speed or uptime, and lists recent outages
- Keeps 90 days of history. Outages, alerts and pauses are on disk within seconds; after a power cut, up to 5 minutes of response times may be missing
- Has a JSON API at `/api/status` and Prometheus metrics at `/metrics`

## Privacy

- It connects only to the services you list, where they redirect, the notification channels you add and your DNS resolver.
- A site on the internet sees what any visitor shows it: your public IP address, plus the name and version of sanguine. The checks send nothing else about you.
- A public site can't redirect a check to a private address in your home. The address is judged at the moment of connecting, so changing DNS answers don't help it. A check that starts at home and leaves can't be sent back in either.
- The dashboard loads nothing from other hosts, sets no cookies and remembers only your order and motion choices, in your own browser. Its typeface is built in. A strict Content-Security-Policy enforces the first part.
- Requests to the dashboard are not logged.
- It listens on `127.0.0.1` until you say otherwise.
- The dashboard hides the addresses it watches unless you choose to show them. An access token for alerts is never sent back to the browser, and it is kept only for the address you gave it for.

## Run it

### With Docker

```sh
cp deploy/docker.toml sanguine.toml
echo "SANGUINE_PASSWORD=$(openssl rand -base64 18)" > .env
docker compose up -d
```

Open <http://localhost:8420>. The user is `admin` and the password is in `.env`.

The container has a read-only file system, no capabilities and no root user.

### From source

You need Linux (x86-64 or arm64) or macOS on Apple Silicon, and Clang 16 or newer.

```sh
sh tools/install-blood.sh                  # Blood 0.0.26, into ~/.blood (Linux)
export PATH="$HOME/.blood/bin:$PATH"
tools/build-scene.sh                       # optional: the drop as WebAssembly
blood pkg fetch
blood build sanguine.main -o ./sanguine
./sanguine
```

Without `tools/build-scene.sh`, which needs Clang 19 and `wasm-ld`, the page runs a JavaScript translation of the same code.

Open <http://127.0.0.1:8420> and add your first service. No settings file is needed. For a CPU without AVX2, or a Raspberry Pi 4, set `BLOOD_CPU=generic` before building; Docker and release builds do so already. To run it as a service, see [deploy/sanguine.service](deploy/sanguine.service).

| Option | Meaning |
|---|---|
| `--config FILE` | The settings file, `sanguine.toml` by default |
| `--check` | Check the settings, from the file and the dashboard, and stop |
| `--healthcheck` | Ask the running program whether it works, for container health checks |

## Settings

There are two places for them, and you can use either or both.

- **The dashboard** keeps its services and alerts in `data/settings.json`. Download a backup under Settings. It holds the addresses of your push monitors, so keep it private. It doesn't hold access tokens for alerts, which you type in again after restoring it elsewhere.
- **`sanguine.toml`** is optional. It holds what the dashboard can't change: the address and port to listen on, the password and the data folder. Services and alerts may go there too, for example to keep them in Git. The dashboard shows those but can't edit them. [sanguine.example.toml](sanguine.example.toml) shows every setting, and a misspelt one is refused at startup.

The password must have at least 12 characters, because nothing slows down guessing. Put `password_env = "NAME"` or `token_env = "NAME"` to read a secret from the environment instead of the file.

### Who may change things

| | Look | Change |
|---|---|---|
| Listening on `127.0.0.1`, no password | Anyone on this machine | Anyone on this machine |
| Listening on the network, no password | Anyone on the network | Nobody |
| With a password | Whoever has it | Whoever has it |

Without a password, the dashboard answers only to `localhost` and to IP addresses, so that a website can't point its own name at it and read along. If you open it by a name, list that name: `hosts = ["status.lan"]`.

### Services on the internet

```toml
[[monitor]]
name = "Internet"
type = "tcp"
host = "1.1.1.1"
port = 443

[[monitor]]
name = "My website"
url = "https://example.com"
keyword = "Example Domain"
interval = 300
depends_on = "internet"
```

With `depends_on`, a site that fails is held back until the connection itself has been checked. If your internet is down you get one alert, not one per site. That alert needs a channel at home, such as your own ntfy server, because nothing on the internet can be reached then.

Sanguine sees the internet from your home. It can't tell whether a site is down for everybody or only for you.

### Push monitors

Add a service of the kind "Job" on the dashboard, which then shows the command to run, or use `type = "push"`. Call the address when the job succeeds. If no call comes within `interval` plus `grace` seconds, it's down, also if sanguine was restarted meanwhile. A token may hold letters, digits, `-` and `_`.

```sh
restic backup /srv && curl -fsS -X POST http://nas.lan:8420/api/push/TOKEN
```

### Webhooks

```json
{"title":"Service down","message":"NAS is down: timed out while connecting","monitor":"nas","status":"down","reason":"timed out while connecting","down_seconds":0,"at":1798574400}
```

## Limits to know about

- **Blood is pre-alpha.** Its makers say not to use its TLS and cryptography in production, because they are unaudited. HTTPS checks, HTTPS alerts and the password check rely on them. Keep the dashboard inside your network or behind a reverse proxy that handles TLS.
- **HTTPS checks need TLS 1.3 and a certificate the system trusts.** Most public sites have both. One that only offers TLS 1.2 would be reported as down, so watch it with a TCP check on port 443. For a self-signed service at home, do the same or add your CA to the system store.
- **HTTP checks use IPv4.** TCP checks also work with IPv6.
- Some public sites block automated visitors and answer 403 or 429 although they work. Set `status` to accept that code, or use a TCP check.
- A keyword can only be looked for in a page of up to 1 MiB. A longer page counts as down if you set one.
- There is no ICMP ping, because it needs extra privileges. Use a TCP check on a port that is open.
- A monitor can't report its own machine's failure. Run a second one elsewhere, or have this one watched.

## Working on it

```sh
blood test                     # the tests
blood check                    # types, ownership and services
tools/smoke.sh ./sanguine      # runs a build against local services
(cd scene && blood test)       # the drop's own tests
node --test "web_tests/*.test.js"  # the dashboard's tests
tools/scene.py                 # after changing scene/pulse.blood: translates it into web/pulse.js
tools/build-scene.sh           # and compiles it into src/pulse_wasm.blood
tools/embed.sh                 # after either, or changing web/: copies web/ into src/assets.blood
```

| File | What's in it |
|---|---|
| `src/state.blood` | Health, history, retries and alerts, as plain data with no clock or network |
| `src/config.blood` | Reads and checks the settings |
| `src/probe.blood`, `src/notify.blood` | The checks and the alerts |
| `src/dashboard.blood` | Pages, API and metrics, and who may use them |
| `src/registry.blood`, `src/main.blood` | Shared state, workers and startup |
| `scene/pulse.blood` | How the drop moves: 900 particles that crowd, cling, splash and clot. It has no access to files, network or clock |
| `web/scene.js` | Draws the drop with WebGL and passes on your finger |
| `demo/` | Builds the demo: the files of `web/` with a stand-in for the program. Every push to `main` publishes it |
| `trailer/` | The trailer, and the Blood program that draws it and plays its music |
| `web/` | The rest of the dashboard, in plain JavaScript without libraries |

To release, set the version in `package.blood` and `src/main.blood`, describe it in `CHANGELOG.md`, save a draft release for a tag such as `v0.2.0` on GitHub with the notes, then push that tag. GitHub Actions builds the archives and the container image and publishes the draft.

The liquid follows [Clavet, Beaudoin and Poulin (2005)](https://doi.org/10.1145/1073368.1073400). Letting Blood do the thinking and the graphics card do the drawing is an idea from [Blood Experiments](https://github.com/helioLJ/blood-experiments).

[MIT licensed](LICENSE). The typeface is Red Hat Display, under the [SIL Open Font License](web/OFL.txt).
