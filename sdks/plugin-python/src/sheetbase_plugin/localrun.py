"""Run every kind of plugin point on your own machine, from example inputs.

An example in ``plugin.json`` names a point, an item and the input Sheetbase
would give it::

    {"point": "checks", "id": "readings-present", "input": {"rows": [{"reading": 1.2}]},
     "expect": {"status": "pass"}}

Each point is run through the same ``host.py`` functions the app's Python runner
uses, and the answer is checked with the same rules Sheetbase applies
(``answers.py``). Nothing leaves your machine:

* a call to the app (``host_call``) is answered from the example's ``host``
  object, keyed by tool name (or ``tool:action`` for ``sheetbase.lab.act``);
* a connector, publisher or channel plans HTTPS requests; the example's
  ``responses`` stand in for what the service would answer, so the plugin's
  parsing runs too and the plan is checked against its declared hosts.
"""
import json
import os

from . import answers
from . import host as _python_host
from .package import read_folder
from .values import ValueProblem, check_values

SCREEN_POINTS = ("blocks", "panels", "columns", "row-actions")
UI_POINTS = ("pages", "settings-pages", "dashboard-widgets", "report-sections")
DECLARED_ONLY = ("table-cells", "field-types")
LEGACY = ("operations", "calculators")

# What a person types after ``try`` -> the point's name in plugin.json.
ALIASES = {
    "operation": "operations", "analysis": "analysis-kinds", "analysis-kind": "analysis-kinds",
    "block": "blocks", "panel": "panels", "table-cell": "table-cells", "cell": "table-cells",
    "column": "columns", "column-action": "columns", "row-action": "row-actions",
    "field-type": "field-types", "step": "pipeline-steps", "pipeline-step": "pipeline-steps",
    "calculator": "calculators", "check": "checks", "search": "search-providers",
    "search-provider": "search-providers", "connector": "connectors", "publisher": "publishers",
    "channel": "notification-channels", "notification-channel": "notification-channels",
    "importer": "importers", "exporter": "exporters", "preview": "previews",
    "sameness-key": "sameness-keys", "event-hook": "event-hooks", "record-hook": "record-hooks",
    "hook": "record-hooks", "instrument-parser": "instrument-parsers", "parser": "instrument-parsers",
    "label-format": "label-formats", "label": "label-formats", "barcode-format": "barcode-formats",
    "barcode": "barcode-formats", "storage-rule": "storage-rules", "page": "pages",
    "settings-page": "settings-pages", "dashboard-widget": "dashboard-widgets",
    "widget": "dashboard-widgets", "report-section": "report-sections",
    "record-action": "record-actions", "block-action": "block-actions", "slash-command": "slash-commands",
    "command": "slash-commands", "knowledge": "assistant-knowledge", "note": "assistant-knowledge",
}

MAX_ROUNDS = 20


class _Host:
    """``host.call_*`` runs the plugin's Python here, or posts to its address when it has one."""

    target = _python_host

    def __getattr__(self, name):
        return getattr(self.target, name)


host = _Host()


class Fail(Exception):
    """The example cannot run, with a message saying what to change."""


def point_name(word):
    return ALIASES.get(word, word)


def _manifest(files):
    return json.loads(files["plugin.json"])


def _declaration(manifest, point, ident):
    for entry in manifest.get("provides", {}).get(point, []):
        if entry["id"] == ident:
            return entry
    raise Fail(f"This plugin has no {point} item called {ident}.")


def _rows(value):
    """A DataFrame (or rows) as plain rows, with a missing value as None."""
    if hasattr(value, "to_dict"):
        return value.to_dict("records")
    return list(value)


# Calls into the app --------------------------------------------------------

