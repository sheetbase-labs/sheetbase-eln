"""Describe a screen in Python and let Sheetbase draw it.

A block, a panel or a row action can show a screen. You do not write any
page code: you return a description made from these parts, and Sheetbase draws
it with its own components, so it looks like the rest of the app, follows dark
mode and works on a phone::

    from sheetbase_plugin import ui

    def screen(payload):
        live = (payload["state"] or {}).get("live", 0)
        return ui.screen(
            ui.stack(
                ui.heading("Viability"),
                ui.form(
                    ui.number_input("live", "Live cells", value=live, required=True),
                    submit=ui.submit("Work it out", "work"),
                ),
                ui.bar(92, max=100, label="92 %", tone="success"),
            ),
            state={"live": live},
        )

``payload`` is ``{"context": ..., "state": ..., "event": ...}``. ``event`` is
``None`` the first time and ``{"action": "work", "values": {...}}`` after a
person presses a button or sends a form. Return ``ui.screen(...)`` with the new
``state`` to keep.

``validate_screen`` checks a result the way Sheetbase does before it draws it, so
``sheetbase-plugin`` can tell you about a problem before an upload does. The
same cases are run against the app's checker (``tests/screen_cases.json``).
"""
from __future__ import annotations

import json
import re
from typing import Any, Literal, Optional, Union, cast

from .types import ScreenResult

TONES = ("neutral", "success", "warning", "danger", "info")
Tone = Literal["neutral", "success", "warning", "danger", "info"]
Node = dict[str, Any]  # one drawn part: {"type": ..., ...}
# Technical bounds on a drawn screen, to keep a runaway loop from freezing the
# page; not limits on what a plugin may show. Same numbers as `SCREEN_LIMITS`
# in src/lib/extensions/screens.ts.
LIMITS = {
    "depth": 64,
    "nodes": 100_000,
    "text": 100_000,
    "label": 120,
    "table_rows": 100_000,
    "table_columns": 500,
    "sparkline": 100_000,
    "options": 10_000,
    "svg_bytes": 8 * 1024 * 1024,
    "state_bytes": 4 * 1024 * 1024,
}
_NAME = re.compile(r"^[a-z][a-z0-9_]{0,47}$")
_ACTION = re.compile(r"^[a-z][a-z0-9_-]{0,47}$")
_PATH = re.compile(r"^/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$")


# ---------------------------------------------------------------------------
# Builders. They only make dictionaries; leaving an argument out leaves the key out.
# ---------------------------------------------------------------------------

def _node(node_type: str, /, **fields: Any) -> Node:
    node = {"type": node_type}
    node.update({k: v for k, v in fields.items() if v is not None})
    return node


def screen(view: Node, state: Any = None, notice: Optional[dict[str, str]] = None) -> ScreenResult:
    """What a screen function returns: the view, the state to keep and an optional notice."""
    return cast(ScreenResult, {k: v for k, v in {"view": view, "state": state, "notice": notice}.items() if v is not None})


def notice(text: str, tone: Tone = "neutral") -> dict[str, str]:
    return {"tone": tone, "text": text}


def stack(*children: Node, direction: Optional[Literal["row", "column"]] = None, gap: Optional[int] = None) -> Node:
    return _node("stack", direction=direction, gap=gap, children=list(children))


def row(*children: Node, gap: Optional[int] = None) -> Node:
    return stack(*children, direction="row", gap=gap)


def heading(text: str, level: Optional[int] = None) -> Node:
    return _node("heading", text=text, level=level)


def text(text: str, tone: Optional[Tone] = None) -> Node:
    return _node("text", text=text, tone=tone)


def stat(label: str, value: Union[str, int, float], unit: Optional[str] = None, tone: Optional[Tone] = None) -> Node:
    return _node("stat", label=label, value=value, unit=unit, tone=tone)


def badge(text: str, tone: Optional[Tone] = None) -> Node:
    return _node("badge", text=text, tone=tone)


def bar(value: float, max: Optional[float] = None, label: Optional[str] = None, tone: Optional[Tone] = None) -> Node:
    return _node("bar", value=value, max=max, label=label, tone=tone)


def sparkline(values: list[float], tone: Optional[Tone] = None) -> Node:
    return _node("sparkline", values=list(values), tone=tone)


def table(columns: list[dict[str, str]], rows: list[dict[str, Any]]) -> Node:
    """``columns`` is ``[{"key": "name", "label": "Name"}]``; ``rows`` are dictionaries keyed the same."""
    return _node("table", columns=list(columns), rows=list(rows))


def svg(markup: str, title: str) -> Node:
    return _node("svg", svg=markup, title=title)


