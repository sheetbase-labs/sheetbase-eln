import type { Pool } from 'pg'
import { describe, expect, it } from 'vitest'

import {
  backupTargetInput,
  backupTargetStorage,
  describeTargetError,
} from './backup-target.server'

describe('describeTargetError', () => {
  it('says what a refusal means without the service’s own words', () => {
    const denied = Object.assign(new Error('UnknownError'), {
      name: 'AccessDenied',
    })

    expect(describeTargetError(denied)).toContain('refused these keys')
    expect(describeTargetError(new Error('UnknownError'), 403)).toContain(
      'refused these keys',
    )
    expect(
      describeTargetError(new Error('The request signature is wrong'), 401),
    ).toContain('access key or secret')
    expect(
      describeTargetError(
        Object.assign(new Error('x'), { name: 'NoSuchBucket' }),
      ),
    ).toContain('does not exist')
    expect(
      describeTargetError(new Error('connect ECONNREFUSED 10.0.0.1')),
    ).toContain('Could not reach')
  })

  it('never passes a long message through whole', () => {
    expect(
      describeTargetError(new Error('x'.repeat(500))).length,
    ).toBeLessThanOrEqual(200)
  })
})

describe('backupTargetInput', () => {
  const ok = {
    bucket: 'lab-backups',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 's3cr3t',
  }

  it('fills in a region, an empty folder and path-style addressing', () => {
    expect(backupTargetInput.parse(ok)).toMatchObject({
      region: 'us-east-1',
      prefix: '',
      pathStyle: true,
    })
  })

  it('keeps an existing secret when none is sent', () => {
    expect(
      backupTargetInput.parse({ ...ok, secretAccessKey: undefined })
        .secretAccessKey,
    ).toBeUndefined()
  })

  it('refuses a bucket with spaces, an endpoint that is not http(s) and a folder with symbols', () => {
    expect(
      backupTargetInput.safeParse({ ...ok, bucket: 'my bucket' }).success,
    ).toBe(false)
    expect(
      backupTargetInput.safeParse({ ...ok, endpoint: 'ftp://host.example' })
        .success,
    ).toBe(false)
    expect(backupTargetInput.safeParse({ ...ok, prefix: 'a b?' }).success).toBe(
      false,
    )
    expect(
      backupTargetInput.safeParse({
        ...ok,
        endpoint: 'https://s3.example.test',
      }).success,
    ).toBe(true)
  })
})

describe('backupTargetStorage', () => {
  const failing = (code: string): Pick<Pool, 'query'> => ({
    query: () => Promise.reject(Object.assign(new Error('failed'), { code })),
  })

  it('has no target in a database from before targets existed', async () => {
    await expect(backupTargetStorage(failing('42P01'), 'w')).resolves.toBeNull()
  })

  it('still reports any other database error', async () => {
    await expect(backupTargetStorage(failing('08006'), 'w')).rejects.toThrow(
      'failed',
    )
  })
})
