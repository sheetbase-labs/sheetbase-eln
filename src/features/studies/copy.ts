export const copy = {
  cards: {
    create: {
      apply: 'Start study',
      applying: 'Starting…',
      applied: 'Study started',
    },
    edit: { apply: 'Save changes', applying: 'Saving…', applied: 'Saved' },
    addExperiment: {
      apply: 'Add experiment',
      applying: 'Adding…',
      applied: 'Experiment added',
    },
    addProject: {
      apply: 'Add project',
      applying: 'Adding…',
      applied: 'Project added',
    },
    snapshot: {
      apply: 'Keep snapshot',
      applying: 'Keeping…',
      applied: 'Snapshot kept',
    },
    addWorkstream: {
      apply: 'Add workstream',
      applying: 'Adding…',
      applied: 'Workstream added',
    },
    moveDue: {
      apply: 'Move due date',
      applying: 'Moving…',
      applied: 'Due date moved',
    },
    share: { apply: 'Save sharing', applying: 'Saving…', applied: 'Saved' },
    addDependency: {
      apply: 'Add dependency',
      applying: 'Adding…',
      applied: 'Dependency added',
    },
    removeDependency: {
      apply: 'Remove dependency',
      applying: 'Removing…',
      applied: 'Dependency removed',
    },
    book: { apply: 'Book', applying: 'Booking…', applied: 'Booked' },
    unbook: {
      apply: 'Remove booking',
      applying: 'Removing…',
      applied: 'Booking removed',
    },
    owner: { apply: 'Set owner', applying: 'Saving…', applied: 'Owner set' },
    removeCondition: {
      apply: 'Remove condition',
      applying: 'Removing…',
      applied: 'Condition removed',
    },
    reorder: {
      apply: 'Reorder',
      applying: 'Reordering…',
      applied: 'Reordered',
    },
    attach: {
      apply: 'Attach evidence',
      applying: 'Attaching…',
      applied: 'Evidence attached',
    },
  },
} as const
