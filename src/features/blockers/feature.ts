import { defineFeature } from '../define'
import { BLOCKERS_READ_TOOL } from './tool'

export const feature = defineFeature({
  name: 'blockers',
  assistantReadTools: [BLOCKERS_READ_TOOL],
})
