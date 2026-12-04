import { defineFeature } from '../define'
import {
  EXPERIMENT_EDITS_CARD_ACTIONS,
  EXPERIMENT_EDITS_PROPOSE_TOOL_NAMES,
} from './cards'

export const feature = defineFeature({
  name: 'experiment-edits',
  assistantProposeTools: EXPERIMENT_EDITS_PROPOSE_TOOL_NAMES,
  assistantCardActions: EXPERIMENT_EDITS_CARD_ACTIONS,
})
