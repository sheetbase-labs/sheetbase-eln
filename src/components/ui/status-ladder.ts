import type { Tone } from '#/components/ui/status'

/**
 * The one meaning of each dot. Every kind maps its own states onto these
 * tones, and Help draws this same list, so a dot never changes meaning
 * between pages.
 */
export const statusLadder: readonly {
  tone: Tone
  name: string
  meaning: string
}[] = [
  { tone: 'draft', name: 'Not started', meaning: 'Draft, planned, queued' },
  { tone: 'progress', name: 'Active', meaning: 'Being worked on or running' },
  { tone: 'review', name: 'Waiting', meaning: 'Waiting on someone else' },
  { tone: 'warn', name: 'Needs attention', meaning: 'On hold, returned, due' },
  { tone: 'ok', name: 'Done', meaning: 'Approved, complete, healthy' },
  { tone: 'bad', name: 'Problem', meaning: 'Failed, rejected, overdue' },
  { tone: 'stored', name: 'Ended', meaning: 'Closed, archived, used up' },
  { tone: 'none', name: 'No state', meaning: 'Stored, unknown, nothing due' },
]
