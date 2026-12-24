import { describe, expect, it } from 'vitest'

import { MAX_CONNECTOR_IMPORT_ROWS, importLimitsFromConfig } from './types'

describe('connector import limits', () => {
  it('never lets a config ask for more rows than the maximum, for any adapter', () => {
    for (const adapter of ['postgres', 'trino', 's3']) {
      expect(
        importLimitsFromConfig({ adapter, import_rows: 100_000 }).importRows,
      ).toBe(MAX_CONNECTOR_IMPORT_ROWS)
    }
  })

  it('uses the maximum when the config sets no limit and keeps a smaller one', () => {
    expect(importLimitsFromConfig({}).importRows).toBe(
      MAX_CONNECTOR_IMPORT_ROWS,
    )
    expect(importLimitsFromConfig({ import_rows: 500 }).importRows).toBe(500)
  })
})
