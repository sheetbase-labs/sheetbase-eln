"""Installing a plugin must cope with a module that imports others when asked about an attribute."""
import sys
import types

from sheetbase_plugin import host


def test_install_survives_a_lazy_module_that_changes_sys_modules():
    lazy = types.ModuleType("lazy_probe_module")

    def getattr_(name):
        # What a lazily loading library does: asking for an attribute imports something.
        sys.modules.setdefault("lazy_probe_extra_" + name, types.ModuleType("x"))
        raise AttributeError(name)

    lazy.__getattr__ = getattr_
    sys.modules["lazy_probe_module"] = lazy
    try:
        host.install({"ops.py": "def f(input):\n    return {}\n"})
    finally:
        sys.modules.pop("lazy_probe_module", None)
        for name in [n for n in sys.modules if n.startswith("lazy_probe_extra_")]:
            del sys.modules[name]