def input(name: str, label: str, kind: Optional[str] = None, options: Optional[list[dict[str, str]]] = None, value: Any = None, required: Optional[bool] = None, help: Optional[str] = None) -> Node:
    return _node("input", name=name, label=label, kind=kind, options=options, value=value, required=required, help=help)


def number_input(name: str, label: str, **kwargs: Any) -> Node:
    return input(name, label, kind="number", **kwargs)


def select(name: str, label: str, options: list[Any], **kwargs: Any) -> Node:
    """``options`` is a list of ``(value, label)`` pairs or ``{"value", "label"}`` dictionaries."""
    cleaned = [o if isinstance(o, dict) else {"value": o[0], "label": o[1]} for o in options]
    return input(name, label, kind="select", options=cleaned, **kwargs)


def checkbox(name: str, label: str, **kwargs: Any) -> Node:
    return input(name, label, kind="checkbox", **kwargs)


def button(label: str, action: str, variant: Optional[str] = None) -> Node:
    return _node("button", label=label, action=action, variant=variant)


def submit(label: str, action: str) -> dict[str, str]:
    return {"label": label, "action": action}


def form(*children: Node, submit: dict[str, str]) -> Node:
    return _node("form", children=list(children), submit=submit)


def link(text: str, to: str) -> Node:
    return _node("link", text=text, to=to)


def divider() -> Node:
    return _node("divider")


# ---------------------------------------------------------------------------
# The check. Mirrors src/lib/extensions/screens.ts.
# ---------------------------------------------------------------------------

class _Walk:
    def __init__(self):
        self.nodes = 0
        self.errors = []

    def fail(self, path, message):
        if len(self.errors) < 20:
            self.errors.append(f"{path}: {message}")
        return False


