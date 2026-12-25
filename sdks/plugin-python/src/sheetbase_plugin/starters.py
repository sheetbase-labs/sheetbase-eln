"""Starting points for every kind of plugin: ``sheetbase-plugin init --kind block my-plugin``.

Each starter is a small plugin that does one real thing for its kind and
passes ``sheetbase-plugin validate`` as it is. Read the code, change what it does,
keep the shape. The kinds are the places in the app that take a plugin, listed
in ``docs/api/plugin-reference.md``.
"""
import json
import os
import re

# What a person types for --kind, mapped to the place in plugin.json.
ALIASES = {
    "operation": "operations",
    "analysis": "analysis-kinds",
    "step": "pipeline-steps",
    "pipeline-step": "pipeline-steps",
    "calculator": "calculators",
    "check": "checks",
    "search": "search-providers",
    "connector": "connectors",
    "publisher": "publishers",
    "channel": "notification-channels",
    "notification-channel": "notification-channels",
    "importer": "importers",
    "exporter": "exporters",
    "preview": "previews",
    "sameness": "sameness-keys",
    "event": "event-hooks",
    "event-hook": "event-hooks",
    "hook": "record-hooks",
    "record-hook": "record-hooks",
    "parser": "instrument-parsers",
    "instrument-parser": "instrument-parsers",
    "label": "label-formats",
    "barcode": "barcode-formats",
    "storage": "storage-rules",
    "storage-rule": "storage-rules",
    "block": "blocks",
    "panel": "panels",
    "cell": "table-cells",
    "table-cell": "table-cells",
    "column": "columns",
    "row-action": "row-actions",
    "field-type": "field-types",
    "page": "pages",
    "settings-page": "settings-pages",
    "widget": "dashboard-widgets",
    "dashboard-widget": "dashboard-widgets",
    "report": "report-sections",
    "report-section": "report-sections",
    "record-action": "record-actions",
    "record-button": "record-actions",
    "block-action": "block-actions",
    "slash-command": "slash-commands",
    "command": "slash-commands",
    "assistant-note": "assistant-knowledge",
    "knowledge": "assistant-knowledge",
    "note": "assistant-knowledge",
}

POINTS = (
    "operations",
    "analysis-kinds",
    "pipeline-steps",
    "calculators",
    "checks",
    "search-providers",
    "connectors",
    "publishers",
    "notification-channels",
    "importers",
    "exporters",
    "previews",
    "sameness-keys",
    "event-hooks",
    "record-hooks",
    "instrument-parsers",
    "label-formats",
    "barcode-formats",
    "storage-rules",
    "blocks",
    "panels",
    "table-cells",
    "columns",
    "row-actions",
    "field-types",
    "pages",
    "settings-pages",
    "dashboard-widgets",
    "report-sections",
    "record-actions",
    "block-actions",
    "slash-commands",
    "assistant-knowledge",
)

STARTER_NOTE = "This is a starter: change what it does, keep the shape."


def resolve_kind(kind):
    """The plugin.json point a --kind names, or None."""
    name = (kind or "operation").strip().lower()
    name = ALIASES.get(name, name)
    return name if name in POINTS else None


def kind_names():
    """Every --kind a person can type, grouped by the point it makes."""
    out = {}
    for alias, point in ALIASES.items():
        out.setdefault(point, []).append(alias)
    return {point: sorted(set(out.get(point, []) + [point])) for point in POINTS}


def slug_of(folder):
    """A plugin key from a folder name: lower case, letters, digits and dashes, starting with a letter."""
    base = os.path.basename(os.path.abspath(folder))
    slug = re.sub(r"[^a-z0-9]+", "-", base.lower()).strip("-")
    if not slug or not slug[0].isalpha():
        slug = "plugin-" + slug if slug else "my-plugin"
    return slug[:48].rstrip("-")


def title_of(slug):
    return " ".join(word.capitalize() for word in slug.split("-"))


# ---------------------------------------------------------------------------
# The starters. Each returns (entry, python files, extras) for one point:
#   entry   the declaration that goes under provides.<point>
#   python  {"module.py": source} that go in python/
#   extras  more plugin.json keys (examples, permissions) and any other files
# ---------------------------------------------------------------------------


def _field(name, kind, required=True, label=None, **more):
    out = {"name": name, "type": kind, "required": required}
    if label:
        out["label"] = label
    out.update(more)
    return out


def _operations(title):
    entry = {
        "id": "greet",
        "title": "Greet someone",
        "description": "Greets a person by name. Say here what it does and when to use it: the assistant reads this to decide.",
        "access": "read",
        "inputs": [_field("name", "text")],
        "outputs": [_field("greeting", "text")],
        "run": "ops:greet",
    }
    code = '''from sheetbase_plugin import PluginError


def greet(input):
    """An operation gets its declared inputs as a dictionary and answers with its outputs."""
    name = input["name"].strip()
    if not name:
        raise PluginError("Give a name to greet.")  # shown to the person as written
    return {"greeting": f"Hello, {name}!"}
'''
    extras = {"examples": [{"operation": "greet", "input": {"name": "Ada"}, "output": {"greeting": "Hello, Ada!"}}]}
    return entry, {"ops.py": code}, extras


