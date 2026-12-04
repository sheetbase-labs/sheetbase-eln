import { describe, expect, it } from 'vitest'

import { pipelineActionsFrom } from '../operations/descriptor'
import { CORE_OPERATIONS } from '../operations/registry'
import { PIPELINE_ACTIONS } from './actions'

describe('the built-in pipeline actions the browser reads', () => {
  it('match the operation declarations', () => {
    expect(PIPELINE_ACTIONS).toEqual(pipelineActionsFrom(CORE_OPERATIONS))
  })
})
