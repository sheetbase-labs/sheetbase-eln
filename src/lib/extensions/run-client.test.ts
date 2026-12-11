import { describe, expect, it } from 'vitest'

import { runPluginOperation } from './run-client'

function answering(...bodies: Array<[number, unknown]>): typeof fetch {
  const queue = [...bodies]

  return async () => {
    const [status, body] = queue.shift() ?? [500, { error: 'no more' }]

    return new Response(JSON.stringify(body), { status })
  }
}

describe('runPluginOperation', () => {
  it('hands back the outputs the plugin gave, so a screen can read them', async () => {
    const answer = await runPluginOperation<{ output: { salts: string[] } }>(
      { extensionKey: 'chemistry', operationId: 'describe', input: {} },
      async () => true,
      'declined',
      answering([200, { output: { formula: 'C14H11N3', salts: [] } }]),
    )

    expect(answer.output).toEqual({ formula: 'C14H11N3', salts: [] })
  })

  it('asks before a confirmed step and then returns the outputs', async () => {
    const asked: string[] = []

    const answer = await runPluginOperation<{ output: { count: number } }>(
      { extensionKey: 'chemistry', operationId: 'add-lot', input: {} },
      async (confirmation) => {
        asked.push(confirmation.name)

        return true
      },
      'declined',
      answering(
        [
          409,
          {
            confirm: { index: 0, name: 'lab.act', action: null, summary: null },
            hostResults: [],
          },
        ],
        [200, { output: { count: 2 } }],
      ),
    )

    expect(asked).toEqual(['lab.act'])
    expect(answer.output).toEqual({ count: 2 })
  })

  it('throws the plugin error', async () => {
    await expect(
      runPluginOperation(
        { extensionKey: 'chemistry', operationId: 'describe', input: {} },
        async () => true,
        'declined',
        answering([400, { error: 'That is not a structure.' }]),
      ),
    ).rejects.toThrow('That is not a structure.')
  })
})