def _calculators(title):
    entry = {
        "id": "stock-volume",
        "title": "Stock volume",
        "description": "Works out how much stock to add to reach a concentration in a final volume.",
        "inputs": [
            _field("stock", "number", label="Stock concentration"),
            _field("target", "number", label="Target concentration"),
            _field("volume", "number", label="Final volume", unit="µL"),
        ],
        "outputs": [_field("stock_volume", "number", label="Stock to add", unit="µL")],
        "run": "calc:stock_volume",
    }
    code = '''from sheetbase_plugin import PluginError


def stock_volume(input):
    """A calculator is an operation that only reads: it shows as a form on the bench calculator."""
    if input["stock"] <= 0:
        raise PluginError("The stock concentration must be above zero.")
    if input["target"] > input["stock"]:
        raise PluginError("The target is stronger than the stock.")
    return {"stock_volume": round(input["target"] * input["volume"] / input["stock"], 3)}
'''
    extras = {"examples": [{"operation": "stock-volume", "input": {"stock": 10, "target": 1, "volume": 50}, "output": {"stock_volume": 5.0}}]}
    return entry, {"calc.py": code}, extras


def _analysis(title):
    entry = {
        "id": "summary",
        "title": "Summary statistics",
        "description": "The count, mean and range of a column of numbers.",
        "inputs": [{"name": "value", "label": "Values", "type": "number", "required": True}],
        "result": {"columns": [{"name": "statistic", "type": "text"}, {"name": "value", "type": "number"}]},
        "run": "analysis:summarise",
    }
    code = '''def summarise(data):
    """An analysis gets the dataset as a pandas DataFrame (a column per declared input) and answers with rows."""
    values = data["value"].dropna()
    if values.empty:
        return []
    return [
        {"statistic": "count", "value": int(values.count())},
        {"statistic": "mean", "value": round(float(values.mean()), 4)},
        {"statistic": "min", "value": float(values.min())},
        {"statistic": "max", "value": float(values.max())},
    ]
'''
    return entry, {"analysis.py": code}, {}


def _pipeline_steps(title):
    entry = {
        "id": "scale",
        "title": "Scale a reading",
        "description": "Multiplies the value of every row by a factor.",
        "tables": [{"name": "readings", "label": "Readings", "required": True}],
        "parameters": [_field("factor", "number", required=False, label="Factor")],
        "result": {"columns": [{"name": "label", "type": "text"}, {"name": "scaled", "type": "number"}]},
        "run": "steps:scale",
    }
    code = '''from sheetbase_plugin import PluginError


def scale(tables, settings):
    """A step gets each input table as a pandas DataFrame and its settings, and returns one DataFrame."""
    data = tables["readings"]
    for column in ("label", "value"):
        if column not in data.columns:
            raise PluginError(f"The table needs a column called {column}.")
    factor = float(settings.get("factor") or 1)
    return data[["label"]].assign(scaled=data["value"] * factor)
'''
    return entry, {"steps.py": code}, {}


def _checks(title):
    entry = {
        "id": "values-present",
        "title": "Values are present",
        "description": "Fails when a value is missing, so a table with gaps cannot open a gate.",
        "inputs": [{"name": "value", "label": "Values", "type": "number", "required": True}],
        "run": "checks:values_present",
    }
    code = '''def values_present(table):
    """A check gets the bound columns as a DataFrame and answers pass, warn or fail."""
    missing = int(table["value"].isna().sum())
    if missing:
        return {"status": "fail", "message": f"{missing} missing"}
    return {"status": "pass", "message": f"{len(table)} values, all present"}
'''
    return entry, {"checks.py": code}, {}


def _search(title):
    entry = {
        "id": "title-words",
        "title": "Words in the title",
        "description": "Finds records whose title has every word typed, in any order.",
        "types": ["record"],
        "run": "finders:title_words",
    }
    code = '''def title_words(input):
    """A search gets the words typed and the records the person may see; it answers with hits."""
    words = [word for word in input["query"].lower().split() if word]
    if not words:
        return {"hits": []}
    hits = []
    for document in input["documents"]:
        title = (document.get("title") or "").lower()
        if all(word in title for word in words):
            hits.append({"id": document["id"], "score": 1.0, "snippet": "Every word is in the title"})
    return {"hits": hits[:100]}
'''
    return entry, {"finders.py": code}, {}


def _connectors(title):
    entry = {
        "id": "lookup",
        "title": "Look something up",
        "description": "Pulls a row of data from a web service by name. Change the address and the rows it returns.",
        "hosts": ["api.example.org"],
        "settings": [],
        "parameters": [_field("name", "text", label="Name to look up")],
        "run": "pull:plan",
        "parse": "pull:parse",
    }
    code = '''from urllib.parse import quote

from sheetbase_plugin import PluginError


def plan(input):
    """A connector never touches the network. It says which addresses to call; Sheetbase calls them."""
    name = str(input["parameters"]["name"]).strip()
    if not name:
        raise PluginError("Give a name to look up.")
    return {"requests": [{"url": "https://api.example.org/things/" + quote(name)}]}


def parse(input):
    """Then it turns what came back into rows."""
    answer = input["responses"][0]
    if answer["status"] == 404:
        raise PluginError("That service does not know that name.")
    return [{"name": (answer["json"] or {}).get("name"), "value": (answer["json"] or {}).get("value")}]
'''
    return entry, {"pull.py": code}, {}


