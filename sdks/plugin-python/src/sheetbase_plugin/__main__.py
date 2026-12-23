"""``python -m sheetbase_plugin`` runs the same command as ``sheetbase-plugin``."""
import sys

from .cli import main

sys.exit(main())
