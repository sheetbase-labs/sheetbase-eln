"""What Sheetbase accepts back from each kind of plugin function.

These are the same rules as the app's own checks in
``src/lib/extensions/data-runtime.server.ts`` and ``hook-answers.ts``, so a
wrong answer shows here, on your machine, before an upload does. Each function
returns a list of plain-language problems; an empty list means Sheetbase would
use the answer.
"""
import math
import re

FLAG_KEY = re.compile(r"^[a-z][a-z0-9_-]{0,48}$")
INDEX_NAME = re.compile(r"^[a-z][a-z0-9_-]{0,48}$")
INDEX_ENTRY = re.compile(r"^[A-Za-z0-9_.:-]{1,100}$")
HEADER_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9-]{0,40}$")
UUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
SIGN_OFF_ROLES = ("owner", "admin", "member", "steward", "scientist", "analyst", "reviewer", "viewer")
FORBIDDEN_HEADERS = (
    "host", "cookie", "set-cookie", "content-length", "connection",
    "transfer-encoding", "proxy-authorization", "upgrade",
)
BARCODE_MAX_MODULES = 4000
BARCODE_MAX_SIDE = 160
LABEL_MAX_LINES = 12
MAX_REQUESTS = 10


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _text(value, low, high):
    return isinstance(value, str) and low <= len(value) <= high


def _strict(value, allowed, where, problems, required=()):
    """True when ``value`` is an object with only ``allowed`` keys and all ``required`` ones."""
    if not isinstance(value, dict):
        problems.append(f"{where} should be an object")
        return False
    ok = True
    for key in value:
        if key not in allowed:
            problems.append(f"{where} has “{key}”, which Sheetbase does not read (allowed: {', '.join(allowed)})")
            ok = False
    for key in required:
        if key not in value:
            problems.append(f"{where} is missing “{key}”")
            ok = False
    return ok


def check_answer(answer):
    problems = []
    if _strict(answer, ("status", "message"), "A check's answer", problems, ("status", "message")):
        if answer["status"] not in ("pass", "warn", "fail"):
            problems.append("status must be pass, warn or fail")
        if not _text(answer["message"], 1, 300):
            problems.append("message must be 1-300 characters")
    return problems


def search_answer(answer, known_ids=None):
    """A search provider answers ``{"hits": [{id, score?, snippet?}], "nearest"?: {...}}``."""
    problems = []
    if not isinstance(answer, dict):
        return ["A search provider answers with an object: {hits: [...]}"]
    hits = answer.get("hits", [])
    if not isinstance(hits, list):
        return ["hits should be a list of {id, score, snippet}"]
    for index, hit in enumerate(hits):
        where = f"hits[{index}]"
        if not _strict(hit, ("id", "score", "snippet"), where, problems, ("id",)):
            continue
        if not _text(hit["id"], 1, 200):
            problems.append(f"{where}.id must be 1-200 characters")
        if "score" in hit and not _number(hit["score"]):
            problems.append(f"{where}.score must be a number")
        if "snippet" in hit and not _text(hit["snippet"], 0, 300):
            problems.append(f"{where}.snippet must be up to 300 characters")
        if known_ids is not None and hit["id"] not in known_ids:
            problems.append(f"{where}.id {hit['id']} was not one of the documents given, so Sheetbase drops it")
    nearest = answer.get("nearest")
    if nearest is not None:
        if _strict(nearest, ("index", "vector", "text", "limit", "verify"), "nearest", problems, ("index",)):
            if not (isinstance(nearest["index"], str) and INDEX_NAME.match(nearest["index"])):
                problems.append("nearest.index must be a name like my-index")
            vector = nearest.get("vector")
            if vector is not None and not (isinstance(vector, list) and vector and all(_number(v) for v in vector)):
                problems.append("nearest.vector must be a list of numbers")
            if not vector and not str(nearest.get("text") or "").strip():
                problems.append("nearest needs a vector or words")
    extra = [k for k in answer if k not in ("hits", "nearest")]
    for key in extra:
        problems.append(f"A search provider's answer has “{key}”, which Sheetbase does not read (hits, nearest)")
    return problems


def sameness_answer(answer):
    key = answer.get("key") if isinstance(answer, dict) else None
    if not _text(key, 1, 500) or not key.strip():
        return ["The rule must answer {\"key\": ...} with text of 1-500 characters"]
    return []


