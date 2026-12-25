import { expect, it } from 'vitest'

import { readMoveFile } from './files'

it('reads an export longer than one import takes, so the move can plan it', async () => {
  const lines = Array.from({ length: 5_000 }, (_, i) => `S${i},${i}`)
  const csv = `Sample,Reading\n${lines.join('\n')}\n`
  const file = new File([csv], 'samples.csv', { type: 'text/csv' })

  expect((await readMoveFile(file)).rows).toHaveLength(5_000)
})
