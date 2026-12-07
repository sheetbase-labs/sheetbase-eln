import { z } from 'zod'

import { cardWords } from '#/lib/assistant-call-cards'
import type { RpcCardAction } from '#/lib/assistant-call-cards'

export const LAB_EDITS_CARDS = {
  'instrument.update': {
    tool: 'sheetbase.instrument.update',
    rpc: 'update_instrument',
  },
  'resource.update': {
    tool: 'sheetbase.resource.update',
    rpc: 'update_calendar_resource',
  },
  'resource.archive': {
    tool: 'sheetbase.resource.archive',
    rpc: 'set_calendar_resource_archived',
  },
  'recurring.update': {
    tool: 'sheetbase.recurring.update',
    rpc: 'update_recurring_schedule',
  },
} as const

export type LabEditsKind = keyof typeof LAB_EDITS_CARDS

export type LabEditsProposeToolName =
  (typeof LAB_EDITS_CARDS)[LabEditsKind]['tool']

export type LabEditsAction = RpcCardAction<LabEditsKind>

export const LAB_EDITS_PROPOSE_TOOL_NAMES: readonly string[] = Object.values(
  LAB_EDITS_CARDS,
).map((card) => card.tool)

const blankClears = 'Leave out to keep it as it is; an empty string clears it.'

export const labEditsSchemas = {
  instrumentUpdate: z.strictObject({
    ...cardWords,
    instrument: z
      .string()
      .min(1)
      .max(200)
      .describe('The instrument, by name or INS number.'),
    name: z.string().min(1).max(200).optional(),
    instrumentType: z
      .enum(['qpcr', 'sequencer', 'spectrophotometer', 'other'])
      .optional(),
    vendor: z.string().max(200).optional().describe(`The make. ${blankClears}`),
    model: z.string().max(200).optional().describe(blankClears),
    serialNumber: z.string().max(200).optional().describe(blankClears),
    location: z.string().max(200).optional().describe(blankClears),
  }),
  resourceUpdate: z.strictObject({
    ...cardWords,
    resource: z
      .string()
      .min(1)
      .max(200)
      .describe('The room, hood or bench, by name or code.'),
    name: z.string().min(1).max(200).optional(),
    code: z.string().min(1).max(100).optional(),
    resourceType: z.enum(['room', 'equipment']).optional(),
    location: z.string().max(200).optional().describe(blankClears),
    capacity: z.number().int().positive().max(1000).optional(),
    timezone: z.string().max(60).optional(),
  }),
  resourceArchive: z.strictObject({
    ...cardWords,
    resource: z
      .string()
      .min(1)
      .max(200)
      .describe('The room, hood or bench, by name or code.'),
    archived: z
      .boolean()
      .default(true)
      .describe('True to put it away, false to bring it back.'),
  }),
  recurringUpdate: z.strictObject({
    ...cardWords,
    schedule: z
      .string()
      .min(1)
      .max(200)
      .describe('The repeating booking or experiment, by its title.'),
    newTitle: z.string().min(1).max(200).optional(),
    frequency: z.enum(['daily', 'weekly', 'monthly', 'offsets']).optional(),
    every: z
      .number()
      .int()
      .min(1)
      .max(52)
      .optional()
      .describe('Every this many days, weeks or months.'),
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .optional()
      .describe('Weekly only: 1 is Monday, 7 is Sunday.'),
    endsOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe('The last day it can run, YYYY-MM-DD.'),
    maxRuns: z.number().int().min(1).max(1000).optional(),
    noEnd: z
      .boolean()
      .optional()
      .describe('True to remove the end date and the count.'),
    startTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/)
      .optional()
      .describe('Bookings only: HH:MM.'),
    endTime: z
      .string()
      .regex(/^\d{2}:\d{2}$/)
      .optional()
      .describe('Bookings only: HH:MM.'),
    notes: z.string().max(2000).optional().describe(blankClears),
  }),
}

const KINDS: readonly string[] = Object.keys(LAB_EDITS_CARDS)

export function isLabEditsAction(action: {
  kind: string
}): action is LabEditsAction {
  return KINDS.includes(action.kind)
}