SVG_ELEMENTS = frozenset(['svg', 'g', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect', 'text', 'tspan', 'title', 'desc', 'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath'])
SVG_ATTRIBUTES = frozenset(['viewbox', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'points', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'transform', 'text-anchor', 'dominant-baseline', 'font-size', 'font-weight', 'font-family', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform', 'id', 'clip-path', 'preserveaspectratio', 'xmlns', 'role', 'aria-label'])
_SVG_TAG = re.compile(r"</?([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^<>]*?)?)\s*(/?)>|([^<]+)|<!--[\s\S]*?-->")
_SVG_ATTR = re.compile(r"""([a-zA-Z_:][a-zA-Z0-9_:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')""")


def svg_is_safe(source):
    """True when an svg uses only allowed elements and attributes (the app draws it only then)."""
    if not isinstance(source, str) or len(source.encode("utf-8")) > LIMITS["svg_bytes"]:
        return False
    if not re.match(r"^\s*<svg[\s>]", source, re.IGNORECASE):
        return False
    stack = []
    for match in _SVG_TAG.finditer(source):
        if match.group(4) is not None:
            continue
        if match.group(1) is None:
            continue
        name = match.group(1).lower()
        if name not in SVG_ELEMENTS:
            return False
        if match.group(0).startswith("</"):
            if not stack or stack.pop() != name:
                return False
            continue
        for attr in _SVG_ATTR.finditer(match.group(2) or ""):
            key = attr.group(1).lower()
            value = attr.group(2) if attr.group(2) is not None else (attr.group(3) or "")
            lower = value.lower()
            if (
                key.startswith("on")
                or key not in SVG_ATTRIBUTES
                or "javascript:" in lower
                or "data:" in lower
                or re.search(r"url\((?!\s*#)", value, re.IGNORECASE)
                or "<" in value
            ):
                return False
        if match.group(3) != "/":
            stack.append(name)
            if len(stack) > 24:
                return False
    return not stack



def _is_text(value, low, high):
    return isinstance(value, str) and low <= len(value) <= high


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) != float("inf")


def _only(walk, path, node, allowed):
    extra = next((k for k in node if k not in allowed), None)
    if extra is not None:
        return walk.fail(path, f"unknown setting {extra}")
    return True


def _children(walk, value, path, depth):
    if not isinstance(value, list) or len(value) > 60:
        return walk.fail(path, "children is a list of up to 60 parts")
    return all(_node_ok(walk, child, f"{path}[{i}]", depth + 1) for i, child in enumerate(value))


def _node_ok(walk, node, path, depth):
    walk.nodes += 1
    if walk.nodes > LIMITS["nodes"]:
        return walk.fail(path, f"a screen has at most {LIMITS['nodes']} parts")
    if depth > LIMITS["depth"]:
        return walk.fail(path, f"parts nest at most {LIMITS['depth']} deep")
    if not isinstance(node, dict) or not isinstance(node.get("type"), str):
        return walk.fail(path, "every part needs a type")
    kind = node["type"]
    at = f"{path}({kind})"
    tone_ok = lambda allowed=TONES: node.get("tone") is None or node.get("tone") in allowed  # noqa: E731
    if kind == "stack":
        if not _only(walk, at, node, ("type", "direction", "gap", "children")):
            return False
        if node.get("direction") not in (None, "column", "row") or node.get("gap") not in (None, "sm", "md", "lg"):
            return walk.fail(at, "direction is column or row, gap is sm, md or lg")
        return _children(walk, node.get("children"), at, depth)
    if kind == "heading":
        return (
            _only(walk, at, node, ("type", "text", "level"))
            and (_is_text(node.get("text"), 1, LIMITS["label"]) or walk.fail(at, "text must be 1-120 characters"))
            and (node.get("level") in (None, 1, 2, 3) or walk.fail(at, "level is 1, 2 or 3"))
        )
    if kind == "text":
        return (
            _only(walk, at, node, ("type", "text", "tone"))
            and (_is_text(node.get("text"), 0, LIMITS["text"]) or walk.fail(at, f"text must be 0-{LIMITS['text']} characters"))
            and (tone_ok(("muted", "success", "danger")) or walk.fail(at, "tone is muted, success or danger"))
        )
    if kind == "stat":
        value = node.get("value")
        return (
            _only(walk, at, node, ("type", "label", "value", "unit", "tone"))
            and (_is_text(node.get("label"), 1, LIMITS["label"]) or walk.fail(at, "label must be 1-120 characters"))
            and (_number(value) or _is_text(value, 0, 60) or walk.fail(at, "value is a number or up to 60 characters"))
            and (node.get("unit") is None or _is_text(node["unit"], 1, 20) or walk.fail(at, "unit must be 1-20 characters"))
            and (tone_ok() or walk.fail(at, "unknown tone"))
        )
    if kind == "badge":
        return (
            _only(walk, at, node, ("type", "text", "tone"))
            and (_is_text(node.get("text"), 1, 60) or walk.fail(at, "text must be 1-60 characters"))
            and (tone_ok() or walk.fail(at, "unknown tone"))
        )
    if kind == "bar":
        return (
            _only(walk, at, node, ("type", "value", "max", "label", "tone"))
            and (_number(node.get("value")) or walk.fail(at, "value is a number"))
            and (node.get("max") is None or (_number(node["max"]) and node["max"] > 0) or walk.fail(at, "max is a number above 0"))
            and (node.get("label") is None or _is_text(node["label"], 1, 60) or walk.fail(at, "label must be 1-60 characters"))
            and (tone_ok() or walk.fail(at, "unknown tone"))
        )
    if kind == "sparkline":
        values = node.get("values")
        return (
            _only(walk, at, node, ("type", "values", "tone"))
            and (
                (isinstance(values, list) and 2 <= len(values) <= LIMITS["sparkline"] and all(_number(v) for v in values))
                or walk.fail(at, f"values are 2-{LIMITS['sparkline']} numbers")
            )
            and (tone_ok() or walk.fail(at, "unknown tone"))
        )
    if kind == "table":
        if not _only(walk, at, node, ("type", "columns", "rows")):
            return False
        columns, rows = node.get("columns"), node.get("rows")
        if not isinstance(columns, list) or not 1 <= len(columns) <= LIMITS["table_columns"]:
            return walk.fail(at, f"a table has 1-{LIMITS['table_columns']} columns")
        keys = set()
        for column in columns:
            if (
                not isinstance(column, dict)
                or not isinstance(column.get("key"), str)
                or not _NAME.match(column["key"])
                or column["key"] in keys
                or not _is_text(column.get("label"), 1, 60)
                or column.get("align") not in (None, "start", "end")
                or any(k not in ("key", "label", "align") for k in column)
            ):
                return walk.fail(at, "columns need a unique key (a-z, 0-9, _), a label and an optional align")
            keys.add(column["key"])
        if not isinstance(rows, list) or len(rows) > LIMITS["table_rows"]:
            return walk.fail(at, f"a table has at most {LIMITS['table_rows']} rows")
        for entry in rows:
            if not isinstance(entry, dict):
                return walk.fail(at, "each row is an object")
            for key in keys:
                cell = entry.get(key)
                if cell is None or isinstance(cell, bool):
                    continue
                if not (_number(cell) or (isinstance(cell, str) and len(cell) <= 10_000)):
                    return walk.fail(at, "cells are text (up to 10000 characters), numbers, true/false or empty")
        return True
    if kind == "svg":
        return (
            _only(walk, at, node, ("type", "svg", "title"))
            and (
                (isinstance(node.get("svg"), str) and len(node["svg"].encode("utf-8")) <= LIMITS["svg_bytes"])
                or walk.fail(at, "svg is text up to 64 KiB")
            )
            and (svg_is_safe(node["svg"]) or walk.fail(at, "svg uses an element or attribute that is not allowed"))
            and (_is_text(node.get("title"), 1, LIMITS["label"]) or walk.fail(at, "title must be 1-120 characters"))
        )
    if kind == "input":
        if not _only(walk, at, node, ("type", "name", "label", "kind", "options", "value", "required", "help")):
            return False
        if not isinstance(node.get("name"), str) or not _NAME.match(node["name"]):
            return walk.fail(at, "name matches ^[a-z][a-z0-9_]{0,47}$")
        if not _is_text(node.get("label"), 1, LIMITS["label"]):
            return walk.fail(at, "label must be 1-120 characters")
        input_kind = node.get("kind", "text")
        if input_kind not in ("text", "number", "select", "checkbox", "date"):
            return walk.fail(at, "kind is text, number, select, checkbox or date")
        options = node.get("options")
        if input_kind == "select":
            if not (
                isinstance(options, list)
                and 1 <= len(options) <= LIMITS["options"]
                and all(
                    isinstance(o, dict)
                    and isinstance(o.get("value"), str)
                    and len(o["value"]) <= 100
                    and _is_text(o.get("label"), 1, 100)
                    for o in options
                )
            ):
                return walk.fail(at, f"a select needs 1-{LIMITS['options']} options of {{ value, label }}")
        elif options is not None:
            return walk.fail(at, "only a select has options")
        value = node.get("value")
        if value is not None and not (isinstance(value, (str, bool)) or _number(value)):
            return walk.fail(at, "value is text, a number or true/false")
        if node.get("required") is not None and not isinstance(node["required"], bool):
            return walk.fail(at, "required is true or false")
        if node.get("help") is not None and not _is_text(node["help"], 1, 300):
            return walk.fail(at, "help must be 1-300 characters")
        return True
    if kind == "button":
        return (
            _only(walk, at, node, ("type", "label", "action", "variant"))
            and (_is_text(node.get("label"), 1, 60) or walk.fail(at, "label must be 1-60 characters"))
            and (
                (isinstance(node.get("action"), str) and _ACTION.match(node["action"]))
                or walk.fail(at, "action matches ^[a-z][a-z0-9_-]{0,47}$")
            )
            and (node.get("variant") in (None, "primary", "secondary") or walk.fail(at, "variant is primary or secondary"))
        )
    if kind == "form":
        if not _only(walk, at, node, ("type", "children", "submit")):
            return False
        sub = node.get("submit")
        if not (
            isinstance(sub, dict)
            and _is_text(sub.get("label"), 1, 60)
            and isinstance(sub.get("action"), str)
            and _ACTION.match(sub["action"])
            and all(k in ("label", "action") for k in sub)
        ):
            return walk.fail(at, "submit needs a label and an action")
        return _children(walk, node.get("children"), at, depth)
    if kind == "link":
        to = node.get("to")
        return (
            _only(walk, at, node, ("type", "text", "to"))
            and (_is_text(node.get("text"), 1, 100) or walk.fail(at, "text must be 1-100 characters"))
            and (
                (isinstance(to, str) and len(to) <= 300 and not to.startswith("//") and _PATH.match(to))
                or walk.fail(at, "to is a path inside Sheetbase, such as /records/…, never a web address")
            )
        )
    if kind == "divider":
        return _only(walk, at, node, ("type",))
    return walk.fail(path, f"unknown part type {kind}")


def validate_screen(result):
    """Every problem with a screen function's answer, as a list of sentences."""
    walk = _Walk()
    if not isinstance(result, dict):
        return ["a screen returns an object"]
    for key in result:
        if key not in ("view", "state", "notice"):
            walk.errors.append(f"unknown key in a screen's answer: {key}")
    if walk.errors:
        return walk.errors
    _node_ok(walk, result.get("view"), "view", 1)
    note = result.get("notice")
    if note is not None and not (
        isinstance(note, dict)
        and note.get("tone") in TONES
        and _is_text(note.get("text"), 1, 300)
        and all(k in ("tone", "text") for k in note)
    ):
        walk.errors.append("notice needs a tone and text of up to 300 characters")
    if result.get("state") is not None:
        try:
            if len(json.dumps(result["state"]).encode("utf-8")) > LIMITS["state_bytes"]:
                walk.errors.append("state is data up to 64 KiB")
        except (TypeError, ValueError):
            walk.errors.append("state is data up to 64 KiB")
    return walk.errors