def _fill(value, where, problems):
    if _strict(value, ("custom_fields", "properties", "tags"), where, problems):
        for key in ("custom_fields", "properties"):
            if key in value and not isinstance(value[key], dict):
                problems.append(f"{where}.{key} should be an object of values")
        if "tags" in value and not (isinstance(value["tags"], list) and all(_text(t, 1, 10**6) for t in value["tags"])):
            problems.append(f"{where}.tags should be a list of text")


def before_answer(answer):
    """Before a save a hook can only refuse, warn or fill in fields."""
    problems = []
    if _strict(answer, ("refuse", "warn", "set"), "A before-save hook's answer", problems):
        for key in ("refuse", "warn"):
            if key in answer and not _text(answer[key], 1, 10**6):
                problems.append(f"{key} should be a sentence")
        if "set" in answer:
            _fill(answer["set"], "set", problems)
    return problems


def after_answer(answer):
    """After a save or an event a hook can leave notes, flags, index entries, sign-offs and changes."""
    problems = []
    allowed = ("notes", "summary", "index", "flags", "clear", "sign_off", "changes", "acts", "store")
    if not _strict(answer, allowed, "The hook's answer", problems):
        return problems
    if "summary" in answer and not isinstance(answer["summary"], str):
        problems.append("summary should be text")
    notes = answer.get("notes")
    if notes is not None:
        if not isinstance(notes, list) or len(notes) > 5:
            problems.append("notes is a list of at most 5")
        else:
            for i, note in enumerate(notes):
                if _strict(note, ("title", "body"), f"notes[{i}]", problems, ("title",)):
                    if not _text(note["title"], 1, 120):
                        problems.append(f"notes[{i}].title must be 1-120 characters")
                    if "body" in note and not _text(note["body"], 0, 500):
                        problems.append(f"notes[{i}].body must be up to 500 characters")
    for i, entry in enumerate(answer.get("index") or []):
        where = f"index[{i}]"
        if _strict(entry, ("index", "entry", "text", "vector"), where, problems, ("index",)):
            if not (isinstance(entry["index"], str) and INDEX_NAME.match(entry["index"])):
                problems.append(f"{where}.index must be a name like my-index")
            if "entry" in entry and not (isinstance(entry["entry"], str) and INDEX_ENTRY.match(entry["entry"])):
                problems.append(f"{where}.entry must be 1-100 letters, digits or _ . : -")
            if "text" not in entry and "vector" not in entry:
                problems.append(f"{where} needs text, a vector or both")
    for i, flag in enumerate(answer.get("flags") or []):
        where = f"flags[{i}]"
        if _strict(flag, ("key", "title", "message"), where, problems, ("key", "title")):
            if not (isinstance(flag["key"], str) and FLAG_KEY.match(flag["key"])):
                problems.append(f"{where}.key must look like low-yield")
            if not _text(flag["title"], 1, 10**6):
                problems.append(f"{where}.title should be a sentence")
    for key in answer.get("clear") or []:
        if not (isinstance(key, str) and FLAG_KEY.match(key)):
            problems.append(f"clear: “{key}” is not a flag key")
    for i, item in enumerate(answer.get("sign_off") or []):
        where = f"sign_off[{i}]"
        if _strict(item, ("key", "title", "message", "roles", "approvals", "independent"), where, problems, ("key", "title", "roles")):
            if not (isinstance(item["key"], str) and FLAG_KEY.match(item["key"])):
                problems.append(f"{where}.key must look like second-check")
            roles = item["roles"]
            if not (isinstance(roles, list) and roles and all(r in SIGN_OFF_ROLES for r in roles)):
                problems.append(f"{where}.roles must be one or more of {', '.join(SIGN_OFF_ROLES)}")
    for i, change in enumerate(answer.get("changes") or []):
        where = f"changes[{i}]"
        if _strict(change, ("record", "set"), where, problems, ("set",)):
            if "record" in change and not (isinstance(change["record"], str) and UUID.match(change["record"])):
                problems.append(f"{where}.record must be a record id")
            _fill(change["set"], f"{where}.set", problems)
    acts = answer.get("acts")
    if acts is not None:
        if not isinstance(acts, list) or len(acts) > 10:
            problems.append("acts is a list of at most 10")
        else:
            seen = set()
            for i, act in enumerate(acts):
                where = f"acts[{i}]"
                if _strict(act, ("key", "action", "arguments"), where, problems, ("key", "action")):
                    if not (isinstance(act["key"], str) and FLAG_KEY.match(act["key"])):
                        problems.append(f"{where}.key must look like create-sample")
                    elif act["key"] in seen:
                        problems.append(f"{where}.key is used twice; each act needs its own key")
                    else:
                        seen.add(act["key"])
                    if not (isinstance(act["action"], str) and re.match(r"^[a-z][a-z0-9_]{1,80}$", act["action"])):
                        problems.append(f"{where}.action must be an app action such as create_sample")
                    if "arguments" in act and not isinstance(act["arguments"], dict):
                        problems.append(f"{where}.arguments should be an object")
    store = answer.get("store")
    if store is not None:
        if not isinstance(store, list) or len(store) > 10:
            problems.append("store is a list of at most 10")
        else:
            for i, entry in enumerate(store):
                where = f"store[{i}]"
                if _strict(entry, ("key", "value", "remove"), where, problems, ("key",)):
                    if not (isinstance(entry["key"], str) and re.match(r"^[A-Za-z0-9_.:/-]{1,200}$", entry["key"])):
                        problems.append(f"{where}.key must be 1-200 letters, digits or _ . : / -")
                    if ("value" in entry) == ("remove" in entry):
                        problems.append(f"{where} needs a value or remove: true, not both")
    return problems


