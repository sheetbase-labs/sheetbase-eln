import { WEBHOOK_SSE_PIPELINE, defineFeature } from '../define'

export const feature = defineFeature({
  name: 'eln-import',
  events: [
    {
      name: 'eln.imported',
      family: 'import',
      summary: 'Notebooks from another ELN were imported from a .eln archive.',
      producer: { entityType: 'eln_import', operation: 'create' },
      wireName: 'eln.imported',
      status: 'stable',
      introducedIn: 'eln-import-01',
      consumers: WEBHOOK_SSE_PIPELINE,
      notes:
        'Payload carries `importId`, `projectId`, `experimentIds`, `experiments`, `files` and `warnings` (the counts). Each imported experiment also sends `record.created`.',
    },
  ],
  eventLabels: { 'eln.imported': 'Notebooks are imported from another ELN' },
  notExposed: {
    record_eln_import:
      'Written by the import route after it has made the experiments, so the event names experiments that really exist; callers import with POST /api/import/eln or the assistant and MCP.',
  },
  assistantProposeTools: ['sheetbase.eln.import'],
  assistantCardActions: {
    'sheetbase.eln.import': 'import notebooks from another ELN',
  },
})
