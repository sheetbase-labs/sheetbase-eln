"""The ``sheetbase-plugin`` command: start, check, try, pack and watch a plugin."""
import argparse
import json
import os
import sys
import time

from . import __version__, host
from .package import (
    check_package,
    pack,
    read_folder,
    unpack,
)
from .starters import kind_names, resolve_kind, starter_files
from .values import ValueProblem, check_values

def _load(folder):
    files = read_folder(folder)
    return files, check_package(files)


def _manifest(files):
    return json.loads(files["plugin.json"])


def _declaration(manifest, point, ident):
    for entry in manifest.get("provides", {}).get(point, []):
        if entry["id"] == ident:
            return entry
    return None


def run_operation(files, operation_id, value, settings=None, folder=None):
    """Run one operation of a loaded package the way Sheetbase does, in this process."""
    manifest = _manifest(files)
    # A calculator is called the same way as an operation: values in, values out.
    declaration = _declaration(manifest, "operations", operation_id) or _declaration(
        manifest, "calculators", operation_id
    )
    if declaration is None:
        raise KeyError(f"This plugin has no operation called {operation_id}.")
    given = check_values(declaration["inputs"], value, "input")
    if settings is not None:
        # What an administrator sets in Settings → Plugins arrives as `_settings`.
        given = {**given, "_settings": settings}
    if "remote" in manifest:
        from .localrun import Fail, _target

        try:
            target = _target(manifest, folder, None)
        except Fail as error:
            raise KeyError(str(error)) from None
        result = target.call_operation(declaration["run"], given)
        return check_values(declaration["outputs"], result, "answer")
    host.install({k[len("python/"):]: v for k, v in files.items() if k.startswith("python/")})
    result = host.call_operation(declaration["run"], given)
    return check_values(declaration["outputs"], result, "answer")


def _near(*candidates):
    """The first of these that exists: the kit and the repository keep the helper's neighbours in different places."""
    here = os.path.dirname(os.path.abspath(__file__))
    for relative, marker in candidates:
        path = os.path.normpath(os.path.join(here, relative))
        if os.path.exists(os.path.join(path, marker) if marker else path):
            return path
    return None