def _fake_answer(request, fakes, problems):
    name = request["name"]
    action = (request.get("arguments") or {}).get("action")
    for key in (f"{name}:{action}" if action else None, name):
        if key and key in fakes:
            given = fakes[key]
            if isinstance(given, dict) and "error" in given and len(given) <= 2:
                return {"ok": False, "error": given["error"], "code": given.get("code")}
            return {"ok": True, "result": given}
    problems.append(
        f"The plugin called {name}{':' + action if action else ''}, and the example has no answer for it. "
        f"Add it under \"host\": {{\"{name}\": ...}}."
    )
    return {"ok": False, "error": f"No example answer for {name}.", "code": "no_example_answer"}


def _operation(entry, value, example, calls, problems):
    """Run an operation-shaped function, answering its host calls from the example."""
    fakes = example.get("host") or {}
    answered = []
    for _ in range(MAX_ROUNDS):
        sent = dict(value)
        if answered:
            sent["__host__"] = answered
        out = host.call_operation(entry, sent)
        if "__host_calls__" not in out:
            return out
        for request in out["__host_calls__"]:
            calls.append({"call": request["name"], "arguments": request.get("arguments") or {}})
            answered.append(_fake_answer(request, fakes, problems))
    raise Fail("The plugin keeps asking the app for more; stop after 20 rounds of host calls.")


def _declared_values(fields, value, what):
    try:
        return check_values(fields, value if value is not None else {}, what)
    except ValueProblem as error:
        raise Fail(str(error)) from None


def _file_input(input_, folder):
    """``{"file": "tests/x.csv"}`` reads the file from the plugin folder (it is never packed)."""
    out = dict(input_)
    if "file" in out:
        if folder is None:
            raise Fail("This example reads a file, which needs the plugin folder.")
        path = os.path.normpath(os.path.join(folder, out.pop("file")))
        if not path.startswith(os.path.normpath(folder)):
            raise Fail("An example file has to be inside the plugin folder.")
        out.setdefault("filename", os.path.basename(path))
        if out.get("encoding") == "base64":
            import base64

            with open(path, "rb") as handle:
                out["content"] = base64.b64encode(handle.read()).decode("ascii")
        else:
            with open(path, encoding="utf-8") as handle:
                out["content"] = handle.read()
    if "filename" not in out or "content" not in out:
        raise Fail("A file example needs input.filename and input.content (or input.file).")
    return out


# One function per point ----------------------------------------------------
# Each returns (result, problems). A Fail means the example itself is wrong.

def _run_operations(files, item, input_, ctx):
    given = _declared_values(item["inputs"], input_, "input")
    result = _operation(item["run"], given, ctx["example"], ctx["calls"], ctx["problems"])
    try:
        return check_values(item["outputs"], result, "answer"), []
    except ValueProblem as error:
        return result, [str(error)]


def _run_analysis(files, item, input_, ctx):
    rows = input_.get("rows")
    if not isinstance(rows, list):
        raise Fail("An analysis example needs input.rows: the dataset's rows.")
    out = _rows(host.call_analysis(item["run"], rows))
    declared = [c["name"] for c in item["result"]["columns"]]
    return out, answers.rows_answer(out, "The analysis") + answers.columns_present(out, declared, "The analysis")


def _run_screen(files, item, input_, ctx, point):
    from .ui import validate_screen

    if point in ("blocks", "panels"):
        if "screen" not in item:
            return _run_ui(files, item, input_, ctx, point)
        result = host.call_screen(item["screen"], input_)
        return result, validate_screen(result)
    if point == "columns":
        action = input_.get("action")
        if action:
            chosen = next((a for a in item.get("actions", []) if a["id"] == action), None)
            if chosen is None:
                raise Fail(f"The column {item['id']} has no action called {action}.")
            return host.call_action(chosen["run"], input_), []
        rows = input_.get("rows")
        if not isinstance(rows, list):
            raise Fail("A column example needs input.rows, or input.action for one of its actions.")
        out = host.call_column(item["run"], rows)
        problems = []
        if len(out["values"]) != len(rows):
            problems.append(f"the column gave {len(out['values'])} values for {len(rows)} rows")
        return out, problems
    rows = input_.get("rows")
    if not isinstance(rows, list):
        raise Fail("A row action example needs input.rows: the selected rows.")
    if item.get("selection") == "one" and len(rows) != 1:
        return None, ["this action is for exactly one row"]
    return host.call_action(item["run"], input_), []


