export const copy = {
  cards: {
    start: {
      apply: 'Start in the background',
      applying: 'Starting…',
      applied: 'Started',
    },
    stop: { apply: 'Stop it', applying: 'Stopping…', applied: 'Stopped' },
    undo: { apply: 'Undo it', applying: 'Undoing…', applied: 'Undoing' },
    retry: {
      apply: 'Try the failures again',
      applying: 'Starting…',
      applied: 'Trying again',
    },
  },
} as const
