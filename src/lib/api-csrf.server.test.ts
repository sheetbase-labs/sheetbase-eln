import { describe, expect, it } from 'vitest'

import { enforceApiCsrf } from './api-csrf.server'

const PUBLIC = 'https://lab.example.com'

const req = (
  method: string,
  path: string,
  headers: Record<string, string> = {},
) => new Request(`https://lab.example.com${path}`, { method, headers })

describe('enforceApiCsrf', () => {
  it('rejects a cross-origin cookie-authenticated mutation', () => {
    const res = enforceApiCsrf(
      req('POST', '/api/db/rpc/create_project', {
        cookie: 's=1',
        origin: 'https://evil.example',
      }),
      PUBLIC,
    )

    expect(res?.status).toBe(403)
  })

  it('rejects Sec-Fetch-Site cross-site', () => {
    const res = enforceApiCsrf(
      req('POST', '/api/db/rpc/x', {
        cookie: 's=1',
        origin: PUBLIC,
        'sec-fetch-site': 'cross-site',
      }),
      PUBLIC,
    )

    expect(res?.status).toBe(403)
  })

  it('allows a same-origin mutation', () => {
    expect(
      enforceApiCsrf(
        req('POST', '/api/db/rpc/x', { cookie: 's=1', origin: PUBLIC }),
        PUBLIC,
      ),
    ).toBeNull()
  })

  it('checks Referer when Origin is absent', () => {
    expect(
      enforceApiCsrf(
        req('POST', '/api/x', {
          cookie: 's=1',
          referer: `${PUBLIC}/page`,
        }),
        PUBLIC,
      ),
    ).toBeNull()
    expect(
      enforceApiCsrf(
        req('POST', '/api/x', {
          cookie: 's=1',
          referer: 'https://evil.example/page',
        }),
        PUBLIC,
      )?.status,
    ).toBe(403)
  })

  it('allows bearer-authenticated requests without Origin', () => {
    expect(
      enforceApiCsrf(
        req('POST', '/api/db/rpc/x', {
          authorization: 'Bearer t',
          cookie: 's=1',
        }),
        PUBLIC,
      ),
    ).toBeNull()
  })

  it('allows cookie-less requests, safe methods and exempt prefixes', () => {
    expect(enforceApiCsrf(req('POST', '/api/x'), PUBLIC)).toBeNull()
    expect(
      enforceApiCsrf(req('GET', '/api/events', { cookie: 's=1' }), PUBLIC),
    ).toBeNull()

    for (const path of [
      '/api/auth/sign-in/email',
      '/api/wopi/files/123/contents',
      '/api/pipelines/webhook/abc',
      '/api/parsers/x',
    ]) {
      expect(
        enforceApiCsrf(
          req('POST', path, { cookie: 's=1', origin: 'https://evil.example' }),
          PUBLIC,
        ),
      ).toBeNull()
    }
  })

  it('rejects cookie requests with no provenance headers', () => {
    expect(
      enforceApiCsrf(
        req('POST', '/api/plugins/install', { cookie: 's=1' }),
        PUBLIC,
      )?.status,
    ).toBe(403)
  })
})
