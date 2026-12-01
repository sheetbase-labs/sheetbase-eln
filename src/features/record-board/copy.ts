/** Words for the board view of a record list, read as `t('features.recordBoard.…')`. */
export const copy = {
  view: {
    label: 'View',
    table: 'Table',
    board: 'Board',
  },
  board: {
    label: '{kind} board',
    loadFailed: 'board',
    empty: 'Nothing here',
    count: '{count} in {status}',
    showMore: 'Show {count} more',
    editWorkflow: 'Edit the workflow',
    noWorkflow: 'These records have no workflow, so there is no board.',
    columnLabel: '{status}, {count}',
    categoryLabel: '{category}',
  },
  card: {
    moveTo: 'Move to…',
    move: 'Move {ref}',
    locked: 'Locked: amend it to change it',
    moving: 'Moving…',
    dragHint: 'Drag to another column to change its status',
  },
  guard: {
    review: {
      title: 'Approval comes from a review',
      body: '{ref} can’t go straight to {status}. Send it for review and a reviewer moves it on.',
      action: 'Send for review',
    },
    reviewSets: {
      title: 'A review sets this status',
      body: '{ref} gets to {status} when it is sent for review.',
      action: 'Send for review',
    },
    reviewOnly: {
      title: 'A reviewer decides',
      body: '{ref} is already in review. The reviewer moves it to {status}.',
    },
    return: {
      title: 'A reviewer returns records',
      body: '{ref} gets to {status} when a reviewer sends it back.',
    },
    signature: {
      title: 'Signing sets this status',
      body: '{ref} gets to {status} when it is signed.',
      action: 'Open {ref}',
    },
    notAllowed: {
      title: 'Not from here',
      body: '{ref} can’t move from {from} to {status}.',
    },
    unknown: {
      title: 'No longer a status',
      body: 'The workflow no longer has {status}. Move {ref} to one of its statuses.',
    },
    dismiss: 'Dismiss',
  },
  moved: '{ref} moved to {status}',
  started: '{ref} started',
} as const
