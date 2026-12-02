import { describe, expect, it } from 'vitest'

import { pipelineActionsFrom } from '../operations/descriptor'
import { CORE_OPERATIONS } from '../operations/registry'
import { PIPELINE_ACTIONS } from './actions'

describe('the built-in pipeline actions the browser reads', () => {
  it('match the operation declarations', () => {
    // Out of date? Run `pnpm exec tsx scripts/generate-browser-lists.ts`.
    expect(PIPELINE_ACTIONS).toEqual(pipelineActionsFrom(CORE_OPERATIONS))
  })
})
