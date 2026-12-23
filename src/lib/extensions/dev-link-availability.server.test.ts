import { describe, expect, it } from 'vitest'

import { liveLinkRefused } from './dev-link-availability.server'
import type { LiveLinkSetting } from './dev-link-availability.server'

const ask = (host: string, extra: Record<string, string> = {}) =>
  new Request('http://app.test/api/plugins/dev-link', {
    headers: { host, ...extra },
  })

const here: LiveLinkSetting = {
  signsEveryoneIn: true,
  thisMachine: true,
  appUrl: 'http://localhost:3000',
}

describe('where the live link is refused', () => {
  it('never refuses an install with real sign-in', () => {
    expect(
      liveLinkRefused(ask('sheetbase.dev'), {
        ...here,
        signsEveryoneIn: false,
        thisMachine: false,
      }),
    ).toBe(false)
  })

  it('refuses an install that signs everyone in, unless the machine owner said otherwise', () => {
    expect(
      liveLinkRefused(ask('localhost:3000'), { ...here, thisMachine: false }),
    ).toBe(true)
  })

  it('allows a developer’s own machine that asked for it', () => {
    expect(liveLinkRefused(ask('localhost:3000'), here)).toBe(false)
    expect(liveLinkRefused(ask('127.0.0.1:3000'), here)).toBe(false)
  })

  it('refuses the public demo even if the setting were copied there', () => {
    const demo = {
      ...here,
      appUrl: 'https://sheetbase.dev',
    }

    expect(liveLinkRefused(ask('sheetbase.dev'), demo)).toBe(true)
    expect(liveLinkRefused(ask('localhost'), demo)).toBe(true)
  })

  it('refuses a request that names another machine or came through a proxy', () => {
    expect(liveLinkRefused(ask('192.168.1.20:3000'), here)).toBe(true)
    expect(liveLinkRefused(ask('lab.example'), here)).toBe(true)

    expect(
      liveLinkRefused(
        ask('localhost:3000', { 'x-forwarded-host': 'sheetbase.dev' }),
        here,
      ),
    ).toBe(true)
  })
})
