import { createServer } from 'node:http'

import { z } from 'zod'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ConnectorEndpointError,
  allowPrivateHosts,
  isPublicIpAddress,
  resolveSafeOutboundHost,
  safeOutboundFetch,
  validateConnectorEndpointUrl,
  validateConnectorHost,
} from './host-policy.server'
import {
  parsePostgresConfig,
  parseS3Config,
  quoteIdentifier,
} from './config-validation'
import { ConnectorExecutionError } from './errors'

function withEnv(
  values: Record<string, string | undefined>,
  run: () => void,
): void {
  const previous: Record<string, string | undefined> = {}

  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key]

    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }

  try {
    run()
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

afterEach(() => {
  delete process.env['CONNECTOR_HOST_ALLOWLIST']
  delete process.env['CONNECTOR_ALLOW_PRIVATE_HOSTS']
})

describe('private host default', () => {
  it.each([
    [{ SHEETBASE_ENV: 'production', NODE_ENV: undefined }, false],
    [{ SHEETBASE_ENV: 'staging', NODE_ENV: undefined }, false],
    [{ SHEETBASE_ENV: undefined, NODE_ENV: 'production' }, false],
    [{ SHEETBASE_ENV: 'development', NODE_ENV: undefined }, true],
    [{ SHEETBASE_ENV: 'test', NODE_ENV: undefined }, true],
  ])('with %j allows private hosts: %s', (environment, expected) => {
    withEnv(
      { ...environment, CONNECTOR_ALLOW_PRIVATE_HOSTS: undefined },
      () => {
        expect(allowPrivateHosts()).toBe(expected)
      },
    )
  })

  it('honours an explicit opt in or opt out', () => {
    withEnv(
      { SHEETBASE_ENV: 'production', CONNECTOR_ALLOW_PRIVATE_HOSTS: 'true' },
      () => {
        expect(allowPrivateHosts()).toBe(true)
        expect(validateConnectorEndpointUrl('http://10.0.0.5').hostname).toBe(
          '10.0.0.5',
        )
      },
    )
    withEnv(
      { SHEETBASE_ENV: 'development', CONNECTOR_ALLOW_PRIVATE_HOSTS: 'false' },
      () => {
        expect(allowPrivateHosts()).toBe(false)
      },
    )
  })

  it.each([
    'http://[::1]/',
    'http://[fd00:ec2::254]/',
    'http://[fe80::1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:127.0.0.1]/',
    'http://169.254.169.254/',
    'http://metadata.google.internal/',
    'http://localhost/',
    'http://app.localhost/',
  ])('refuses %s when private hosts are denied', (url) => {
    withEnv({ CONNECTOR_ALLOW_PRIVATE_HOSTS: 'false' }, () => {
      expect(() => validateConnectorEndpointUrl(url)).toThrow(
        ConnectorEndpointError,
      )
    })
  })

  it.each(['[::1]', '::1', '[fd00:ec2::254]', '[fe80::1]', 'localhost'])(
    'refuses database host %s when private hosts are denied',
    (host) => {
      withEnv({ CONNECTOR_ALLOW_PRIVATE_HOSTS: 'false' }, () => {
        expect(() => validateConnectorHost(host, 5432)).toThrow(
          ConnectorEndpointError,
        )
      })
    },
  )

  it('classifies public and non-public addresses', () => {
    expect(isPublicIpAddress('93.184.216.34')).toBe(true)
    expect(isPublicIpAddress('2606:4700:4700::1111')).toBe(true)
    expect(isPublicIpAddress('10.0.0.1')).toBe(false)
    expect(isPublicIpAddress('[::1]')).toBe(false)
    expect(isPublicIpAddress('::ffff:127.0.0.1')).toBe(false)
    expect(isPublicIpAddress('example.org')).toBe(false)
  })
})

describe('resolveSafeOutboundHost', () => {
  it('pins a public answer', async () => {
    const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }])

    await expect(
      resolveSafeOutboundHost('example.org', { allowPrivate: false, lookup }),
    ).resolves.toEqual({ address: '93.184.216.34', family: 4 })
  })

  it('refuses a private answer', async () => {
    const lookup = vi.fn(async () => [{ address: '10.0.0.7', family: 4 }])

    await expect(
      resolveSafeOutboundHost('example.org', { allowPrivate: false, lookup }),
    ).rejects.toBeInstanceOf(ConnectorEndpointError)
  })

  it('refuses mixed public and private answers', async () => {
    const lookup = vi.fn(async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ])

    await expect(
      resolveSafeOutboundHost('example.org', { allowPrivate: false, lookup }),
    ).rejects.toBeInstanceOf(ConnectorEndpointError)
  })

  it('refuses metadata answers even when private hosts are allowed', async () => {
    const lookup = vi.fn(async () => [
      { address: '169.254.169.254', family: 4 },
    ])

    await expect(
      resolveSafeOutboundHost('example.org', { allowPrivate: true, lookup }),
    ).rejects.toBeInstanceOf(ConnectorEndpointError)
  })

  it('does not look up IP literals', async () => {
    const lookup = vi.fn(async () => [])

    await expect(
      resolveSafeOutboundHost('[2606:4700:4700::1111]', {
        allowPrivate: false,
        lookup,
      }),
    ).resolves.toEqual({ address: '2606:4700:4700::1111', family: 6 })
    expect(lookup).not.toHaveBeenCalled()
  })
})

