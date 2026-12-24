import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import type { ExperimentPart } from '#/lib/experiment-parts'
import type { NotebookBlock } from '#/lib/notebook-data'
import { guessPartDone, guessStepDone } from './step-guess'

const key = ['blocks'] as const

const block = (id: string, completed = false): NotebookBlock => ({
  id,
  recordId: 'r1',
  type: 'procedure_step',
  payload: { text: id, completed },
  payloadSchemaVersion: 1,
  order: 0,
  version: 1,
})

describe('guessStepDone', () => {
  it('shows only that step done, and undo puts the rows back', () => {
    const client = new QueryClient()
    client.setQueryData(key, [block('a'), block('b')])

    const guessed = guessStepDone(client, key, 'a', true, () => 'now')
    const shown = client.getQueryData<NotebookBlock[]>(key) ?? []

    expect(shown[0]?.payload).toMatchObject({
      completed: true,
      completedAt: 'now',
    })
    expect(shown[1]?.payload).toMatchObject({ completed: false })

    guessed.undo()

    expect(
      client.getQueryData<NotebookBlock[]>(key)?.[0]?.payload,
    ).toMatchObject({ completed: false })
  })

  it('leaves a newer fetch alone when undoing', () => {
    const client = new QueryClient()
    client.setQueryData(key, [block('a')])

    const guessed = guessStepDone(client, key, 'a', true)
    client.setQueryData(key, [block('a', true), block('c')])
    guessed.undo()

    expect(client.getQueryData<NotebookBlock[]>(key)).toHaveLength(2)
  })

  it('does nothing before the rows have loaded', () => {
    const client = new QueryClient()

    guessStepDone(client, key, 'a', true).undo()

    expect(client.getQueryData(key)).toBeUndefined()
  })
})

describe('guessPartDone', () => {
  it('marks the part complete and undo clears it', () => {
    const client = new QueryClient()

    // SAFETY: only the fields the guess reads are filled.
    const part = { id: 'p1', completedAt: null } as ExperimentPart
    client.setQueryData(key, [part])

    const guessed = guessPartDone(client, key, 'p1', true, () => 'now')

    expect(client.getQueryData<ExperimentPart[]>(key)?.[0]?.completedAt).toBe(
      'now',
    )

    guessed.undo()

    expect(
      client.getQueryData<ExperimentPart[]>(key)?.[0]?.completedAt,
    ).toBeNull()
  })
})
