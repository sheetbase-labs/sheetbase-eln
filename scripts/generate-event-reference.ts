import { writeFileSync } from 'node:fs'

import {
  EVENT_REFERENCE_PATH,
  renderEventReference,
} from '../src/lib/event-reference'

writeFileSync(EVENT_REFERENCE_PATH, await renderEventReference())
process.stdout.write(`Wrote ${EVENT_REFERENCE_PATH}\n`)
