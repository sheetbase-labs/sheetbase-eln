import { z } from 'zod'

import type { RpcCardAction } from '#/lib/assistant-admin-cards'

export const COMMENT_EDIT_TOOL = 'sheetbase.comment.edit'
export const COMMENT_DELETE_TOOL = 'sheetbase.comment.delete'
export const GROUP_RENAME_TOOL = 'sheetbase.group.rename'

export const PEOPLE_EDITS_PROPOSE_TOOL_NAMES: readonly string[] = [
  COMMENT_EDIT_TOOL,
  COMMENT_DELETE_TOOL,
  GROUP_RENAME_TOOL,
]

export type PeopleEditsProposeToolName =
  | typeof COMMENT_EDIT_TOOL
  | typeof COMMENT_DELETE_TOOL
  | typeof GROUP_RENAME_TOOL

export const PEOPLE_EDITS_RPC = {
  'people_edits.edit_comment': 'edit_comment',
  'people_edits.delete_comment': 'delete_comment',
  'people_edits.rename_group': 'rename_workspace_group',
} as const

export type PeopleEditsAction = RpcCardAction<keyof typeof PEOPLE_EDITS_RPC>

const ACTIONS: ReadonlySet<string> = new Set(Object.keys(PEOPLE_EDITS_RPC))

export function isPeopleEditsAction(action: {
  kind: string
}): action is PeopleEditsAction {
  return ACTIONS.has(action.kind)
}

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

export const proposeCommentEditSchema = z.strictObject({
  title,
  summary,
  record: z
    .string()
    .min(1)
    .max(200)
    .describe('The notebook the comment is on, by identifier or title.'),
  comment: z
    .string()
    .min(1)
    .max(200)
    .describe('Some words of one of the person’s own comments there.'),
  body: z.string().min(1).max(8_000).describe('The new words.'),
})

export const proposeCommentDeleteSchema = z.strictObject({
  title,
  summary,
  record: z
    .string()
    .min(1)
    .max(200)
    .describe('The notebook the comment is on, by identifier or title.'),
  comment: z
    .string()
    .min(1)
    .max(200)
    .describe('Some words of the comment to delete.'),
})

export const proposeGroupRenameSchema = z.strictObject({
  title,
  summary,
  group: z.string().min(1).max(120).describe('The group, by its name.'),
  name: z.string().min(1).max(120).describe('Its new name.'),
})