def request_plan(answer, hosts, allow_body=False, label="The plugin's request plan"):
    """A connector, publisher or channel answers with the HTTPS requests it wants Sheetbase to make."""
    problems = []
    if not _strict(answer, ("requests",), label, problems, ("requests",)):
        return problems
    requests = answer["requests"]
    if not isinstance(requests, list) or not 1 <= len(requests) <= MAX_REQUESTS:
        return [f"{label} needs 1-{MAX_REQUESTS} requests"]
    allowed = ("method", "url", "headers", "body", "json") if allow_body else ("url", "headers")
    for i, request in enumerate(requests):
        where = f"requests[{i}]"
        if not _strict(request, allowed, where, problems, ("url",)):
            continue
        url = request["url"]
        match = re.match(r"^https://([a-z0-9.-]+)(?::(\d+))?(?:[/?#]|$)", url, re.I) if isinstance(url, str) else None
        if not match:
            problems.append(f"{where}.url must be an https:// address")
        else:
            if match.group(2) not in (None, "443"):
                problems.append(f"{where}.url may only use the standard port")
            host = match.group(1).lower()
            if hosts is not None and host not in hosts:
                problems.append(
                    f"{where} asks for {host}, which is not one of the hosts declared ({', '.join(hosts)})"
                )
        for name in request.get("headers") or {}:
            if not HEADER_NAME.match(name):
                problems.append(f"{where}.headers: “{name}” is not a header name")
            elif name.lower() in FORBIDDEN_HEADERS:
                problems.append(f"{where}.headers: a plugin may not set {name}")
        if allow_body:
            if request.get("method", "POST") not in ("POST", "PUT", "PATCH"):
                problems.append(f"{where}.method must be POST, PUT or PATCH")
            if "body" in request and "json" in request:
                problems.append(f"{where} has a body or json, not both")
    return problems


def publish_answer(answer):
    problems = []
    if _strict(answer, ("message", "link"), "The publisher's answer", problems, ("message",)):
        if not (isinstance(answer["message"], str) and 1 <= len(answer["message"].strip()) <= 500):
            problems.append("message should be 1-500 characters")
        link = answer.get("link")
        if link is not None and not (isinstance(link, str) and re.match(r"^https?://\S+$", link) and len(link) <= 500):
            problems.append("link should be an http(s) address of up to 500 characters")
    return problems


def label_answer(answer):
    problems = []
    if not _strict(answer, ("lines",), "The label layout's answer", problems, ("lines",)):
        return problems
    lines = answer["lines"]
    if not isinstance(lines, list) or not 1 <= len(lines) <= LABEL_MAX_LINES:
        return [f"lines is a list of 1-{LABEL_MAX_LINES} lines"]
    for i, line in enumerate(lines):
        if _strict(line, ("text", "bold"), f"lines[{i}]", problems, ("text",)):
            if not _text(line["text"], 0, 120):
                problems.append(f"lines[{i}].text must be up to 120 characters")
            if "bold" in line and not isinstance(line["bold"], bool):
                problems.append(f"lines[{i}].bold must be true or false")
    return problems


def storage_answer(answer):
    problems = []
    if _strict(answer, ("status", "message"), "The storage rule's answer", problems, ("status",)):
        if answer["status"] not in ("ok", "warn", "refuse"):
            problems.append("status must be ok, warn or refuse")
        elif answer["status"] != "ok" and not str(answer.get("message") or "").strip():
            problems.append("a warning or refusal has to say why (message)")
        if "message" in answer and not _text(answer["message"], 0, 400):
            problems.append("message must be up to 400 characters")
    return problems