def _publishers(title):
    entry = {
        "id": "send",
        "title": "Send to another system",
        "description": "Sends the rows of a dataset to another system as a new batch.",
        "hosts": ["api.example.org"],
        "settings": [{"name": "token", "label": "API token", "secret": True, "required": True}],
        "parameters": [_field("project", "text", label="Project code")],
        "run": "send:plan",
        "parse": "send:read",
    }
    code = '''from sheetbase_plugin import PluginError


def plan(input):
    """A publisher says which requests to make. Sheetbase makes them, only to the hosts declared."""
    if not input["rows"]:
        raise PluginError("There are no rows to send.")
    project = str(input["parameters"]["project"]).strip()
    return {
        "requests": [
            {
                "method": "POST",
                "url": f"https://api.example.org/projects/{project}/batches",
                "headers": {"Authorization": f"Bearer {input['settings']['token']}"},
                "json": {"name": input["name"] or "Sheetbase export", "results": input["rows"]},
            }
        ]
    }


def read(input):
    """Then it reads the answer and says what happened, in words a scientist reads."""
    answer = input["responses"][0]
    if answer["status"] == 401:
        raise PluginError("The other system did not accept the API token.")
    if answer["status"] >= 300:
        raise PluginError(f"The other system answered {answer['status']}.")
    return {"message": "Sent the rows.", "link": (answer["json"] or {}).get("url")}
'''
    return entry, {"send.py": code}, {}


def _channels(title):
    entry = {
        "id": "chat",
        "title": "Chat message",
        "description": "Sends your notifications as a chat message.",
        "hosts": ["api.example.org"],
        "settings": [{"name": "token", "label": "Bot token", "secret": True, "required": True}],
        "destination": {"label": "Chat user ID", "hint": "U01ABCDEF"},
        "run": "chat:plan",
        "parse": "chat:check",
    }
    code = '''from sheetbase_plugin import PluginError


def plan(input):
    """A channel turns one notification into the request that delivers it."""
    note = input["notification"]
    return {
        "requests": [
            {
                "method": "POST",
                "url": "https://api.example.org/messages",
                "headers": {"Authorization": f"Bearer {input['settings']['token']}"},
                "json": {"to": input["destination"], "text": f"{note['title']}\\n{note['body']}"},
            }
        ]
    }


def check(input):
    """Some services answer 200 even when they refuse; read the answer and raise if it did."""
    body = input["responses"][0]["json"] or {}
    if body.get("ok") is False:
        raise PluginError(f"The service said: {body.get('error', 'no reason given')}.")
'''
    return entry, {"chat.py": code}, {}


def _importers(title):
    entry = {
        "id": "pairs",
        "title": "Key=value file",
        "description": "Reads a file of key=value lines into a table with a key and a value column.",
        "extensions": [".kv"],
        "encoding": "text",
        "run": "files:read_rows",
    }
    code = '''from sheetbase_plugin import PluginError


def read_rows(content, filename):
    """An importer gets the file's text and its name and answers with rows."""
    rows = []
    for line in content.splitlines():
        key, sep, value = line.partition("=")
        if sep:
            rows.append({"key": key.strip(), "value": value.strip()})
    if not rows:
        raise PluginError("No key=value lines were found in the file.")
    return rows
'''
    return entry, {"files.py": code}, {}


def _exporters(title):
    entry = {
        "id": "pairs",
        "title": "Key=value file",
        "description": "Writes rows that have a key and a value column as key=value lines.",
        "extension": ".kv",
        "mime": "text/plain",
        "encoding": "text",
        "parameters": [_field("separator", "text", required=False, label="Separator")],
        "run": "files:write_file",
    }
    code = '''def write_file(rows, options):
    """An exporter gets the rows and its options and answers with the file's text."""
    separator = options.get("separator") or "="
    return "\\n".join(f"{row['key']}{separator}{row['value']}" for row in rows) + "\\n"
'''
    return entry, {"files.py": code}, {}


def _previews(title):
    entry = {
        "id": "pairs",
        "title": "Key=value table",
        "description": "Shows the lines of a key=value file as a table.",
        "extensions": [".kv"],
        "encoding": "text",
        "run": "files:preview",
    }
    code = '''def preview(content, filename):
    """A preview answers with a table ({kind: "table", columns, rows}) or text ({kind: "text", text})."""
    rows = []
    for line in content.splitlines():
        key, sep, value = line.partition("=")
        if sep:
            rows.append({"key": key.strip(), "value": value.strip()})
    return {"kind": "table", "columns": ["key", "value"], "rows": rows[:200]}
'''
    return entry, {"files.py": code}, {}


def _sameness(title):
    entry = {
        "id": "name",
        "title": "Same name, ignoring case and spaces",
        "description": "Two entries are the same thing when their names match once case, spaces and dashes are ignored.",
        "fields": [_field("name", "text", label="Name")],
        "run": "same:name_key",
    }
    code = '''import re

from sheetbase_plugin import PluginError


def name_key(values):
    """A same-thing rule answers with a key: equal keys mean the same thing."""
    key = re.sub(r"[^a-z0-9]", "", str(values["name"]).lower())
    if not key:
        raise PluginError("The name has no letters or digits.")
    return {"key": key}
'''
    return entry, {"same.py": code}, {}


def _event_hooks(title):
    entry = {
        "id": "remind",
        "title": "Remind me when a sample is released",
        "description": "Leaves a note in the Inbox of the person who released a sample.",
        "events": ["sample.released"],
        "run": "reactions:remind",
    }
    code = '''from sheetbase_plugin import store


def remind(input):
    """An event reaction answers with notes for the Inbox, a summary, flags, sign-offs or changes.

    It can also keep data in the plugin's own store (answer ``store``) and ask
    Sheetbase to make a change as the person who set it off (answer ``acts``).
    A change goes through the workspace's agent permissions: it may run now,
    wait for that person's approval, or be refused. For example:

        return {"acts": [store.act("log-release", "create_record_link", p_from=..., p_to=...)]}

    It can read, not change, with host_call: ``store.get("seen", 0)`` reads this
    plugin's store. Give each act its own key so a retry never repeats it.
    """
    return {
        "notes": [
            {"title": "A sample was released", "body": "Add it to the freezer log if it left cold storage."}
        ],
        "store": [store.keep("last-event", {"event": input["event"]["name"]})],
    }
'''
    return entry, {"reactions.py": code}, {}


