import { z } from 'zod'

import type { JsonObject } from '#/lib/workspace-admin'

import type { LAB_SETUP_IMPORT_TOOL, LAB_SETUP_SUBMIT_TOOL } from './operations'

export type LabSetupProposeToolName =
  typeof LAB_SETUP_IMPORT_TOOL | typeof LAB_SETUP_SUBMIT_TOOL

export const proposeLabSetupImportSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  file: z
    .string()
    .min(1)
    .max(200)
    .describe(
      'The attached setup file: F1, F2 ..., its id or words from its name.',
    ),
})

export const proposeLabSetupSubmitSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
})

export const previewLabSetupSchema = z.strictObject({
  file: z
    .string()
    .min(1)
    .max(200)
    .describe(
      'The attached setup file: F1, F2 ..., its id or words from its name.',
    ),
})

export type LabSetupAction =
  { kind: 'lab_setup.import'; setup: JsonObject } | { kind: 'lab_setup.submit' }

export function isLabSetupAction(action: {
  kind: string
}): action is LabSetupAction {
  return (
    action.kind === 'lab_setup.import' || action.kind === 'lab_setup.submit'
  )
}