def barcode_answer(answer, shape):
    problems = []
    if shape == "1d":
        if _strict(answer, ("modules",), "The barcode's answer", problems, ("modules",)):
            modules = answer["modules"]
            if not (isinstance(modules, str) and re.match(r"^[01]+$", modules) and len(modules) <= BARCODE_MAX_MODULES):
                problems.append(f"modules is a string of 1s (bar) and 0s (space), up to {BARCODE_MAX_MODULES}")
        return problems
    if _strict(answer, ("grid",), "The barcode's answer", problems, ("grid",)):
        grid = answer["grid"]
        ok = (
            isinstance(grid, list)
            and 1 <= len(grid) <= BARCODE_MAX_SIDE
            and all(isinstance(r, str) and re.match(r"^[01]+$", r) and len(r) <= BARCODE_MAX_SIDE for r in grid)
            and all(len(r) == len(grid[0]) for r in grid)
        )
        if not ok:
            problems.append(f"grid is rows of 1s (dark) and 0s (light), all the same length, up to {BARCODE_MAX_SIDE} each way")
    return problems


def scan_answer(answer):
    problems = []
    if _strict(answer, ("value",), "The scan reader's answer", problems, ("value",)):
        value = answer["value"]
        if value is not None and not _text(value, 1, 200):
            problems.append("value is the decoded text (1-200 characters), or null when it is not this format's code")
    return problems


def preview_answer(answer):
    problems = []
    if not isinstance(answer, dict):
        return ["A preview answers with an object"]
    if answer.get("kind") == "table":
        if _strict(answer, ("kind", "columns", "rows"), "The preview", problems, ("kind", "rows")):
            if not isinstance(answer["rows"], list) or not all(isinstance(r, dict) for r in answer["rows"]):
                problems.append("rows should be a list of objects")
            if "columns" in answer and not (isinstance(answer["columns"], list) and all(_text(c, 1, 80) for c in answer["columns"])):
                problems.append("columns should be a list of names")
    elif answer.get("kind") == "text":
        if _strict(answer, ("kind", "text"), "The preview", problems, ("kind", "text")) and not isinstance(answer["text"], str):
            problems.append("text should be text")
    else:
        problems.append("A preview is a table (kind, columns, rows) or text (kind, text)")
    return problems


def rows_answer(rows, what):
    if not rows:
        return [f"{what} found no rows"]
    return []


def columns_present(rows, declared, what):
    """Every column the declaration promises must be in the rows."""
    if not rows:
        return []
    have = set(rows[0])
    missing = [c for c in declared if c not in have]
    if missing:
        return [f"{what} is missing the declared column(s): {', '.join(missing)}"]
    return []


ACTION_MIMES = ("text/csv", "text/plain", "application/json", "chemical/x-mdl-sdfile", "chemical/x-mdl-molfile")
FILE_NAME = re.compile(r"^[A-Za-z0-9._-]{1,80}$")
MAX_INSERT_CHARS = 20000


def place_answer(answer, point):
    """A record action, block action or slash command: ``{notice, view, download}``, and ``insert`` for a slash command."""
    from .ui import validate_screen

    problems = []
    allowed = ("notice", "view", "download") + (("insert",) if point == "slash-commands" else ())
    if not _strict(answer, allowed, "The answer", problems):
        return problems
    notice = answer.get("notice")
    if notice is not None and not (
        isinstance(notice, dict) and isinstance(notice.get("text"), str) and 1 <= len(notice["text"]) <= 300
    ):
        problems.append("notice needs a tone and text of up to 300 characters")
    if answer.get("view") is not None:
        problems += validate_screen({"view": answer["view"]})
    download = answer.get("download")
    if download is not None:
        if not (
            isinstance(download, dict)
            and set(download) == {"filename", "mime", "text"}
            and isinstance(download["filename"], str) and FILE_NAME.match(download["filename"])
            and download["mime"] in ACTION_MIMES
            and isinstance(download["text"], str) and len(download["text"].encode("utf-8")) <= 2 * 1024 * 1024
        ):
            problems.append(
                "download needs a plain file name, a mime type (" + ", ".join(ACTION_MIMES) + ") and text up to 2 MiB"
            )
    insert = answer.get("insert")
    if insert is not None and not _text(insert, 0, MAX_INSERT_CHARS):
        problems.append(f"insert must be text of up to {MAX_INSERT_CHARS} characters")
    return problems
