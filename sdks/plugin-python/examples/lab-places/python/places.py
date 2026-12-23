import datetime
import json

from sheetbase_plugin import ui


def summarise(payload):
    """A record action gets {record}: id, kind, identifier, title, status, tags, custom_fields and more."""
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


def export_json(payload):
    record = payload["record"]

    return {
        "download": {
            "filename": f"{record['identifier']}.json",
            "mime": "application/json",
            "text": json.dumps(record.get("custom_fields") or {}, indent=2, sort_keys=True),
        }
    }


def _words(node):
    """Every word in a block's rich text, whatever the nesting."""
    if isinstance(node, dict):
        text = node.get("text", "")
        return len(text.split()) + sum(_words(child) for child in node.get("content", []))
    if isinstance(node, list):
        return sum(_words(child) for child in node)
    return 0


def count_words(payload):
    """A block action gets {record, block}: the block has id, type, order and payload."""
    count = _words(payload["block"]["payload"].get("doc", {}))
    return {"notice": ui.notice(f"This block has {count} words.", tone="info")}


def today(payload):
    """A slash command gets {record, query}. What it answers in `insert` goes in the page where the / was."""
    return {"insert": datetime.date.today().strftime("%A %d %B %Y")}


def record_line(payload):
    record = payload["record"]

    return {"insert": f"{record['identifier']} · {record['title']}"}
