/** Words for the record workflow cards and the status menu, read as `t('features.recordWorkflows.…')`. */
export const copy = {
  cards: {
    moveRecord: {
      apply: 'Move record',
      applying: 'Moving…',
      applied: 'Record moved',
    },
  },
  menu: {
    label: 'Change status',
    workflow: '{kind} workflow',
    current: 'Current',
    setByReview: 'Set by review',
    setByReturn: 'Set by review',
    setByApproval: 'Set by approval',
    setBySignature: 'Set by signature',
    editWorkflow: 'Edit the workflow',
    moved: 'Moved to {status}',
    moveFailed: 'Couldn’t change the status',
    reasonTitle: 'Why is it moving to {status}?',
    reasonDescription:
      'The reason is kept with the change, in the record’s history.',
    reasonLabel: 'Reason',
    reasonConfirm: 'Move to {status}',
    category: {
      not_started: 'Not started',
      active: 'Active',
      in_review: 'In review',
      done: 'Done',
      cancelled: 'Cancelled',
    },
    rules: {
      needsReview:
        'Finishing needs a review. Whoever reviews it moves it to done.',
      needsSignature: 'The approval is signed, which locks the record.',
      free: 'Move it to any status. Nothing needs a review or a signature.',
    },
  },
} as const