def cmd_init(args):
    if args.list:
        for point, names in kind_names().items():
            print(f"{point:<24}--kind {', '.join(names)}")
        return 0
    if not args.folder:
        print("Name the folder to make: sheetbase-plugin init my-plugin [--kind block]", file=sys.stderr)
        return 2
    if args.language and args.language.lower() not in ("python", "py"):
        from .starters_remote import LANGUAGES, remote_starter_files, resolve_language

        language = resolve_language(args.language)
        if language is None:
            print(f"There is no starter in {args.language}. Choose from: python, {', '.join(LANGUAGES)}", file=sys.stderr)
            return 2
        if args.kind not in (None, "operation"):
            print("A starter in another language makes an operation for now; add other kinds to plugin.json by hand (see docs/development/plugins-any-language.md).", file=sys.stderr)
            return 2
        folder = args.folder
        if os.path.exists(folder) and os.listdir(folder):
            print(f"{folder} is not empty.", file=sys.stderr)
            return 1
        for path, text in remote_starter_files(language, folder, schema=_near(("plugin.schema.json", None))).items():
            full = os.path.join(folder, path)
            os.makedirs(os.path.dirname(full) or ".", exist_ok=True)
            with open(full, "w", encoding="utf-8") as handle:
                handle.write(text)
        print(f"Made {folder} ({language}). Next: cd {folder} and read README.md")
        return 0
    if args.kind is None:
        args.kind = "operation"
    point = resolve_kind(args.kind)
    if point is None:
        print(f"There is no plugin kind called {args.kind}. See them with: sheetbase-plugin init --list", file=sys.stderr)
        return 2
    folder = args.folder
    if os.path.exists(folder) and os.listdir(folder):
        print(f"{folder} is not empty.", file=sys.stderr)
        return 1
    tool = _near(("../../../plugin-ui", "build.mjs"), ("../plugin-ui", "build.mjs"))
    schema = _near(("plugin.schema.json", None))
    for path, text in starter_files(args.kind, folder, plugin_ui=tool, schema=schema).items():
        full = os.path.join(folder, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as handle:
            handle.write(text)
    print(f"Made {folder} (kind: {point}). Next: sheetbase-plugin dev {folder}")
    return 0


def cmd_validate(args):
    files, errors = _load(args.folder)
    if errors:
        for problem in errors:
            print(f"  ✗ {problem}")
        return 1
    manifest = _manifest(files)
    provides = manifest["provides"]
    count = sum(len(provides.get(key, [])) for key in provides)
    print(f"✓ {manifest['name']} {manifest['version']}: {count} contribution(s), {len(files)} file(s)")
    return 0


def cmd_run(args):
    files, errors = _load(args.folder)
    if errors:
        for problem in errors:
            print(f"  ✗ {problem}")
        return 1
    try:
        value = json.loads(args.input)
    except ValueError as error:
        print(f"--input is not valid JSON: {error}", file=sys.stderr)
        return 2
    try:
        settings = json.loads(args.settings) if args.settings else None
    except ValueError as error:
        print(f"--settings is not valid JSON: {error}", file=sys.stderr)
        return 2
    try:
        print(json.dumps(run_operation(files, args.operation, value, settings, args.folder), indent=2, sort_keys=True))
    except (ValueProblem, KeyError) as error:
        print(f"✗ {error.args[0] if isinstance(error, KeyError) else error}")
        return 1
    except Exception as error:  # the plugin's own refusal or crash
        from . import PluginError

        label = "refused" if isinstance(error, PluginError) else f"crashed ({type(error).__name__})"
        print(f"✗ The plugin {label}: {error}")
        return 1
    return 0


def run_examples(files, folder=None):
    """Run every example in ``plugin.json``. Returns (passed, failed, lines)."""
    from .localrun import run_all

    passed = failed = 0
    lines = []
    for index, outcome in enumerate(run_all(files, folder), start=1):
        label = f"{outcome['label']} #{index}"
        if outcome["ok"]:
            passed += 1
            lines.append(f"  ✓ {label} → {json.dumps(outcome['result'], sort_keys=True, default=str)}")
        else:
            failed += 1
            lines.append(f"  ✗ {label}: " + "; ".join(outcome["problems"]))
        for call in outcome["calls"]:
            lines.append(f"      asked the app: {call['call']} {json.dumps(call['arguments'], sort_keys=True, default=str)}")
        for note in outcome["notes"]:
            lines.append(f"      note: {note}")
    return passed, failed, lines


def _not_covered(files):
    from .localrun import coverage

    return coverage(files)


def cmd_test(args):
    files, errors = _load(args.folder)
    if errors:
        for problem in errors:
            print(f"  ✗ {problem}")
        return 1
    passed, failed, lines = run_examples(files, args.folder)
    print("\n".join(lines) or "  (no examples in plugin.json)")
    print(f"{passed} passed, {failed} failed")
    for point, ident in _not_covered(files):
        print(f"  · no example runs {point} {ident}. Add one: sheetbase-plugin try {point} {ident} --input '{{...}}' --save")
    return 1 if failed else 0


def _json_arg(text, flag):
    try:
        return json.loads(text)
    except ValueError as error:
        raise SystemExit(f"{flag} is not valid JSON: {error}")


def cmd_try(args):
    """Run one item of any kind on an input and say whether Sheetbase would accept the answer."""
    from .localrun import normalise, point_name, run_example

    files, errors = _load(args.folder)
    if errors:
        for problem in errors:
            print(f"  ✗ {problem}")
        return 1
    manifest = _manifest(files)
    point = point_name(args.kind)
    items = [e["id"] for e in manifest.get("provides", {}).get(point, [])]
    ident = args.id
    if ident is None:
        if len(items) != 1:
            print(f"✗ Which one? {point} in this plugin: {', '.join(items) or '(none)'}")
            return 1
        ident = items[0]
    given = args.input if args.input is not None else args.payload
    if given is not None:
        example = {"point": point, "id": ident, "input": _json_arg(given, "--input")}
        if args.kind in ("column-action",):
            example["input"].setdefault("action", ident)
        if args.host:
            example["host"] = _json_arg(args.host, "--host")
        if args.responses:
            example["responses"] = _json_arg(args.responses, "--responses")
    else:
        found = [
            e for e in manifest.get("examples", [])
            if normalise(e) == (point, ident) and "input" in e
        ]
        if not found:
            print(f"✗ No example for {point} {ident}. Give one with --input '{{...}}' (what Sheetbase would send).")
            return 1
        example = found[0]
    outcome = run_example(files, example, args.folder)
    print(json.dumps(outcome["result"], indent=2, sort_keys=True, default=str))
    for call in outcome["calls"]:
        print(f"  asked the app: {call['call']} {json.dumps(call['arguments'], sort_keys=True, default=str)}")
    for note in outcome["notes"]:
        print(f"  note: {note}")
    for problem in outcome["problems"]:
        print(f"  ✗ {problem}")
    if outcome["ok"] and args.save:
        saved = dict(example)
        if args.expect:
            saved["expect"] = outcome["result"]
        manifest.setdefault("examples", []).append(saved)
        with open(os.path.join(args.folder, "plugin.json"), "w", encoding="utf-8") as handle:
            json.dump(manifest, handle, indent=2)
            handle.write("\n")
        print("  saved as an example in plugin.json")
    return 0 if outcome["ok"] else 1


def cmd_install(args):
    """Send the plugin to a Sheetbase once. An administrator's token; the plugin stays off until it is reviewed there."""
    from . import live

    try:
        base = live.base_address(args.to)
        token = live.token_from(args.token, base, ["admin:write"])
        files, errors = _load(args.folder)
        if errors:
            for problem in errors:
                print(f"  ✗ {problem}")
            return 1
        mode = "check" if args.check else "install&acknowledge=1"
        answer = live.request(base, token, "POST", f"/api/plugins/install?mode={mode}", pack(files))
    except live.LinkError as error:
        print(f"✗ {error}")
        for problem in error.problems:
            print(f"  - {problem}")
        return 1
    plugin = answer["plugin"]
    for line in live._summary(plugin):
        print(f"  {line}")
    for line in live._warnings(plugin):
        print(f"  note: {line}")
    for line in live.key_lines(answer):
        print(f"  {line}")
    if args.check:
        print(f"✓ {plugin['name']} {plugin['version']} would install (nothing was stored)")
    else:
        print(f"✓ {plugin['name']} {plugin['version']} installed; it stays switched off until an administrator reviews it in Settings › Workspace › Plugins")
    return 0


def cmd_link(args):
    """Switch the live link on or off for the workspace of the token (administrators)."""
    from . import live

    try:
        base = live.base_address(args.to)
        token = live.token_from(args.token, base, ["admin:read"] if args.action == "status" else ["admin:write"])
        if args.action == "status":
            answer = live.request(base, token, "GET", "/api/plugins/dev-link")
        else:
            body = {"enabled": args.action == "on"}
            if args.action == "on":
                body["hours"] = args.hours
            answer = live.request(base, token, "POST", "/api/plugins/dev-link", body)
    except live.LinkError as error:
        print(f"✗ {error}")
        return 1
    link = answer["link"]
    if link["enabled"]:
        print(f"✓ The live link is on until {link['expiresAt']}")
    else:
        print("✓ The live link is off" + (f"; switched off {answer['switchedOff']} linked plugin(s)" if answer.get("switchedOff") else ""))
    return 0


def cmd_points(args):
    """List every kind of plugin point and how to try it here."""
    from .localrun import UI_POINTS, all_points, runs_locally

    manifest = {}
    if os.path.exists(os.path.join(args.folder, "plugin.json")):
        manifest = _manifest(read_folder(args.folder))
    for point in all_points():
        have = len(manifest.get("provides", {}).get(point, []))
        how = "preview serves it" if point in UI_POINTS else "try runs it"
        print(f"  {point:<22} {'✓' if runs_locally(point) else '✗'} {how}" + (f"   ({have} in this plugin)" if have else ""))
    return 0


def cmd_preview(args):
    from .preview import serve

    return serve(args.folder, args.port)


def cmd_pack(args):
    files, errors = _load(args.folder)
    if errors:
        for problem in errors:
            print(f"  ✗ {problem}")
        return 1
    manifest = _manifest(files)
    out = args.output or f"{manifest['id']}-{manifest['version']}.sbplugin"
    data = pack(files)
    with open(out, "wb") as handle:
        handle.write(data)
    print(f"✓ {out} ({len(data)} bytes). Upload it in Settings › Plugins.")
    _, failed, lines = run_examples(files, args.folder)
    if failed:
        print(f"! {failed} example(s) in plugin.json fail, so this plugin may not do what you expect:")
        print("\n".join(line for line in lines if "✗" in line))
        print("  Run: sheetbase-plugin test " + args.folder)
    return 0


def cmd_inspect(args):
    with open(args.package, "rb") as handle:
        files = unpack(handle.read())
    errors = check_package(files)
    for problem in errors:
        print(f"  ✗ {problem}")
    if not errors:
        manifest = _manifest(files)
        print(f"✓ {manifest['name']} {manifest['version']} ({manifest['id']})")
        for point, entries in manifest["provides"].items():
            for entry in entries:
                print(f"  - {point}: {entry['id']} — {entry['title']}")
    return 1 if errors else 0


def _stamp(folder):
    stamp = {}
    for root, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if d not in ("__pycache__", ".git", ".venv", "node_modules")]
        for name in names:
            full = os.path.join(root, name)
            try:
                stamp[full] = os.stat(full).st_mtime_ns
            except OSError:
                pass
    return stamp