describe('connector endpoint URL policy', () => {
  it('accepts http(s) endpoints', () => {
    expect(
      validateConnectorEndpointUrl('https://s3.example.com').hostname,
    ).toBe('s3.example.com')
    expect(validateConnectorEndpointUrl('http://127.0.0.1:9000').hostname).toBe(
      '127.0.0.1',
    )
  })

  it('rejects non-http protocols, credentials and malformed URLs', () => {
    expect(() => validateConnectorEndpointUrl('file:///etc/passwd')).toThrow(
      ConnectorEndpointError,
    )
    expect(() =>
      validateConnectorEndpointUrl('https://key:secret@s3.example.com'),
    ).toThrow(/credentials/i)
    expect(() => validateConnectorEndpointUrl('not a url')).toThrow(
      ConnectorEndpointError,
    )
  })

  it('enforces the optional host allowlist', () => {
    withEnv(
      { CONNECTOR_HOST_ALLOWLIST: 's3.example.com,*.internal.test' },
      () => {
        expect(
          validateConnectorEndpointUrl('https://s3.example.com').hostname,
        ).toBe('s3.example.com')
        expect(
          validateConnectorEndpointUrl('https://minio.internal.test').hostname,
        ).toBe('minio.internal.test')
        expect(() =>
          validateConnectorEndpointUrl('https://s3.other.com'),
        ).toThrow(/allowlist/i)
      },
    )
  })

  it('can refuse private destinations explicitly', () => {
    withEnv({ CONNECTOR_ALLOW_PRIVATE_HOSTS: 'false' }, () => {
      expect(() =>
        validateConnectorEndpointUrl('http://127.0.0.1:9000'),
      ).toThrow(/private/i)
      expect(() => validateConnectorEndpointUrl('http://10.1.2.3')).toThrow(
        /private/i,
      )
    })
  })

  it('validates database hosts and ports', () => {
    validateConnectorHost('db.internal.test', 5432)
    validateConnectorHost('localhost', 5432)
    expect(() => validateConnectorHost('bad host', 5432)).toThrow(
      ConnectorEndpointError,
    )
    expect(() => validateConnectorHost('db.internal.test', 0)).toThrow(
      ConnectorEndpointError,
    )
    expect(() => validateConnectorHost('db.internal.test', 99999)).toThrow(
      ConnectorEndpointError,
    )
  })
})

const portSchema = z.object({ port: z.number() })

describe('safeOutboundFetch', () => {
  async function withServer(
    run: (base: string) => Promise<void>,
  ): Promise<void> {
    const server = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: 'http://127.0.0.2/' })
        res.end()

        return
      }

      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'text/plain' })
        res.end(
          `${req.method} ${Buffer.concat(chunks).toString('utf8').length}`,
        )
      })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

    try {
      await run(`http://127.0.0.1:${portSchema.parse(server.address()).port}`)
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  }

  it('refuses a private destination when private hosts are denied', async () => {
    await withServer(async (base) => {
      await expect(
        safeOutboundFetch(`${base}/`, { allowPrivate: false }),
      ).rejects.toBeInstanceOf(ConnectorEndpointError)
    })
  })

  it('sends string and form bodies to a permitted destination', async () => {
    await withServer(async (base) => {
      const text = await safeOutboundFetch(`${base}/`, {
        method: 'POST',
        body: 'hello',
        allowPrivate: true,
      })

      expect(await text.text()).toBe('POST 5')

      const form = new FormData()
      form.set('a', 'b')

      const sent = await safeOutboundFetch(`${base}/`, {
        method: 'POST',
        body: form,
        allowPrivate: true,
      })

      expect(sent.status).toBe(200)
    })
  })

  it('never follows redirects', async () => {
    await withServer(async (base) => {
      await expect(
        safeOutboundFetch(`${base}/redirect`, { allowPrivate: true }),
      ).rejects.toThrow(/redirects/i)
    })
  })

  it('refuses http when https is required and caps the response', async () => {
    await withServer(async (base) => {
      await expect(
        safeOutboundFetch(`${base}/`, {
          allowPrivate: true,
          requireHttps: true,
        }),
      ).rejects.toBeInstanceOf(ConnectorEndpointError)
      await expect(
        safeOutboundFetch(`${base}/`, {
          allowPrivate: true,
          maxResponseBytes: 2,
        }),
      ).rejects.toThrow()
    })
  })
})