def _run_place(files, item, input_, ctx, point):
    """A record button, block action or slash command: what the page hands it in, what it may answer."""
    record = input_.get("record")
    if not (isinstance(record, dict) and isinstance(record.get("id"), str) and isinstance(record.get("kind"), str)):
        raise Fail(f"A {point} example needs input.record: {{id, kind, identifier, title, status, ...}}.")
    if point == "record-actions" and item.get("kinds") and record["kind"] not in item["kinds"]:
        return None, [f"this action is for {', '.join(item['kinds'])}, not {record['kind']}"]
    if point == "block-actions":
        block = input_.get("block")
        if not (isinstance(block, dict) and isinstance(block.get("type"), str)):
            raise Fail("A block action example needs input.block: {id, type, payload}.")
        if item.get("blocks") and block["type"] not in item["blocks"]:
            return None, [f"this action is for {', '.join(item['blocks'])}, not {block['type']}"]
    out = host.call_action(item["run"], input_)
    return out, answers.place_answer(out, point)


def _run_knowledge(files, item, input_, ctx):
    """A note for the assistant runs nothing: show what it will be told."""
    ctx["notes"].append("The assistant reads this note; it never gives the assistant more it may do.")
    return {"text": item["text"], "kinds": item.get("kinds")}, []


def _run_step(files, item, input_, ctx):
    tables = input_.get("tables")
    if not isinstance(tables, dict):
        raise Fail("A pipeline step example needs input.tables: {table name: rows}.")
    wanted = [t["name"] for t in item["tables"]]
    missing = [t["name"] for t in item["tables"] if t.get("required") and t["name"] not in tables]
    if missing:
        raise Fail(f"input.tables is missing: {', '.join(missing)}")
    values = _declared_values(item["parameters"], input_.get("parameters"), "input")
    rows = _rows(host.call_step(item["run"], {k: v for k, v in tables.items() if k in wanted}, values))
    declared = [c["name"] for c in item["result"]["columns"]]
    return rows, answers.columns_present(rows, declared, "The step")


def _run_check(files, item, input_, ctx):
    rows = input_.get("rows")
    if not isinstance(rows, list):
        raise Fail("A check example needs input.rows: one object per row, keyed by the check's input names.")
    out = host.call_check(item["run"], rows)[0]
    return out, answers.check_answer(out)


def _run_search(files, item, input_, ctx):
    query, documents = input_.get("query"), input_.get("documents")
    if not isinstance(query, str) or not isinstance(documents, list):
        raise Fail("A search example needs input.query (text) and input.documents (a list of {id, type, title, text}).")
    kept = [d for d in documents if d.get("type") in item["types"]]
    sent = {"query": query, "documents": kept}
    if input_.get("stage"):
        sent["stage"] = input_["stage"]
    out = _operation(item["run"], sent, ctx["example"], ctx["calls"], ctx["problems"])
    return out, answers.search_answer(out, {d["id"] for d in kept})


def _responses(example, label):
    given = example.get("responses")
    if given is None:
        return None
    if not isinstance(given, list):
        raise Fail(f"{label}: responses is a list of {{url, status, text or json}}.")
    out = []
    for response in given:
        text = response.get("text")
        if text is None and "json" in response:
            text = json.dumps(response["json"])
        parsed = response.get("json")
        if parsed is None and text:
            try:
                parsed = json.loads(text)
            except ValueError:
                parsed = None
        out.append({"url": response.get("url", ""), "status": response.get("status", 200), "text": text or "", "json": parsed})
    return out


def _settings(item, input_):
    given = input_.get("settings") or {}
    for setting in item.get("settings", []):
        if setting.get("required") and not str(given.get(setting["name"], "")).strip():
            raise Fail(f"“{setting['label']}” is needed: set input.settings.{setting['name']}.")
    return {s["name"]: given[s["name"]] for s in item.get("settings", []) if s["name"] in given}


