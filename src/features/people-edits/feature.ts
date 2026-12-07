import { defineFeature } from '../define'
import { PEOPLE_EDITS_OPERATIONS } from './operations'
import {
  COMMENT_DELETE_TOOL,
  COMMENT_EDIT_TOOL,
  GROUP_RENAME_TOOL,
} from './cards'

export const feature = defineFeature({
  name: 'people-edits',
  operations: PEOPLE_EDITS_OPERATIONS,
  assistantCardActions: {
    [COMMENT_EDIT_TOOL]: 'change a comment',
    [COMMENT_DELETE_TOOL]: 'delete a comment',
    [GROUP_RENAME_TOOL]: 'rename a group',
  },
  eventLabels: {
    'comment.edited': 'A comment is edited',
    'comment.deleted': 'A comment is deleted',
    'workspace.group.renamed': 'A group is renamed',
  },
})
