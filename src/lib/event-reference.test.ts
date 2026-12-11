// @vitest-environment node
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { EVENT_CATALOGUE } from './event-catalogue'
import { EVENT_REFERENCE_PATH, renderEventReference } from './event-reference'

describe('docs/api/event-reference.md', () => {
  const written = readFileSync(EVENT_REFERENCE_PATH, 'utf8')

  it('is the catalogue as it stands: run `pnpm docs:events` after changing an event', async () => {
    expect(written).toBe(await renderEventReference())
  })

  it('names every event the catalogue holds, so the docs cannot leave one out', () => {
    for (const entry of EVENT_CATALOGUE)
      expect(written, entry.name).toContain(`\`${entry.name}\``)
  })

  it('is linked from the catalogue page', () => {
    expect(readFileSync('docs/api/event-catalogue.md', 'utf8')).toContain(
      '(event-reference.md)',
    )
  })

  it('shows the events the catalogue page does not walk through', () => {
    for (const name of [
      'study.task.created',
      'study.deliverable.updated',
      'comment.created',
      'sheet.created',
      'milestone_template.applied',
    ])
      expect(written).toContain(`\`${name}\``)
  })
})