def _run_connector(files, item, input_, ctx):
    values = _declared_values(item["parameters"], input_.get("parameters"), "input")
    settings = _settings(item, input_)
    plan = _operation(item["run"], {"parameters": values, "settings": settings}, ctx["example"], ctx["calls"], ctx["problems"])
    problems = answers.request_plan(plan, item["hosts"], label="The connector's request plan")
    responses = _responses(ctx["example"], "connector")
    if problems or responses is None:
        if responses is None and not problems:
            ctx["notes"].append("Add \"responses\" to the example to run the plugin's parsing too.")
        return {"plan": plan}, problems
    rows = _rows(host.call_rows(item["parse"], {"responses": responses, "parameters": values}))
    return {"plan": plan, "rows": rows}, answers.rows_answer(rows, "The connector")


def _run_publisher(files, item, input_, ctx):
    rows = input_.get("rows")
    if not isinstance(rows, list):
        raise Fail("A publisher example needs input.rows: the rows being sent.")
    values = _declared_values(item["parameters"], input_.get("parameters"), "input")
    settings = _settings(item, input_)
    plan = _operation(
        item["run"], {"rows": rows, "name": input_.get("name", ""), "parameters": values, "settings": settings},
        ctx["example"], ctx["calls"], ctx["problems"],
    )
    problems = answers.request_plan(plan, item["hosts"], allow_body=True, label="The publisher's plan")
    responses = _responses(ctx["example"], "publisher")
    if problems or responses is None:
        if responses is None and not problems:
            ctx["notes"].append("Add \"responses\" to the example to run the plugin's reading of the answers too.")
        return {"plan": plan}, problems
    answer = _operation(item["parse"], {"responses": responses, "parameters": values}, ctx["example"], ctx["calls"], ctx["problems"])
    return {"plan": plan, "answer": answer}, answers.publish_answer(answer)


def _run_channel(files, item, input_, ctx):
    if not isinstance(input_.get("notification"), dict):
        raise Fail("A channel example needs input.notification: {event, title, body, link, at}.")
    settings = _settings(item, input_)
    destination = input_.get("destination", "")
    plan = _operation(
        item["run"], {"notification": input_["notification"], "destination": destination, "settings": settings},
        ctx["example"], ctx["calls"], ctx["problems"],
    )
    problems = answers.request_plan(plan, item["hosts"], allow_body=True, label="The channel's plan")
    responses = _responses(ctx["example"], "channel")
    if problems or responses is None or "parse" not in item:
        return {"plan": plan}, problems
    _operation(item["parse"], {"responses": responses, "destination": destination}, ctx["example"], ctx["calls"], ctx["problems"])
    return {"plan": plan, "delivered": True}, []


def _check_file(item, given):
    extension = "." + given["filename"].rsplit(".", 1)[-1].lower() if "." in given["filename"] else ""
    if extension not in item.get("extensions", []):
        raise Fail(f"This item reads {', '.join(item['extensions'])} files, not {extension or 'a file without an extension'}.")
    contains = item.get("contains")
    if contains and item.get("encoding", "text") == "text" and not any(t in given["content"] for t in contains):
        raise Fail("The file does not contain any of the texts this parser looks for (contains).")


def _run_file_rows(files, item, input_, ctx):
    given = _file_input({"encoding": item.get("encoding", "text"), **input_}, ctx["folder"])
    _check_file(item, given)
    rows = _rows(host.call_file_rows(item["run"], given))
    return rows, answers.rows_answer(rows, "The plugin")


def _run_preview(files, item, input_, ctx):
    given = _file_input({"encoding": item.get("encoding", "text"), **input_}, ctx["folder"])
    _check_file(item, given)
    out = host.call_file_value(item["run"], given)[0]
    return out, answers.preview_answer(out)


def _run_export(files, item, input_, ctx):
    rows = input_.get("rows")
    if not isinstance(rows, list):
        raise Fail("An exporter example needs input.rows.")
    values = _declared_values(item["parameters"], input_.get("parameters"), "input")
    out = host.call_export(item["run"], rows, values, item.get("encoding", "text"))[0]
    problems = [] if isinstance(out.get("content"), str) else ["The plugin did not give back a file."]
    return out, problems