def cmd_dev(args):
    """Check the plugin and run its examples, again each time a file changes; with --to, also send it live."""
    if args.to:
        from . import live

        try:
            base = live.base_address(args.to)
            return live.watch(args.folder, base, live.token_from(args.token, base, ["plugins:dev"]), once=args.once)
        except live.LinkError as error:
            print(f"✗ {error}", file=sys.stderr)
            return 2
    last = None
    while True:
        stamp = _stamp(args.folder)
        if stamp != last:
            last = stamp
            print(f"\n[{time.strftime('%H:%M:%S')}] checking {args.folder}")
            files, errors = _load(args.folder)
            if errors:
                for problem in errors:
                    print(f"  ✗ {problem}")
            else:
                _, failed, lines = run_examples(files, args.folder)
                print("\n".join(lines) or "  (no examples in plugin.json)")
                if failed == 0:
                    print("  Ready. Pack it with: sheetbase-plugin pack " + args.folder)
            sys.stdout.flush()
            if args.once:
                return 0
        time.sleep(0.5)


def _remote_options(args):
    """``--remote`` and ``--secret`` are for a plugin that runs at an address; they reach the run through the environment."""
    from . import remote as wire

    if getattr(args, "remote", None):
        os.environ[wire.URL_VARIABLE] = args.remote
    if getattr(args, "secret", None):
        os.environ[wire.SECRET_VARIABLE] = args.secret


