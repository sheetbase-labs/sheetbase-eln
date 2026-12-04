import { defineFeature } from '../define'

export const ATTACHMENT_READ_TOOL = 'sheetbase.attachment.read'

export const feature = defineFeature({
  name: 'lab-files',
  assistantReadTools: [ATTACHMENT_READ_TOOL],
})
