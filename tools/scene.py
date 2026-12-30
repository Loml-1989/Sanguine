#!/usr/bin/env python3
"""Translates scene/pulse.blood into web/pulse.js, line by line, for pages without the WebAssembly.

    tools/scene.py          writes web/pulse.js
    tools/scene.py --check  fails when web/pulse.js is out of date

This is no Blood compiler. It knows the few forms that pulse.blood uses, and stops at any other.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE, RESULT = ROOT / "scene/pulse.blood", ROOT / "web/pulse.js"
MATHS = ("sin", "cos", "sqrt", "exp", "pow", "abs", "floor")
exports = {}


def expression(text):
    text = re.sub(r"\bstd\.f32\.(\w+)\(", lambda m: f"Math.{m[1]}(" if m[1] in MATHS else stop(m[0]), text)
    text = re.sub(r"\b(\w+(?:\[[^\[\]]*\])?)\.to_u(?:32|64)\(\)", r"Math.trunc(\1)", text)
    text = re.sub(r"\b(\w+(?:\[[^\[\]]*\])?)\.to_f32\(\)", r"\1", text)
    text = re.sub(r"\.len\(\)", ".length", text)
    text = re.sub(r"\bmut (\w+)", r"\1", text)
    text = text.replace("==", "===").replace("!=", "!==")
    text = re.sub(r"^if (.+?) \{ (.+) \} else \{ (.+) \}$", lambda m: f"{m[1]} ? {inner(m[2])} : {m[3]}", text)
    if re.search(r"\.to_|\bstd\.|\bas\b", text):
        stop(text)
    return text


def inner(text):
    m = re.match(r"^if (.+?) \{ (.+?) \} else \{ (.+) \}$", text)
    return f"({m[1]} ? {m[2]} : {m[3]})" if m else text


def stop(what):
    sys.exit(f"scene.py: cannot translate: {what.strip()}")


def statement(text, last):
    if m := re.match(r"^let (\w+): [^=]+ = \[(.+); (\d+)\]$", text):
        return f"let {m[1]} = new Array({m[3]}).fill({m[2]});"
    if m := re.match(r"^let (\w+): \w+ = (.+)$", text):
        return f"let {m[1]} = {expression(m[2])};"
    if m := re.match(r"^for (\w+) in (.+?)\.\.(.+?) \{(.*)$", text):
        head = f"for (let {m[1]} = {expression(m[2])}, end = {expression(m[3])}; {m[1]} < end; {m[1]}++) {{"
        return head + body(m[4])
    if m := re.match(r"^if ([^{]+) \{(.*)$", text):
        if last and "else" in m[2]:
            return f"return {expression(text)};"
        return f"if ({expression(m[1])}) {{" + body(m[2])
    if text in ("}", "} else {"):
        return text
    if m := re.match(r"^return( .+)?$", text):
        return f"return{expression(m[1] or '')};"
    if text == "continue":
        return "continue;"
    if m := re.match(r"^(\w+(?:\[[^\]]+\])?) ([-+*]?=) (.+)$", text):
        return f"{m[1]} {m[2]} {expression(m[3])};"
    if last:
        return f"return {expression(text)};"
    if re.match(r"^\w+\(.*\)$", text):
        return expression(text) + ";"
    stop(text)


def body(rest):
    rest = rest.strip()
    if not rest:
        return ""
    if not rest.endswith("}"):
        stop(rest)
    return f" {statement(rest[:-1].strip(), False)} }}"


def translate(source):
    out, exported = [], None
    lines = source.split("\n")
    for number, line in enumerate(lines):
        text, pad = line.strip(), line[: len(line) - len(line.lstrip())]
        text = re.sub(r"\s+// .*$", "", text) if not text.startswith("//") else text
        following = next((n for n in lines[number + 1 :] if n.strip()), "")
        if text == "" or text.startswith("//") or text.startswith("namespace"):
            continue
        if m := re.match(r'^@export\("(\w+)"\)$', text):
            exported = m[1]
        elif m := re.match(r"^(?:pub )?const (\w+): \w+ = (.+)$", text):
            out.append(f"const {m[1]} = {m[2]};")
        elif m := re.match(r"^(?:pub )?fn (\w+)\((.*?)\)(?: -> \w+)? \{(.*)$", text):
            names = [re.sub(r"^mut ", "", a).split(":")[0].strip() for a in m[2].split(", ") if a]
            if exported:
                exports[exported], exported = m[1], None
            tail = m[3].strip()
            out.append(f"function {m[1]}({', '.join(names)}) {{" + (f" {statement(tail[:-1].strip(), True)} }}" if tail else ""))
        else:
            out.append(pad + statement(text, following == "}"))
    return "\n".join(out)


code = translate(SOURCE.read_text())
exports.pop("pulse_root", None)
names = ", ".join(f"{name}: {inside}" for name, inside in exports.items())
result = f"""// Translated from scene/pulse.blood by tools/scene.py. Edit that, not this.
"use strict";
const Pulse = (() => {{
{code}
return {{ {names} }};
}})();
"""
if sys.argv[1:] == ["--check"]:
    if not RESULT.exists() or RESULT.read_text() != result:
        sys.exit("scene.py: web/pulse.js is out of date; run tools/scene.py")
else:
    RESULT.write_text(result)
