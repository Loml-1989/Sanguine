#!/bin/sh
# Runs a built sanguine against two small local services and checks what it reports.
#   tools/smoke.sh ./sanguine
set -eu
bin=$(realpath "$1")
dir=$(mktemp -d)
# Three ports that nothing uses now.
set -- $(python3 -c '
import socket
s = [socket.create_server(("127.0.0.1", 0)) for _ in range(3)]
print(*(x.getsockname()[1] for x in s))')
port=$1 web=$2 dead=$3
pids=""
cleanup() { for p in $pids; do kill "$p" 2>/dev/null || :; done; rm -rf "$dir"; }
trap cleanup EXIT
fail() { echo "smoke: $*" >&2; cat "$dir/log" >&2; exit 1; }

mkdir "$dir/www"
mkdir "$dir/www/sub"
echo "all ready" > "$dir/www/index.html"
echo "moved here" > "$dir/www/sub/index.html"
python3 -m http.server "$web" --bind 127.0.0.1 --directory "$dir/www" >/dev/null 2>&1 &
pids="$pids $!"

cat > "$dir/sanguine.toml" <<EOF
[server]
port = $port
password_env = "SMOKE_PASSWORD"
[storage]
dir = "$dir/data"
[[monitor]]
name = "Web"
url = "http://127.0.0.1:$web/"
keyword = "ready"
interval = 5
[[monitor]]
name = "Moved"
url = "http://127.0.0.1:$web/sub"
keyword = "moved here"
interval = 5
[[monitor]]
name = "Port"
type = "tcp"
host = "127.0.0.1"
port = $web
interval = 5
[[monitor]]
name = "Dead"
type = "tcp"
host = "127.0.0.1"
port = $dead
interval = 5
retries = 0
[[monitor]]
name = "Job"
type = "push"
token = "0123456789abcdef"
EOF
export SMOKE_PASSWORD=smoke-test-password
"$bin" --config "$dir/sanguine.toml" --check || fail "--check refused a good file"
"$bin" --config "$dir/sanguine.toml" 2>"$dir/log" &
main=$!
pids="$pids $main"

at="http://127.0.0.1:$port"
i=0
until curl -fsS "$at/healthz" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -lt 50 ] || fail "it never answered"
  sleep 0.2
done
"$bin" --config "$dir/sanguine.toml" --healthcheck || fail "--healthcheck failed"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$at/api/status")" = 401 ] || fail "the API opened without a password"
curl -fsS -X POST "$at/api/push/0123456789abcdef" >/dev/null || fail "the push was refused"
curl -fsS -u admin:smoke-test-password "$at/" | grep -q 'src="/app.js"' || fail "no dashboard"

ok=""
for _ in $(seq 60); do
  if curl -fsS -u admin:smoke-test-password "$at/api/status" | python3 -c '
import json, sys
got = {m["id"]: m["health"] for m in json.load(sys.stdin)["monitors"]}
sys.exit(got != {"web": "Up", "moved": "Up", "port": "Up", "dead": "Down", "job": "Up"})'; then ok=1; break; fi
  sleep 0.5
done
[ -n "$ok" ] || fail "wrong states: $(curl -s -u admin:smoke-test-password "$at/metrics")"

code=$(curl -s -o /dev/null -w '%{http_code}' -u admin:smoke-test-password -X PUT -H 'Content-Type: application/json' "$at/api/settings" -d '{}')
[ "$code" = 403 ] || fail "settings could be changed without the header"
curl -fsS -u admin:smoke-test-password -X PUT -H 'X-Sanguine: 1' -H 'Content-Type: application/json' "$at/api/settings" \
  -d '{"version":1,"revision":0,"title":"Smoke","show_targets":false,"channels":[],"monitors":[{"name":"Added","url":"http://127.0.0.1:'"$web"'/"}]}' >/dev/null || fail "the settings were refused"
sleep 3
curl -fsS -u admin:smoke-test-password "$at/metrics" | grep -q '^sanguine_up{id="added",.*} 1$' || fail "the added monitor wasn't checked"
[ "$(python3 -c 'import os, sys; print(oct(os.stat(sys.argv[1]).st_mode & 0o777))' "$dir/data/settings.json")" = 0o600 ] || fail "others can read the settings"

kill -TERM "$main"
wait "$main" || fail "it did not stop cleanly"
python3 -c 'import json, sys; assert len(json.load(open(sys.argv[1]))["monitors"]) == 6' "$dir/data/state.json" || fail "the history was not saved"
echo "smoke: ok"