describe('S3 connector config', () => {
  it('normalises prefixes to folder form and keeps endpoint settings', () => {
    const source = parseS3Config({
      adapter: 's3',
      endpoint: 'https://minio.internal.test',
      bucket: 'exports',
      prefix: 'data',
      forcePathStyle: true,
    })

    expect(source.bucket).toBe('exports')
    expect(source.prefix).toBe('data/')
    expect(source.endpoint).toBe('https://minio.internal.test')
    expect(source.forcePathStyle).toBe(true)
    expect(
      parseS3Config({
        bucket: ' exports ',
        endpoint: 42,
        prefix: null,
        region: false,
      }),
    ).toEqual({
      bucket: 'exports',
      endpoint: undefined,
      region: undefined,
      prefix: undefined,
      forcePathStyle: false,
    })
  })

  it('refuses invalid buckets and credential-bearing endpoints', () => {
    expect(() => parseS3Config({ bucket: '' })).toThrow(ConnectorExecutionError)
    expect(() => parseS3Config({ bucket: 'ok', endpoint: 'ftp://x' })).toThrow(
      ConnectorEndpointError,
    )
    expect(() =>
      parseS3Config({ bucket: 'ok', endpoint: 'https://u:p@h' }),
    ).toThrow(/credentials/i)
  })
})

describe('PostgreSQL connector config + identifiers', () => {
  it('accepts a valid non-secret config', () => {
    const source = parsePostgresConfig({
      adapter: 'postgres',
      host: 'db.internal.test',
      port: 5432,
      database: 'warehouse',
      sslMode: 'require',
      allowedSchemas: ['public'],
    })

    expect(source.host).toBe('db.internal.test')
    expect(source.sslMode).toBe('require')
    expect(
      parsePostgresConfig({
        host: ' db.internal.test ',
        port: '5432',
        database: ' warehouse ',
        allowedSchemas: ['lims', 42, 'bad name', ''],
        allowedTables: ['lims.readings', false, 'readings', 'lims.bad table'],
      }),
    ).toEqual({
      host: 'db.internal.test',
      port: 5432,
      database: 'warehouse',
      sslMode: 'disable',
      allowedSchemas: ['lims'],
      allowedTables: ['lims.readings'],
    })
  })

  it('refuses malformed hosts, ports and ssl modes', () => {
    expect(() =>
      parsePostgresConfig({ host: '', port: 5432, database: 'd' }),
    ).toThrow()
    expect(() =>
      parsePostgresConfig({ host: 'db', port: 'x', database: 'd' }),
    ).toThrow()
    expect(() =>
      parsePostgresConfig({
        host: 'db',
        port: 5432,
        database: 'd',
        sslMode: 'nope',
      }),
    ).toThrow()
  })

  it('never accepts a DSN or secret in the non-secret config', () => {
    expect(() =>
      parsePostgresConfig({
        host: 'user:pass@db.internal.test',
        port: 5432,
        database: 'd',
      }),
    ).toThrow(ConnectorEndpointError)
  })

  it('quotes plain identifiers and refuses everything else', () => {
    expect(quoteIdentifier('public')).toBe('"public"')
    expect(quoteIdentifier('measurements_2026')).toBe('"measurements_2026"')
    expect(() => quoteIdentifier('bad name')).toThrow()
    expect(() => quoteIdentifier('x"; DROP TABLE users; --')).toThrow()
    expect(() => quoteIdentifier('schema.table')).toThrow()
  })
})
