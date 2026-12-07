import { describe, expect, it } from 'vitest'

import { readStream } from './check-live-assistant.mjs'

const sse = (...parts: object[]) =>
  parts.map((p) => `data: ${JSON.stringify(p)}\n\n`).join('')

describe('check-live-assistant readStream', () => {
  it('joins the answer text', () => {
    expect(
      readStream(
        sse(
          { type: 'text-delta', id: 'a', delta: 'rea' },
          { type: 'text-delta', id: 'a', delta: 'dy' },
          { type: 'finish' },
        ),
      ),
    ).toEqual({ text: 'ready', error: null })
  })

  it('reports the stream error', () => {
    expect(
      readStream(sse({ type: 'error', errorText: 'key rejected' })),
    ).toEqual({ text: '', error: 'key rejected' })
  })
})