def _run_sameness(files, item, input_, ctx):
    values = _declared_values(item["fields"], input_.get("values"), "input")
    out = _operation(item["run"], values, ctx["example"], ctx["calls"], ctx["problems"])
    return out, answers.sameness_answer(out)


def _reads_only(ctx):
    """A reaction reads with host_call; it changes things by answering with acts or store."""
    for call in ctx["calls"]:
        if call["call"] in ("sheetbase.store.set", "sheetbase.store.delete"):
            ctx["problems"].append(
                f"A reaction cannot call {call['call']}; keep data by answering with store (store.keep / store.forget)."
            )


def _run_event_hook(files, item, input_, ctx):
    event = input_.get("event")
    if not isinstance(event, dict) or "name" not in event:
        raise Fail("An event hook example needs input.event: {name, entityType, entityId, data}.")
    if event["name"] not in item["events"]:
        raise Fail(f"This reaction is set up for {', '.join(item['events'])}, not {event['name']}.")
    out = _operation(item["run"], {"event": event, "record": input_.get("record")}, ctx["example"], ctx["calls"], ctx["problems"])
    _reads_only(ctx)
    return out, answers.after_answer(out)


def _run_record_hook(files, item, input_, ctx):
    when = input_.get("when")
    if when not in item["when"]:
        raise Fail(f"input.when is {when!r}; this hook runs for {', '.join(item['when'])}.")
    if not isinstance(input_.get("record"), dict):
        raise Fail("A record hook example needs input.record: {id, kind, title, status, tags, properties, custom_fields}.")
    sent = {"previous": None, "changed": [], "changes": {}, **input_, "timing": item["timing"]}
    out = _operation(item["run"], sent, ctx["example"], ctx["calls"], ctx["problems"])
    _reads_only(ctx)
    check = answers.before_answer if item["timing"] == "before" else answers.after_answer
    return out, check(out)


def _run_label(files, item, input_, ctx):
    kind = input_.get("kind")
    if kind not in item["kinds"]:
        raise Fail(f"input.kind is {kind!r}; this layout is for {', '.join(item['kinds'])}.")
    if not isinstance(input_.get("record"), dict):
        raise Fail("A label example needs input.record (the fields) and input.template ({widthMm, heightMm}).")
    sent = {"kind": kind, "record": input_["record"], "template": input_.get("template") or {"widthMm": 50, "heightMm": 25}}
    out = _operation(item["run"], sent, ctx["example"], ctx["calls"], ctx["problems"])
    return out, answers.label_answer(out)


def _run_barcode(files, item, input_, ctx):
    if "text" in input_:
        if "parse" not in item:
            raise Fail("This barcode format does not read scanned codes (no parse).")
        out = _operation(item["parse"], {"text": str(input_["text"])[:2000]}, ctx["example"], ctx["calls"], ctx["problems"])
        return out, answers.scan_answer(out)
    if "value" not in input_:
        raise Fail("A barcode example needs input.value (to draw) or input.text (a scan to read).")
    out = _operation(item["run"], {"value": input_["value"]}, ctx["example"], ctx["calls"], ctx["problems"])
    return out, answers.barcode_answer(out, item["shape"])


def _run_storage(files, item, input_, ctx):
    if not isinstance(input_.get("sample"), dict) or not isinstance(input_.get("to"), dict):
        raise Fail("A storage rule example needs input.sample and input.to: {path, box, position, temperatureC, ...}.")
    sent = {"sample": input_["sample"], "to": input_["to"], "from": input_.get("from")}
    out = _operation(item["run"], sent, ctx["example"], ctx["calls"], ctx["problems"])
    return out, answers.storage_answer(out)


