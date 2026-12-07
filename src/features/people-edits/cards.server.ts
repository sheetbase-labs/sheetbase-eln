import type { ProviderToolDef } from '#/lib/ai-providers/types'
import {
  NOTE,
  adminCard,
  fail,
  findGroup,
} from '#/lib/assistant-admin-cards.server'
import { invalid, likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'

import type { FeatureProposalOutcome, ToolArguments } from '../define.server'
import {
  COMMENT_DELETE_TOOL,
  COMMENT_EDIT_TOOL,
  GROUP_RENAME_TOOL,
  PEOPLE_EDITS_PROPOSE_TOOL_NAMES,
  proposeCommentDeleteSchema,
  proposeCommentEditSchema,
  proposeGroupRenameSchema,
} from './cards'
import type { PeopleEditsProposeToolName } from './cards'

const MEMBERS = '/settings/workspace/members'

export function isPeopleEditsProposalTool(
  name: string,
): name is PeopleEditsProposeToolName {
  return PEOPLE_EDITS_PROPOSE_TOOL_NAMES.includes(name)
}

export function peopleEditsProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      COMMENT_EDIT_TOOL,
      `Propose changing the words of one of the person's own comments on a notebook. It shows as edited. ${NOTE}`,
      proposeCommentEditSchema,
    ),
    toolDef(
      COMMENT_DELETE_TOOL,
      `Propose deleting a comment on a notebook. The thread keeps its place and replies stay. Ask first if the person has not clearly said so. ${NOTE}`,
      proposeCommentDeleteSchema,
    ),
    toolDef(
      GROUP_RENAME_TOOL,
      `Propose renaming a group of people. Its members and the access it gives stay. ${NOTE}`,
      proposeGroupRenameSchema,
    ),
  ]
}

interface RecordRow {
  id: string
  identifier: string
  title: string
}

interface CommentRow {
  id: string
  body: string
  author_user_id: string | null
  deleted_at: string | null
}

async function findNotebook(
  client: DataClient,
  text: string,
): Promise<Lookup<RecordRow>> {
  const like = likeValue(text)

  const rows = await client.list<RecordRow>(
    'records',
    `?deleted_at=is.null&or=(identifier.ilike.${like},title.ilike.${like})&select=id,identifier,title&order=updated_at.desc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'record',
    (row) => `${row.identifier} ${row.title}`,
    (row) =>
      row.identifier.toLowerCase() === lower ||
      row.title.toLowerCase() === lower,
  )
}

async function findComment(
  client: DataClient,
  recordId: string,
  words: string,
  authorId: string | null,
): Promise<Lookup<CommentRow>> {
  const rows = await client.rpc<CommentRow[]>('record_comments', {
    p_record_id: recordId,
  })

  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)

  const matches = rows.filter(
    (row) =>
      !row.deleted_at &&
      (authorId === null || row.author_user_id === authorId) &&
      wanted.every((word) => row.body.toLowerCase().includes(word)),
  )

  return pick(
    matches,
    words,
    'comment',
    (row) => `"${row.body.slice(0, 60)}"`,
    () => false,
  )
}

export async function buildPeopleEditsProposal(
  name: PeopleEditsProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  const { client, userId } = context

  switch (name) {
    case COMMENT_EDIT_TOOL: {
      const parsed = proposeCommentEditSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const record = await findNotebook(client, input.record)

      if (!record.ok) return fail(record.message)

      const comment = await findComment(
        client,
        record.value.id,
        input.comment,
        userId,
      )

      if (!comment.ok) return fail(comment.message)

      return adminCard(input, {
        tool: name,
        target: `${record.value.identifier} · Comment`,
        deepLink: `/records/${record.value.id}`,
        changes: [
          {
            label: 'Comment',
            before: comment.value.body,
            after: input.body.trim(),
          },
        ],
        action: {
          kind: 'people_edits.edit_comment',
          params: {
            p_comment_id: comment.value.id,
            p_body: input.body.trim(),
            p_mentions: [],
          },
          openHref: `/records/${record.value.id}`,
        },
      })
    }

    case COMMENT_DELETE_TOOL: {
      const parsed = proposeCommentDeleteSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const record = await findNotebook(client, input.record)

      if (!record.ok) return fail(record.message)

      const comment = await findComment(
        client,
        record.value.id,
        input.comment,
        null,
      )

      if (!comment.ok) return fail(comment.message)

      return adminCard(input, {
        tool: name,
        target: `${record.value.identifier} · Comment`,
        deepLink: `/records/${record.value.id}`,
        changes: [
          { label: 'Comment', before: comment.value.body, after: 'Deleted' },
        ],
        action: {
          kind: 'people_edits.delete_comment',
          params: { p_comment_id: comment.value.id },
          openHref: `/records/${record.value.id}`,
        },
      })
    }

    case GROUP_RENAME_TOOL: {
      const parsed = proposeGroupRenameSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const group = await findGroup(client, input.group)

      if (!group.ok) return fail(group.message)

      return adminCard(input, {
        tool: name,
        target: group.value.name,
        deepLink: MEMBERS,
        changes: [
          { label: 'Name', before: group.value.name, after: input.name.trim() },
        ],
        action: {
          kind: 'people_edits.rename_group',
          params: { p_group_id: group.value.id, p_name: input.name.trim() },
          openHref: MEMBERS,
        },
      })
    }
  }
}
