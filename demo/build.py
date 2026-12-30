#!/usr/bin/env python3
"""Builds the demo: the dashboard's own files with demo.js in place of the program.

    demo/build.py OUT [PULSE_WASM]

It works in any folder of a web server, such as GitHub Pages. Without PULSE_WASM, which
tools/build-scene.sh --wasm-out makes, the drop runs as JavaScript.
"""
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POLICY = (
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; font-src data:; "
    "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
)
BANNER = (
    '<p class="demo">A demo with made-up services: nothing is really checked. '
    '<a href="trailer.html">Watch the trailer</a> or <a href="https://github.com/Loml-1989/Sanguine">get Sanguine</a>.</p>'
)


def adapt(text, name, changes):
    for old, new in changes:
        if old not in text:
            sys.exit(f"demo: {name} no longer contains {old!r}; update demo/build.py")
        text = text.replace(old, new)
    return text


def main():
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    web, demo = ROOT / "web", ROOT / "demo"
    wasm = sys.argv[2] if len(sys.argv) == 3 else None

    def put(name, text):
        (out / name).write_text(text, encoding="utf-8")

    def read(path):
        return path.read_text(encoding="utf-8")

    put("index.html", adapt(read(web / "index.html"), "index.html", [
        ('<meta charset="utf-8">', f'<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="{POLICY}">'),
        ('<meta name="robots" content="noindex">\n', '<meta name="description" content="A demo of Sanguine, an uptime monitor for your homelab and the internet.">\n'),
        ("<title>Sanguine</title>", "<title>Sanguine demo</title>"),
        ('href="/icon.svg"', 'href="icon.svg"'),
        ('href="/style.css"', 'href="style.css"'),
        ('class="brand" href="/"', 'class="brand" href="./"'),
        ('<p id="summary" role="status"></p>\n', f'<p id="summary" role="status"></p>\n    {BANNER}\n'),
        (' The same information is at <a href="/api/status">/api/status</a>.', ""),
        ('<script src="/scene.js"', '<script src="demo.js" defer></script>\n<script src="scene.js"'),
        ('src="/app.js"', 'src="app.js"'),
    ]))
    scene = [('"/pulse.js"', '"pulse.js"')]
    # A page without the file would ask for it in vain.
    scene.append(('fetch("/pulse.wasm")', 'fetch("pulse.wasm")' if wasm else 'Promise.resolve(new Response(null, { status: 204 }))'))
    put("scene.js", adapt(read(web / "scene.js"), "scene.js", scene))
    put("app.js", adapt(read(web / "app.js"), "app.js", [
        ('"/icon.svg"', '"icon.svg"'),
        ("location.origin", '"http://nas.lan:8420"'),
    ]))
    put("style.css", read(web / "style.css") + read(demo / "demo.css"))
    version = re.search(r'VERSION: str = "([^"]+)"', read(ROOT / "src" / "main.blood"))
    if not version:
        sys.exit("demo: src/main.blood has no VERSION")
    put("demo.js", adapt(read(demo / "demo.js"), "demo.js", [("@VERSION@", version.group(1))]))
    for name in ("pulse.js", "icon.svg", "OFL.txt"):
        shutil.copyfile(web / name, out / name)
    # The trailer's page borrows the typeface, which is the first rule of the dashboard's styles.
    face = re.search(r"/\*[^*]*\*/\s*@font-face \{[^}]*\}", read(web / "style.css"))
    if not face:
        sys.exit("demo: web/style.css no longer starts with its typeface")
    put("trailer.html", read(demo / "trailer.html"))
    put("trailer.css", face.group(0) + read(demo / "trailer.css"))
    shutil.copyfile(ROOT / "docs" / "trailer.jpg", out / "trailer.jpg")
    shutil.copyfile(ROOT / "trailer" / "sanguine-trailer.mp4", out / "trailer.mp4")
    if wasm:
        shutil.copyfile(wasm, out / "pulse.wasm")


main()
