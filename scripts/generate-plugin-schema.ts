import { writeFileSync } from 'node:fs'

import {
  PLUGIN_SCHEMA_PATH,
  renderPluginSchema,
} from '../src/lib/extensions/plugin-reference'

writeFileSync(PLUGIN_SCHEMA_PATH, await renderPluginSchema())

process.stdout.write(`Wrote ${PLUGIN_SCHEMA_PATH}\n`)