def main(argv=None):
    parser = argparse.ArgumentParser(prog="sheetbase-plugin", description=__doc__)
    parser.add_argument("--version", action="version", version=__version__)
    sub = parser.add_subparsers(dest="command", required=True)

    init = sub.add_parser("init", help="make a small plugin of one kind to start from")
    init.add_argument("folder", nargs="?")
    init.add_argument("--kind", default=None, help="what the plugin adds, such as block, parser or hook (see --list)")
    init.add_argument("--language", default=None, help="write the plugin's code in another language, run at your own address: node or go (default: Python, run in Sheetbase)")
    init.add_argument("--list", action="store_true", help="list the kinds and stop")
    init.set_defaults(func=cmd_init)

    for name, func, help_text in (
        ("validate", cmd_validate, "check plugin.json and the files it points at"),
        ("test", cmd_test, "run the examples listed in plugin.json"),
        ("dev", cmd_dev, "check and run the examples again whenever a file changes"),
    ):
        command = sub.add_parser(name, help=help_text)
        command.add_argument("folder", nargs="?", default=".")
        command.set_defaults(func=func)
        if name == "dev":
            command.add_argument("--once", action="store_true", help="check once and stop")
            command.add_argument("--to", default=None, help="send it live to this Sheetbase (needs a plugins:dev token and the live link switched on)")
            command.add_argument("--token", default=None, help="personal token; default: the SHEETBASE_TOKEN environment variable")

    run = sub.add_parser("run", help="run one operation on an input")
    run.add_argument("operation")
    run.add_argument("--input", default="{}", help="the input as JSON")
    run.add_argument("--settings", default=None, help="the operation's settings as JSON, passed as _settings")
    run.add_argument("--folder", default=".")
    run.set_defaults(func=cmd_run)

    attempt = sub.add_parser("try", help="run one screen, column or action and check the answer")
    attempt.add_argument("kind", help="a point, such as checks, record-hooks or importers (sheetbase-plugin points lists them)")
    attempt.add_argument("id", nargs="?", help="the item's id; optional when the plugin has one")
    attempt.add_argument("--input", default=None, help="what Sheetbase would send, as JSON; default: the item's first example")
    attempt.add_argument("--payload", default=None, help=argparse.SUPPRESS)
    attempt.add_argument("--host", default=None, help="answers to host_call, as JSON: {\"sheetbase.search\": [...]}")
    attempt.add_argument("--responses", default=None, help="what a web service would answer a connector, publisher or channel, as JSON")
    attempt.add_argument("--save", action="store_true", help="keep this input as an example in plugin.json")
    attempt.add_argument("--expect", action="store_true", help="with --save, also keep the answer as the expected one")
    attempt.add_argument("--folder", default=".")
    attempt.set_defaults(func=cmd_try)

    install = sub.add_parser("install", help="send the plugin to a Sheetbase once (an administrator's token)")
    install.add_argument("folder", nargs="?", default=".")
    install.add_argument("--to", required=True, help="the address of your Sheetbase")
    install.add_argument("--token", default=None, help="personal token with admin:write; default: SHEETBASE_TOKEN")
    install.add_argument("--check", action="store_true", help="only check what it would add; store nothing")
    install.set_defaults(func=cmd_install)

    link = sub.add_parser("link", help="switch the live link of a test workspace on or off (administrators)")
    link.add_argument("action", choices=["on", "off", "status"])
    link.add_argument("--to", required=True, help="the address of your Sheetbase")
    link.add_argument("--token", default=None, help="personal token with admin:write; default: SHEETBASE_TOKEN")
    link.add_argument("--hours", type=int, default=24, help="how long it stays on, 1 to 720 (default 24)")
    link.set_defaults(func=cmd_link)

    points = sub.add_parser("points", help="list every kind of plugin point and how to try it")
    points.add_argument("folder", nargs="?", default=".")
    points.set_defaults(func=cmd_points)

    preview = sub.add_parser("preview", help="serve a local page to try screens, plugin pages and hooks")
    preview.add_argument("folder", nargs="?", default=".")
    preview.add_argument("--port", type=int, default=8765)
    preview.set_defaults(func=cmd_preview)

    packer = sub.add_parser("pack", help="make the .sbplugin file to upload")
    packer.add_argument("folder", nargs="?", default=".")
    packer.add_argument("-o", "--output")
    packer.set_defaults(func=cmd_pack)

    inspect = sub.add_parser("inspect", help="check a .sbplugin file and list what it adds")
    inspect.add_argument("package")
    inspect.set_defaults(func=cmd_inspect)

    for command in (sub.choices[name] for name in ("test", "dev", "run", "try")):
        command.add_argument("--remote", default=None, help="for a plugin that runs at an address: call this address instead, such as http://localhost:8080/sheetbase")
        command.add_argument("--secret", default=None, help="for a plugin that runs at an address: the signing key your service was started with (or set SHEETBASE_PLUGIN_SECRET, or put it in .env)")

    args = parser.parse_args(argv)
    _remote_options(args)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
