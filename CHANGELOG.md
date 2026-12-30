# Changelog

## [Unreleased]

### Added

- Trailer, drawn and scored by a Blood program in `trailer/source`, with its own page beside the demo.

## [0.2.0]

### Added

- HTTP/HTTPS, TCP, and push monitors with `depends_on` alert suppression and retry grace.
- Dashboard UI with WebGL/WebAssembly or JavaScript blood-drop scene, search, sorting, filtering, and settings backup/restore.
- Self-hosted ntfy and JSON webhook notifications with a persistent retry outbox.
- JSON status API (`/api/status`), Prometheus metrics (`/metrics`), health endpoint (`/healthz`), `--check`, and `--healthcheck`.
- Container image (`Dockerfile`), Docker Compose setup (`compose.yaml`), and systemd service unit (`deploy/sanguine.service`).
- Demo with made-up services on GitHub Pages.
- GitHub Actions CI, tagged release workflow, and issue templates.