def _record_hooks(title):
    entry = {
        "id": "title-check",
        "title": "Experiments need a clear title",
        "description": "Refuses an experiment whose title is too short and warns when it has no protocol note.",
        "when": ["created", "edited"],
        "timing": "before",
        "kinds": ["experiment"],
        "run": "rules:check_experiment",
    }
    code = '''def check_experiment(input):
    """A hook that runs before a save is shown the record as it will be.

    It answers with refuse (stop the save, with these words), warn (let it through,
    with these words) and set (fields to fill in). Nothing else is accepted.
    """
    record = input["record"]
    if len((record.get("title") or "").strip()) < 5:
        return {"refuse": "Give the experiment a title of at least five characters."}
    if not (record.get("custom_fields") or {}).get("protocol_note"):
        return {"warn": "No protocol note yet. Add one before this goes to review."}
    return {}
'''
    return entry, {"rules.py": code}, {}


def _instrument_parsers(title):
    entry = {
        "id": "reader",
        "title": "Plate reader CSV",
        "description": "Reads the CSV a plate reader exports: a few lines about the run, then one line per well.",
        "extensions": [".csv"],
        "encoding": "text",
        "instrument": "Plate reader",
        "contains": ["Plate reader"],
        "run": "reader:read_rows",
    }
    code = '''import csv
import io

from sheetbase_plugin import PluginError


def read_rows(content, filename):
    """An instrument parser gets the file's text and its name and answers with rows."""
    lines = content.splitlines()
    start = next((i for i, line in enumerate(lines) if line.lower().startswith("well,")), None)
    if start is None:
        raise PluginError("This does not look like a plate reader file: there is no Well,... header line.")
    return [dict(row) for row in csv.DictReader(io.StringIO("\\n".join(lines[start:]))) if row.get("Well")]
'''
    return entry, {"reader.py": code}, {}


def _label_formats(title):
    entry = {
        "id": "compact",
        "title": "Compact label",
        "description": "The ID in bold, then the sample type on one line.",
        "kinds": ["sample"],
        "run": "labels:compact",
    }
    code = '''def compact(input):
    """A label layout answers with lines of text; bold marks the line that matters most."""
    record = input["record"]
    lines = [{"text": record["identifier"], "bold": True}]
    if record.get("sampleType"):
        lines.append({"text": record["sampleType"]})
    return {"lines": lines}
'''
    return entry, {"labels.py": code}, {}


def _barcode_formats(title):
    entry = {
        "id": "stripes",
        "title": "Simple stripes",
        "description": "Draws each character as a bar pattern and reads a scanned value back by dropping the * marks.",
        "shape": "1d",
        "run": "codes:modules",
        "parse": "codes:value",
    }
    code = '''from sheetbase_plugin import PluginError


def modules(input):
    """A 1d barcode answers with `modules`: a string of 1 (bar) and 0 (space), one per narrow width.

    A 2d code answers with `grid`: a list of rows of 0 and 1.
    """
    value = str(input["value"])
    if not value:
        raise PluginError("There is nothing to draw.")
    bits = []
    for character in value:
        pattern = format(ord(character) % 64, "06b")
        bits.append("1" + pattern + "0")
    return {"modules": "".join(bits)}


def value(input):
    """Turn what a scanner read into an ID. Answer {"value": None} when it is not yours."""
    text = str(input["text"]).strip().strip("*").strip()
    return {"value": text or None}
'''
    return entry, {"codes.py": code}, {}


def _storage_rules(title):
    entry = {
        "id": "cold-enough",
        "title": "Keep samples cold enough",
        "description": "Refuses a sample that needs -80 °C in a unit that is warmer than -60 °C.",
        "run": "storage:cold_enough",
    }
    code = '''def cold_enough(input):
    """A storage rule is shown the sample and where it is going; it answers ok, warn or refuse."""
    sample, place = input["sample"], input["to"]
    needs = str((sample.get("properties") or {}).get("holdCondition") or "").replace(" ", "")
    warmest = (place.get("temperatureC") or {}).get("max")
    if "-80" in needs and warmest is not None and warmest > -60:
        return {"status": "refuse", "message": f"{sample['identifier']} needs -80 °C and this place runs at {warmest:g} °C."}
    return {"status": "ok"}
'''
    return entry, {"storage.py": code}, {}


def _blocks(title):
    entry = {
        "id": "counter",
        "title": "Counter",
        "description": "A notebook block that counts how many times a button was pressed. Change the screen.",
        "icon": "flask",
        "screen": "screens:counter",
    }
    code = '''from sheetbase_plugin import ui


def counter(payload):
    """A screen gets {context, state, event} and answers with ui.screen(view, state=...).

    event is None the first time and {"action", "values"} after a button or form is pressed.
    The state you return comes back with the next event, and a block keeps it.
    """
    count = (payload.get("state") or {}).get("count", 0)
    event = payload.get("event")
    if event and event["action"] == "add":
        count += 1
    return ui.screen(
        ui.stack(
            ui.heading("Counter", level=3),
            ui.stat("Presses", count),
            ui.button("Add one", "add"),
        ),
        state={"count": count},
    )
'''
    return entry, {"screens.py": code}, {}