def _run_declared(files, item, input_, ctx, point):
    """Cells and field types are declared, not coded: show the look and check a value against it."""
    problems = []
    if point == "field-types":
        value = input_.get("value")
        base = item["base"]
        if value is not None:
            if base == "text":
                import re

                text = str(value)
                if "pattern" in item and not re.match(item["pattern"], text):
                    problems.append(item.get("patternMessage") or f"{text!r} does not match {item['pattern']}")
                if "minLength" in item and len(text) < item["minLength"]:
                    problems.append(f"shorter than {item['minLength']}")
                if "maxLength" in item and len(text) > item["maxLength"]:
                    problems.append(f"longer than {item['maxLength']}")
            else:
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    problems.append("a number is expected")
                else:
                    if "min" in item and value < item["min"]:
                        problems.append(f"below {item['min']}")
                    if "max" in item and value > item["max"]:
                        problems.append(f"above {item['max']}")
        return {"declaration": {k: v for k, v in item.items() if k in ("base", "display", "input")}, "value": value}, problems
    return {"declaration": {k: v for k, v in item.items() if k in ("appliesTo", "display", "render")}}, problems


def _run_ui(files, item, input_, ctx, point):
    """A page, settings page, widget or report section is a bundle: check it is there and loads the SDK."""
    entry = item.get("ui")
    source = files.get(entry or "")
    if source is None:
        raise Fail(f"{point} {item['id']} points at {entry}, which is not in the package.")
    problems = [] if source.strip() else [f"{entry} is empty"]
    ctx["notes"].append("The bundle runs in a sandboxed frame; see it with: sheetbase-plugin preview")
    return {"bundle": entry, "bytes": len(source.encode("utf-8"))}, problems


RUNNERS = {
    "operations": _run_operations,
    "calculators": _run_operations,
    "analysis-kinds": _run_analysis,
    "pipeline-steps": _run_step,
    "checks": _run_check,
    "search-providers": _run_search,
    "connectors": _run_connector,
    "publishers": _run_publisher,
    "notification-channels": _run_channel,
    "importers": _run_file_rows,
    "instrument-parsers": _run_file_rows,
    "previews": _run_preview,
    "exporters": _run_export,
    "sameness-keys": _run_sameness,
    "event-hooks": _run_event_hook,
    "record-hooks": _run_record_hook,
    "label-formats": _run_label,
    "barcode-formats": _run_barcode,
    "storage-rules": _run_storage,
    "assistant-knowledge": _run_knowledge,
}

PLACE_POINTS = ("record-actions", "block-actions", "slash-commands")


def all_points():
    """Every point a plugin may provide, in the order of the manifest checker."""
    from .package import PROVIDES

    return PROVIDES


def runs_locally(point):
    return point in RUNNERS or point in PLACE_POINTS or point in SCREEN_POINTS or point in DECLARED_ONLY or point in UI_POINTS


def normalise(example):
    """An example as (point, id, input). The older ``{operation, input, output}`` form is an operation."""
    if "operation" in example and "point" not in example:
        return "operations", example["operation"]
    return point_name(example.get("point", "")), example.get("id")


def _target(manifest, folder, remote):
    """Where a plugin's functions run: its address (a plugin with ``remote``), or this process."""
    if "remote" not in manifest:
        return _python_host
    if remote is not None:
        return remote
    from . import remote as wire

    secret = wire.find_secret(folder)
    if not secret:
        raise Fail(
            "This plugin runs at an address. Give the key the service was started with: "
            f"set {wire.SECRET_VARIABLE} (or --secret), or put it in .env in the plugin folder."
        )
    url = os.environ.get(wire.URL_VARIABLE) or manifest["remote"]["url"]

    return wire.RemoteHost(url, secret, manifest.get("id", "local"))


