import { defineOperations, input } from '#/lib/operations/descriptor'

import {
  COMMENT_DELETE_TOOL,
  COMMENT_EDIT_TOOL,
  GROUP_RENAME_TOOL,
} from './cards'

export const PEOPLE_EDITS_OPERATIONS = defineOperations([
  {
    name: 'edit_comment',
    label: 'Change a comment',
    summary: 'Change a comment you wrote',
    description:
      'Replaces the words of a comment. Only the person who wrote it can; the comment shows as edited. Returns the comment. Sends `comment.edited`.',
    kind: 'write',
    inputs: [
      input('p_comment_id', 'uuid'),
      input('p_body', 'text'),
      {
        ...input('p_mentions', 'text[]', false),
        description: 'People to notify, as user ids.',
      },
    ],
    assistant: { tool: COMMENT_EDIT_TOOL },
    pipeline: {},
    events: [
      {
        name: 'comment.edited',
        family: 'record',
        summary: 'A comment was edited.',
        producer: { entityType: 'comment', operation: 'update' },
      },
    ],
  },
  {
    name: 'delete_comment',
    label: 'Delete a comment',
    summary: 'Delete a comment',
    description:
      'Replaces a comment with "This comment was deleted." so replies under it still read. The person who wrote it or a workspace administrator can. Sends `comment.deleted`.',
    kind: 'write',
    inputs: [input('p_comment_id', 'uuid')],
    assistant: { tool: COMMENT_DELETE_TOOL },
    pipeline: {},
    events: [
      {
        name: 'comment.deleted',
        family: 'record',
        summary: 'A comment was deleted.',
        producer: { entityType: 'comment', operation: 'delete' },
      },
    ],
  },
  {
    name: 'rename_workspace_group',
    label: 'Rename a group',
    summary: 'Rename a group',
    description:
      'Gives a group a new name; its members and the access it gives stay. Needs members access. Returns the group. Sends `workspace.group.renamed`.',
    kind: 'write',
    inputs: [input('p_group_id', 'uuid'), input('p_name', 'text')],
    result: 'row:workspace_groups',
    assistant: { tool: GROUP_RENAME_TOOL },
    pipeline: {},
    events: [
      {
        name: 'workspace.group.renamed',
        family: 'people',
        summary: 'A group was renamed.',
        producer: { entityType: 'workspace_group', operation: 'update' },
      },
    ],
  },
])
