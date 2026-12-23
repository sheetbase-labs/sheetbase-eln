import { z } from 'zod'

import type { JsonObject } from '#/lib/workspace-admin'

import type { LAB_SETUP_IMPORT_TOOL } from './operations'

export type LabSetupProposeToolName = typeof LAB_SETUP_IMPORT_TOOL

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

export const previewLabSetupSchema = z.strictObject({
  file: z
    .string()
    .min(1)
    .max(200)
    .describe(
      'The attached setup file: F1, F2 ..., its id or words from its name.',
    ),
})

export type LabSetupAction = {
  kind: 'lab_setup.import'
  setup: JsonObject
}

export function isLabSetupAction(action: {
  kind: string
}): action is LabSetupAction {
  return action.kind === 'lab_setup.import'
}