def run_example(files, example, folder=None, remote=None):
    """Run one example. Returns ``{label, point, id, result, problems, calls, notes, ok}``."""
    point, ident = normalise(example)
    label = f"{point} {ident}"
    out = {"label": label, "point": point, "id": ident, "result": None, "problems": [], "calls": [], "notes": []}
    manifest = _manifest(files)
    try:
        host.target = _target(manifest, folder, remote)
    except Fail as error:
        out["problems"].append(str(error))
        out["ok"] = False
        return out
    ctx = {"example": example, "calls": out["calls"], "problems": out["problems"], "notes": out["notes"], "folder": folder}
    try:
        if not runs_locally(point):
            raise Fail(f"“{point}” is not a plugin point Sheetbase has (see: sheetbase-plugin points).")
        if point == "operations" and "point" not in example:
            # The older form names an operation or a calculator: both are called the same way.
            declared = {e["id"] for e in manifest.get("provides", {}).get("calculators", [])}
            if ident in declared and ident not in {e["id"] for e in manifest.get("provides", {}).get("operations", [])}:
                point = out["point"] = "calculators"
        item = _declaration(manifest, point, ident)
        input_ = example.get("input") if example.get("input") is not None else {}
        if point in SCREEN_POINTS:
            host.install({k[len("python/"):]: v for k, v in files.items() if k.startswith("python/")})
            result, problems = _run_screen(files, item, input_, ctx, point)
        elif point in PLACE_POINTS:
            host.install({k[len("python/"):]: v for k, v in files.items() if k.startswith("python/")})
            result, problems = _run_place(files, item, input_, ctx, point)
        elif point in DECLARED_ONLY:
            result, problems = _run_declared(files, item, input_, ctx, point)
        elif point in UI_POINTS:
            result, problems = _run_ui(files, item, input_, ctx, point)
        else:
            host.install({k[len("python/"):]: v for k, v in files.items() if k.startswith("python/")})
            result, problems = RUNNERS[point](files, item, input_, ctx)
        out["result"] = result
        if example.get("expectProblems"):
            # A negative example: it passes when Sheetbase would refuse it.
            if not problems:
                problems = ["expected Sheetbase to refuse this, but it was accepted"]
            else:
                out["notes"].append("refused as expected: " + "; ".join(problems))
                problems = []
        out["problems"] += problems
        expect = example.get("expect", example.get("output"))
        legacy = "operation" in example and "point" not in example
        if expect is not None and not (result == expect if legacy else _contains(result, expect)):
            out["problems"].append(
                f"expected {json.dumps(expect, sort_keys=True, default=str)}, got {json.dumps(result, sort_keys=True, default=str)}"
            )
    except Fail as error:
        out["problems"].append(str(error))
    except Exception as error:  # the plugin's own refusal or crash
        from . import HostError, PluginError
        from .remote import RemoteError

        if isinstance(error, RemoteError):
            out["problems"].append(str(error))
            out["ok"] = False
            return out

        kind = "refused" if isinstance(error, PluginError) and not isinstance(error, HostError) else (
            "was refused by the app" if isinstance(error, HostError) else f"crashed ({type(error).__name__})"
        )
        if example.get("expectError") and isinstance(error, PluginError):
            out["result"] = {"refused": str(error)}
        else:
            out["problems"].append(f"The plugin {kind}: {error}")
    out["ok"] = not out["problems"]
    return out


def _contains(got, expect):
    """``expect`` is what must be in the answer: every key it names, recursively; lists compare whole."""
    if isinstance(expect, dict) and isinstance(got, dict):
        return all(k in got and _contains(got[k], v) for k, v in expect.items())
    return got == expect


def examples_of(manifest):
    return manifest.get("examples", []) or []


def run_all(files, folder=None, remote=None):
    return [run_example(files, example, folder, remote) for example in examples_of(_manifest(files))]


def coverage(files):
    """Declared items that no example runs: ``[(point, id)]``."""
    manifest = _manifest(files)
    ran = set()
    for e in examples_of(manifest):
        point, ident = normalise(e)
        ran.add((point, ident))
        if point == "operations":
            ran.add(("calculators", ident))
    missing = []
    for point, entries in manifest.get("provides", {}).items():
        for entry in entries:
            if (point, entry["id"]) not in ran:
                missing.append((point, entry["id"]))
    return missing


def load(folder):
    files = read_folder(folder)
    return files
