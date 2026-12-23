import hostSource from '../../../sdks/plugin-python/src/sheetbase_plugin/host.py?raw'
import uiSource from '../../../sdks/plugin-python/src/sheetbase_plugin/ui.py?raw'
import typesSource from '../../../sdks/plugin-python/src/sheetbase_plugin/types.py?raw'
import storeSource from '../../../sdks/plugin-python/src/sheetbase_plugin/store.py?raw'
import initSource from '../../../sdks/plugin-python/src/sheetbase_plugin/__init__.py?raw'

export function pluginStatement(files: Record<string, string>): string {
  const modules = Object.fromEntries([
    ['sheetbase_plugin/__init__.py', initSource],
    ['sheetbase_plugin/host.py', hostSource],
    ['sheetbase_plugin/ui.py', uiSource],
    ['sheetbase_plugin/types.py', typesSource],
    ['sheetbase_plugin/store.py', storeSource],
  ])

  for (const [path, source] of Object.entries(files)) {
    if (path.startsWith('python/'))
      modules[path.slice('python/'.length)] = source
  }

  const literal = JSON.stringify(JSON.stringify(modules))

  return `import json as _json

_FILES = _json.loads(${literal})
_host = {}
exec(compile(_FILES["sheetbase_plugin/host.py"], "sheetbase_plugin/host.py", "exec"), _host)
_host["install"](_FILES)


def transform(inputs, parameters):
    kind = parameters["kind"]
    if kind == "analysis":
        return _host["call_analysis"](parameters["entry"], inputs["data"])
    if kind == "screen":
        return [_host["call_screen"](parameters["entry"], parameters["input"])]
    if kind == "column":
        return [_host["call_column"](parameters["entry"], inputs["data"])]
    if kind == "action":
        return [_host["call_action"](parameters["entry"], parameters["input"])]
    if kind == "step":
        return _host["call_step"](parameters["entry"], inputs, parameters["input"])
    if kind == "rows":
        return _host["call_rows"](parameters["entry"], parameters["input"])
    if kind == "file-rows":
        return _host["call_file_rows"](parameters["entry"], parameters["input"])
    if kind == "file-value":
        return _host["call_file_value"](parameters["entry"], parameters["input"])
    if kind == "export":
        return _host["call_export"](parameters["entry"], inputs["data"], parameters["input"], parameters["encoding"])
    if kind == "check":
        return _host["call_check"](parameters["entry"], inputs["data"])
    return [_host["call_operation"](parameters["entry"], parameters["input"])]
`
}