def _panels(title):
    entry = {"id": "about", "title": "About", "screen": "screens:about"}
    code = '''from sheetbase_plugin import ui


def about(payload):
    """A panel is a tab on record pages. context says which record it is drawn for."""
    context = payload["context"]
    return ui.screen(
        ui.stack(
            ui.heading("About this record", level=3),
            ui.row(ui.badge(context.get("kind") or "record", tone="info")),
            ui.text("Change this screen to show what your lab needs beside a record."),
        )
    )
'''
    return entry, {"screens.py": code}, {}


def _table_cells(title):
    entry = {
        "id": "result-pill",
        "title": "Result pill",
        "appliesTo": {"fields": ["result"]},
        "display": {
            "kind": "badge",
            "tones": {"pass": "success", "fail": "danger", "retest": "warning"},
            "labels": {"pass": "Pass", "fail": "Fail", "retest": "Retest"},
        },
    }
    return entry, {}, {"python": False}


def _columns(title):
    entry = {
        "id": "grade",
        "title": "Grade",
        "description": "Pass at 90 or above, retest from 70, otherwise fail, worked out from viability.",
        "value": "text",
        "inputs": ["viability"],
        "display": {"kind": "badge", "tones": {"Pass": "success", "Retest": "warning", "Fail": "danger"}},
        "run": "grading:grade",
    }
    code = '''def grade(rows):
    """A column function gets the rows (a dictionary per row) and answers with one value per row."""

    def label(value):
        if value is None:
            return None
        return "Pass" if value >= 90 else "Retest" if value >= 70 else "Fail"

    return [label(row.get("viability")) for row in rows]
'''
    return entry, {"grading.py": code}, {}


def _row_actions(title):
    entry = {
        "id": "export",
        "title": "Export chosen rows",
        "description": "Downloads the chosen rows as a CSV file.",
        "selection": "many",
        "run": "actions:export_csv",
    }
    code = '''import csv
import io

from sheetbase_plugin import ui


def export_csv(payload):
    """An action gets {rows} and answers with any of notice, view and download."""
    rows = payload["rows"]
    names = sorted({key for row in rows for key in row})
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=names)
    writer.writeheader()
    writer.writerows(rows)
    return {
        "download": {"filename": "chosen-rows.csv", "mime": "text/csv", "text": out.getvalue()},
        "notice": ui.notice(f"Exported {len(rows)} rows.", tone="success"),
    }
'''
    return entry, {"actions.py": code}, {}


def _record_actions(title):
    entry = {
        "id": "summarise",
        "title": "Summarise this record",
        "description": "Shows the record's name, status and fields in a short summary.",
        "icon": "report",
        "run": "record_actions:summarise",
    }
    code = '''from sheetbase_plugin import ui


def summarise(payload):
    """A record action gets {record} (id, kind, identifier, title, status, tags, custom_fields...).

    It answers with any of notice, view and download. It reads; it cannot change the record.
    """
    record = payload["record"]
    fields = record.get("custom_fields") or {}
    rows = [{"field": name, "value": str(value)} for name, value in sorted(fields.items())]
    return {
        "view": ui.stack(
            ui.heading(f"{record['identifier']} · {record['title']}"),
            ui.text(f"Status: {record['status']}"),
            ui.table([{"key": "field", "label": "Field"}, {"key": "value", "label": "Value"}], rows)
            if rows
            else ui.text("No extra fields."),
        )
    }
'''
    return entry, {"record_actions.py": code}, {}


def _block_actions(title):
    entry = {
        "id": "count-words",
        "title": "Count words",
        "description": "Counts the words in a text block.",
        "blocks": ["rich_text"],
        "run": "block_actions:count_words",
    }
    code = '''from sheetbase_plugin import ui


def _words(node):
    """Every word in a block's rich text, whatever the nesting."""
    if isinstance(node, dict):
        text = node.get("text", "")
        return len(text.split()) + sum(_words(child) for child in node.get("content", []))
    if isinstance(node, list):
        return sum(_words(child) for child in node)
    return 0


def count_words(payload):
    """A block action gets {record, block} (block has id, type, order, payload) and answers like a record action."""
    count = _words(payload["block"]["payload"].get("doc", {}))
    return {"notice": ui.notice(f"This block has {count} words.", tone="info")}
'''
    return entry, {"block_actions.py": code}, {}


def _slash_commands(title):
    entry = {
        "id": "today",
        "title": "Today's date",
        "description": "Puts today's date in the page, written out in full.",
        "keywords": ["date", "now"],
        "run": "commands:today",
    }
    code = '''import datetime


def today(payload):
    """A slash command gets {record, query}. What it answers in `insert` goes into the page where the / was.

    It can also answer with a notice, a view or a download, like any action.
    """
    return {"insert": datetime.date.today().strftime("%A %d %B %Y")}
'''
    return entry, {"commands.py": code}, {}


def _assistant_knowledge(title):
    entry = {
        "id": "naming",
        "title": "How we name things",
        "description": "Our naming rules, so the assistant follows them.",
        "text": (
            "Experiments are named PROJECT-date-initials, such as ABC-2026-03-14-GP. "
            "Samples are labelled with the project key and a running number. "
            "Dates are written day, month, year."
        ),
    }
    return entry, {}, {"python": False}


def _field_types(title):
    entry = {
        "id": "batch-code",
        "title": "Batch code",
        "description": "Two capital letters, a dash and four digits, such as AB-0042.",
        "base": "text",
        "pattern": "^[A-Z]{2}-[0-9]{4}$",
        "patternMessage": "Use two capital letters, a dash and four digits, like AB-0042.",
        "placeholder": "AB-0042",
        "display": {"kind": "text", "mono": True},
    }
    return entry, {}, {"python": False}


