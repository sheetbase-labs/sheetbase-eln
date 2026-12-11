import { writeFileSync } from 'node:fs'

import {
  EVENT_REFERENCE_PATH,
  renderEventReference,
} from '../src/lib/event-reference'

const text = await renderEventReference()

writeFileSync(EVENT_REFERENCE_PATH, text)

process.stdout.write(`Wrote ${EVENT_REFERENCE_PATH}\n`)
