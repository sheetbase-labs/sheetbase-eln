import { z } from 'zod'

export const ELN_IMPORT_TOOL = 'sheetbase.eln.import'

export type ElnImportProposeToolName = typeof ELN_IMPORT_TOOL

export const elnImportSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  project: z
    .string()
    .min(1)
    .max(200)
    .describe('The project to import into, by key or name.'),
  file: z
    .string()
    .min(1)
    .max(200)
    .describe(
      'The uploaded .eln archive, by file ID such as FIL-0012 or by name.',
    ),
})

export type ElnImportAction = {
  kind: 'eln.import'
  projectId: string
  fileRecordId: string
}

const KINDS: readonly string[] = ['eln.import']

export function isElnImportAction(action: {
  kind: string
}): action is ElnImportAction {
  return KINDS.includes(action.kind)
}