# Screens written in TypeScript. Each starter ships the source in ui-src/ and
# the plain files `sheetbase-plugin-ui build` makes from it in ui/, so it
# validates and runs before you build anything.

_PAGE_HTML = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="./{name}.ts"></script>
  </body>
</html>
"""

_BUILT_HTML = """<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title}</title>
</head>
  <body>
    <div id="app"></div>

  <script src="{name}.js"></script>
</body>
</html>
"""


def _screen(point, entry_id, title, description, ts, js, extra_entry=None, permissions=None):
    entry = {"id": entry_id, "title": title, "description": description, "ui": f"ui/{entry_id}.html"}
    entry.update(extra_entry or {})
    files = {
        f"ui-src/{entry_id}.html": _PAGE_HTML.format(title=title, name=entry_id),
        f"ui-src/{entry_id}.ts": ts,
        f"ui/{entry_id}.html": _BUILT_HTML.format(title=title, name=entry_id),
        f"ui/{entry_id}.js": js,
    }
    extras = {"files": files}
    if permissions:
        extras["permissions"] = permissions
    return entry, {}, extras


def _pages(title):
    ts = '''// A page under Plugins in the sidebar. `sheetbase` is added by Sheetbase and typed by tsconfig.json.
const app = document.getElementById('app')!
app.innerHTML = `
  <p>Search the workspace from this page.</p>
  <input id="query" type="text" placeholder="Words to find" aria-label="Words to find" />
  <p id="out"></p>`

const box = app.querySelector<HTMLInputElement>('#query')!
const out = app.querySelector<HTMLElement>('#out')!

box.addEventListener('change', async () => {
  try {
    // Any app tool by its MCP name. A tool that lists things answers { result: [...] }. plugin.json "permissions" must hold the scope it needs
    // (docs/plugin-reference.md in the developer kit lists them); a missing one rejects with a message that names it.
    const found = await sheetbase.host<{ result?: unknown[] }>('sheetbase.search', { query: box.value })
    out.textContent = `${found.result?.length ?? 0} found.`
  } catch (error) {
    out.textContent = (error as Error).message
  }
})
'''
    js = '''"use strict";(()=>{var e=document.getElementById("app");e.innerHTML=`
  <p>Search the workspace from this page.</p>
  <input id="query" type="text" placeholder="Words to find" aria-label="Words to find" />
  <p id="out"></p>`;var t=e.querySelector("#query"),o=e.querySelector("#out");t.addEventListener("change",async()=>{try{let n=await sheetbase.host("sheetbase.search",{query:t.value});o.textContent=`${n.result?.length??0} found.`}catch(n){o.textContent=n.message}});})();
'''
    return _screen("pages", "home", "Search", "Searches the workspace and says how many records matched.", ts, js, {"icon": "search"}, ["projects:read"])


def _settings_pages(title):
    ts = '''// A page in Settings, for administrators.
const app = document.getElementById('app')!
app.innerHTML = '<p>Settings for this plugin go here.</p>'

sheetbase.onContext((context) => {
  app.dataset.page = String((context as { page?: string }).page ?? '')
})
'''
    js = '''"use strict";(()=>{var e=document.getElementById("app");e.innerHTML="<p>Settings for this plugin go here.</p>";sheetbase.onContext(t=>{e.dataset.page=String(t.page??"")});})();
'''
    return _screen("settings-pages", "options", "Options", "A page in Settings for this plugin.", ts, js)


def _widgets(title):
    ts = '''// A card on Home.
const app = document.getElementById('app')!
app.innerHTML = '<p id="out">Press the button.</p><span id="go" data-sb-button="Say hello"></span>'
sheetbase.ui.buttons(app)

app.querySelector('#go')!.addEventListener('click', () => {
  app.querySelector('#out')!.textContent = 'Hello from the plugin.'
  sheetbase.notify('Hello', 'success')
})
'''
    js = '''"use strict";(()=>{var e=document.getElementById("app");e.innerHTML='<p id="out">Press the button.</p><span id="go" data-sb-button="Say hello"></span>';sheetbase.ui.buttons(e);e.querySelector("#go").addEventListener("click",()=>{e.querySelector("#out").textContent="Hello from the plugin.";sheetbase.notify("Hello","success")});})();
'''
    return _screen("dashboard-widgets", "hello", "Hello", "A card on Home.", ts, js, {"size": "normal"})


def _report_sections(title):
    ts = '''// A section a person adds to a report. What you hand to setSection is frozen into the report as text.
const app = document.getElementById('app')!
app.innerHTML = '<textarea id="note" rows="4" aria-label="Note"></textarea>'

const box = app.querySelector<HTMLTextAreaElement>('#note')!
box.addEventListener('input', () => {
  sheetbase.setSection({ title: 'Note', text: box.value })
})
'''
    js = '''"use strict";(()=>{var e=document.getElementById("app");e.innerHTML='<textarea id="note" rows="4" aria-label="Note"></textarea>';var t=e.querySelector("#note");t.addEventListener("input",()=>{sheetbase.setSection({title:"Note",text:t.value})});})();
'''
    return _screen("report-sections", "note", "Note", "Adds a note to a report.", ts, js)


# One example per starter, so ``sheetbase-plugin test`` runs it the moment it is made.
# Each is the input Sheetbase gives that kind of item and a part of the answer to expect.
_SAMPLE_RECORD = {"id": "r1", "kind": "experiment", "title": "Cell count", "status": "draft", "tags": [], "properties": {}, "custom_fields": {}}
_PLACE_RECORD = {**_SAMPLE_RECORD, "identifier": "EXP-1"}
EXAMPLES = {
    "analysis-kinds": {"input": {"rows": [{"value": 2}, {"value": 4}]}, "expect": [{"statistic": "count", "value": 2}, {"statistic": "mean", "value": 3.0}, {"statistic": "min", "value": 2.0}, {"statistic": "max", "value": 4.0}]},
    "pipeline-steps": {"input": {"tables": {"readings": [{"label": "a", "value": 2}]}, "parameters": {"factor": 3}}},
    "checks": {"input": {"rows": [{"value": 1.5}, {"value": 2.5}]}, "expect": {"status": "pass"}},
    "search-providers": {
        "input": {"query": "cell", "documents": [{"id": "d1", "type": "record", "title": "Cell count", "text": ""}]},
        "expect": {"hits": [{"id": "d1", "score": 1.0, "snippet": "Every word is in the title"}]},
    },
    "connectors": {
        "input": {"parameters": {"name": "alpha"}},
        "responses": [{"url": "https://api.example.org/things/alpha", "status": 200, "json": {"name": "alpha", "value": 3}}],
        "expect": {"rows": [{"name": "alpha", "value": 3}]},
    },
    "publishers": {
        "input": {"rows": [{"id": 1}], "name": "Batch", "parameters": {"project": "P1"}, "settings": {"token": "example-token"}},
        "responses": [{"url": "https://api.example.org/projects/P1/batches", "status": 200, "json": {"url": "https://example.org/b/1"}}],
        "expect": {"answer": {"message": "Sent the rows."}},
    },
    "notification-channels": {
        "input": {
            "notification": {"event": "sample.released", "title": "Released", "body": "S-1 was released", "link": "", "at": "2026-01-01T00:00:00Z"},
            "destination": "U01ABCDEF",
            "settings": {"token": "example-token"},
        },
        "responses": [{"url": "https://api.example.org/messages", "status": 200, "json": {"ok": True}}],
        "expect": {"delivered": True},
    },
    "importers": {"input": {"filename": "run.kv", "content": "a=1\nb=2\n"}, "expect": [{"key": "a", "value": "1"}, {"key": "b", "value": "2"}]},
    "exporters": {"input": {"rows": [{"key": "a", "value": "1"}], "parameters": {}}, "expect": {"content": "a=1\n"}},
    "previews": {"input": {"filename": "run.kv", "content": "a=1\n"}, "expect": {"kind": "table"}},
    "sameness-keys": {"input": {"values": {"name": "Alpha 1"}}, "expect": {"key": "alpha1"}},
    "event-hooks": {"input": {"event": {"name": "sample.released", "entityType": "sample", "entityId": "s1", "data": {}}}},
    "record-hooks": {
        "input": {"when": "created", "record": {**_SAMPLE_RECORD, "title": "Hi"}},
        "expect": {"refuse": "Give the experiment a title of at least five characters."},
    },
    "instrument-parsers": {
        "input": {"filename": "plate.csv", "content": "Plate reader\nWell,Value\nA1,0.5\n"},
        "expect": [{"Well": "A1", "Value": "0.5"}],
    },
    "label-formats": {"input": {"kind": "sample", "record": {"identifier": "S-1", "sampleType": "Serum"}}, "expect": {"lines": [{"text": "S-1", "bold": True}, {"text": "Serum"}]}},
    "barcode-formats": {"input": {"value": "S-1"}},
    "storage-rules": {
        "input": {
            "sample": {"identifier": "S-1", "properties": {"holdCondition": "-80 C"}},
            "to": {"path": "Freezer A", "temperatureC": {"max": -20}},
        },
        "expect": {"status": "refuse"},
    },
    "blocks": {"input": {"context": {}, "state": {"count": 1}, "event": {"action": "add", "values": {}}}},
    "panels": {"input": {"context": {"kind": "sample"}}},
    "table-cells": {"input": {}},
    "columns": {"input": {"rows": [{"viability": 95}, {"viability": 75}, {"viability": 10}]}, "expect": {"values": ["Pass", "Retest", "Fail"]}},
    "row-actions": {"input": {"rows": [{"a": 1}, {"a": 2}]}},
    "field-types": {"input": {"value": "AB-0042"}},
    "pages": {"input": {}},
    "settings-pages": {"input": {}},
    "dashboard-widgets": {"input": {}},
    "report-sections": {"input": {}},
    "record-actions": {"input": {"record": _PLACE_RECORD}},
    "block-actions": {
        "input": {
            "record": _PLACE_RECORD,
            "block": {"id": "b1", "type": "rich_text", "order": 0, "payload": {"doc": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Cells were counted twice"}]}]}}},
        }
    },
    "slash-commands": {"input": {"record": _PLACE_RECORD, "query": "date"}},
    "assistant-knowledge": {"input": {}},
}


def _example_for(point, ident):
    given = EXAMPLES.get(point)
    if given is None:
        return None
    return {"point": point, "id": ident, **given}


BUILDERS = {
    "operations": _operations,
    "analysis-kinds": _analysis,
    "pipeline-steps": _pipeline_steps,
    "calculators": _calculators,
    "checks": _checks,
    "search-providers": _search,
    "connectors": _connectors,
    "publishers": _publishers,
    "notification-channels": _channels,
    "importers": _importers,
    "exporters": _exporters,
    "previews": _previews,
    "sameness-keys": _sameness,
    "event-hooks": _event_hooks,
    "record-hooks": _record_hooks,
    "instrument-parsers": _instrument_parsers,
    "label-formats": _label_formats,
    "barcode-formats": _barcode_formats,
    "storage-rules": _storage_rules,
    "blocks": _blocks,
    "panels": _panels,
    "table-cells": _table_cells,
    "columns": _columns,
    "row-actions": _row_actions,
    "record-actions": _record_actions,
    "block-actions": _block_actions,
    "slash-commands": _slash_commands,
    "assistant-knowledge": _assistant_knowledge,
    "field-types": _field_types,
    "pages": _pages,
    "settings-pages": _settings_pages,
    "dashboard-widgets": _widgets,
    "report-sections": _report_sections,
}

_TSCONFIG = {
    "compilerOptions": {
        "target": "ES2020",
        "module": "ESNext",
        "moduleResolution": "Bundler",
        "lib": ["ES2020", "DOM"],
        "strict": True,
        "noEmit": True,
        "skipLibCheck": True,
        "types": ["@sheetbase-labs/plugin-ui/types"],
    },
    "include": ["*.ts"],
}


def _relative(target, folder):
    """A path from folder to target with forward slashes, or None when there is no target."""
    if not target or not os.path.exists(target):
        return None
    return os.path.relpath(target, os.path.abspath(folder)).replace(os.sep, "/")


# What `sheetbase-plugin preview` answers when a starter's screen calls sheetbase.host.
HOST_STAND_INS = {
    "pages": {
        "sheetbase.search": {
            "result": [
                {"record_id": "preview-1", "kind": "experiment", "identifier": "EXP-1", "title": "An experiment", "status": "draft"}
            ]
        }
    }
}


def starter_files(kind, folder, plugin_ui=None, schema=None):
    """The files of a starter, as {path: text}, for ``init``.

    ``plugin_ui`` is the folder holding the screen build tool and ``schema`` the
    plugin.json schema, when they are around (the developer kit has both).
    """
    point = resolve_kind(kind)
    if point is None:
        raise KeyError(kind)
    slug = slug_of(folder)
    name = title_of(slug)
    entry, python, extras = BUILDERS[point](name)
    extras = dict(extras)
    more_files = extras.pop("files", {})
    wants_python = extras.pop("python", True)
    manifest = {}
    # A copy beside plugin.json, so the editor finds it wherever the folder is moved to.
    if schema:
        manifest["$schema"] = "./plugin.schema.json"
    manifest.update(
        {
            "id": f"local.{slug}",
            "name": name,
            "version": "0.1.0",
            "description": f"{STARTER_NOTE} Describe what {name} adds, in a sentence.",
        }
    )
    if "permissions" in extras:
        manifest["permissions"] = extras.pop("permissions")
    manifest["provides"] = {point: [entry]}
    manifest.update(extras)
    if "examples" not in manifest:
        example = _example_for(point, entry["id"])
        if example:
            manifest["examples"] = [example]
    files = {"plugin.json": json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"}
    if schema:
        with open(schema, encoding="utf-8") as handle:
            files["plugin.schema.json"] = handle.read()
    for filename, source in python.items():
        files[f"python/{filename}"] = source
    files.update(more_files)
    if more_files:
        tool = _relative(plugin_ui, os.path.join(folder, "ui-src")) or "../../plugin-ui"
        files["ui-src/tsconfig.json"] = json.dumps(_TSCONFIG, indent=2) + "\n"
        # Copy the build tool instead of linking it, so its own packages (esbuild) install too.
        files["ui-src/.npmrc"] = "install-links=true\n"
        files["ui-src/package.json"] = (
            json.dumps(
                {
                    "name": f"{slug}-ui",
                    "private": True,
                    "type": "module",
                    "scripts": {"build": "sheetbase-plugin-ui build .."},
                    "devDependencies": {
                        "@sheetbase-labs/plugin-ui": f"file:{tool}",
                        "typescript": "^5.9.0",
                    },
                },
                indent=2,
            )
            + "\n"
        )
    if more_files:
        # Answers for sheetbase.host in `sheetbase-plugin preview` (tests/ is never packed).
        files["tests/host.json"] = json.dumps(HOST_STAND_INS.get(point, {}), indent=2) + "\n"
    files["README.md"] = _readme(name, point, bool(more_files), wants_python)
    return files


def _readme(name, point, screens, python):
    lines = [
        f"# {name}",
        "",
        f"A starter for the `{point}` point. Change what it does; keep the shape.",
        "",
        "```sh",
        "sheetbase-plugin validate .   # check plugin.json and the files it points at",
        "sheetbase-plugin test .       # run the example in plugin.json on your machine",
        "sheetbase-plugin dev .        # check again on every save",
    ]
    if screens:
        lines += [
            "(cd ui-src && npm install && npm run build)   # type check, then build ui/ from ui-src/",
            "sheetbase-plugin preview .    # see the screen on your machine; sheetbase.host answers from tests/host.json",
        ]
    lines += [
        "sheetbase-plugin pack .       # make the .sbplugin to upload in Settings > Workspace > Plugins",
        "```",
        "",
        "What each key means: docs/plugin-reference.md in the developer kit. Editors check plugin.json against plugin.schema.json.",
        "",
    ]
    if screens:
        lines += [
            "`tests/host.json` holds the answers `preview` gives when the screen calls `sheetbase.host`, by tool name. It is never packed.",
            "",
        ]
    return "\n".join(lines)
