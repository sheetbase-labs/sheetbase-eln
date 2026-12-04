import { parseArgs } from 'node:util'

import {
  backfillFileText,
  connectForBackfill,
} from '../src/lib/file-text-backfill.server'

const { values } = parseArgs({ options: { force: { type: 'boolean' } } })
const conn = await connectForBackfill()

try {
  const result = await backfillFileText(conn, undefined, {
    force: values.force ?? false,
  })

  console.log(JSON.stringify(result))
} finally {
  await conn.end()
}
