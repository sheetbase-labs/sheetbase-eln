import { describe, expect, it } from 'vitest'

import {
  deleteProjectFile,
  fetchProjectFilesPage,
  renameProjectFile,
  restoreProjectFile,
  toFileDisplayRows,
} from './-files-data'
import { createDataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'

const PROJECT = '00000000-0000-4000-8000-000000090010'

interface FileObjectFixture {
  id: string
  display_name: string
  media_type: string
  byte_size: number
  status: string
  version: number
}

interface FileRecordFixture {
  id: string
  identifier: string
  title: string
  created_by_user_id: string | null
  created_at: string
  file_objects: FileObjectFixture[]
}

function client(records: FileRecordFixture[], total = records.length) {
  const reads: URL[] = []
  const counts: URL[] = []

  const dataClient = createDataClient(async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      'http://localhost',
    )

    if (new Headers(init?.headers).has('range')) {
      counts.push(url)

      return Response.json([], {
        headers: { 'content-range': total ? `0-0/${total}` : '*/0' },
      })
    }

    reads.push(url)

    return Response.json(records)
  })

  return { dataClient, reads, counts }
}

describe('fetchProjectFilesPage', () => {
  it('reads each file with its newest version and reports the total', async () => {
    const page = await fetchProjectFilesPage(
      client(
        [
          {
            id: 'rec-1',
            identifier: 'FILE-0001',
            title: 'fallback name',
            created_by_user_id: 'gareth',
            created_at: '2026-09-24T09:00:00Z',
            file_objects: [
              {
                id: 'obj-1',
                display_name: 'old.xlsx',
                media_type: 'text/csv',
                byte_size: 10,
                status: 'active',
                version: 1,
              },
              {
                id: 'obj-2',
                display_name: 'PR-01_EXP-0142_plates1-3.xlsx',
                media_type:
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                byte_size: 219_136,
                status: 'active',
                version: 2,
              },
            ],
          },
        ],
        240,
      ).dataClient,
      PROJECT,
      1,
    )

    expect(page).toEqual({
      page: 1,
      total: 240,
      rows: [
        {
          id: 'rec-1',
          identifier: 'FILE-0001',
          name: 'PR-01_EXP-0142_plates1-3.xlsx',
          mediaType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          byteSize: 219_136,
          uploadedBy: 'gareth',
          uploadedAt: '2026-09-24T09:00:00Z',
          fileId: 'obj-2',
          version: 2,
          status: 'active',
        },
      ],
    })
  })

  it('falls back to the record title when the file has no object', async () => {
    const page = await fetchProjectFilesPage(
      client([
        {
          id: 'rec-2',
          identifier: 'FILE-0002',
          title: 'uploaded.csv',
          created_by_user_id: null,
          created_at: '2026-09-24T09:00:00Z',
          file_objects: [],
        },
      ]).dataClient,
      PROJECT,
      1,
    )

    expect(page.rows[0]).toMatchObject({
      name: 'uploaded.csv',
      byteSize: null,
      fileId: null,
    })
  })

  it('reads the requested page, bounded, and counts the whole project', async () => {
    const fixture = client([], 240)
    await fetchProjectFilesPage(fixture.dataClient, PROJECT, 2)
    expect(fixture.reads).toHaveLength(1)
    expect(fixture.reads[0].searchParams.get('limit')).toBe('25')
    expect(fixture.reads[0].searchParams.get('offset')).toBe('25')
    expect(fixture.counts).toHaveLength(1)
  })

  it('asks for deleted files only in the deleted view, and keeps them out of the other', async () => {
    const current = client([])
    const deleted = client([])
    await fetchProjectFilesPage(current.dataClient, PROJECT, 1)
    await fetchProjectFilesPage(deleted.dataClient, PROJECT, 1, 'deleted')

    expect(current.reads[0].searchParams.get('file_objects.status')).toBe(
      'in.(active,quarantined,missing)',
    )

    expect(deleted.reads[0].searchParams.get('file_objects.status')).toBe(
      'eq.deleted',
    )
  })
})

describe('file actions', () => {
  it('rename, delete and restore name the file version the row showed', async () => {
    const calls: [string, unknown][] = []

    const rpc = {
      rpc: (name: string, args: JsonObject) => {
        calls.push([name, args])

        // SAFETY: these RPCs return nothing the helpers read.
        return Promise.resolve(undefined as never)
      },
    }

    const file = { fileId: 'obj-1', version: 3 }
    await renameProjectFile(rpc, file, 'new.csv')
    await deleteProjectFile(rpc, file)
    await restoreProjectFile(rpc, file)

    expect(calls).toEqual([
      [
        'rename_file',
        {
          p_file_id: 'obj-1',
          p_expected_version: 3,
          p_display_name: 'new.csv',
        },
      ],
      ['delete_file', { p_file_id: 'obj-1', p_expected_version: 3 }],
      ['restore_file', { p_file_id: 'obj-1', p_expected_version: 3 }],
    ])
  })
})

describe('toFileDisplayRows', () => {
  it('names the uploader, never their raw id, and shows an em dash when unknown', () => {
    const rows = toFileDisplayRows(
      [
        {
          id: 'rec-1',
          identifier: 'FILE-0001',
          name: 'plates.xlsx',
          mediaType: null,
          byteSize: 1024,
          uploadedBy: '00000000-0000-4000-8000-000000000009',
          uploadedAt: '2026-09-24T09:00:00Z',
          fileId: null,
          version: null,
          status: 'active',
        },
        {
          id: 'rec-2',
          identifier: 'FILE-0002',
          name: 'notes.pdf',
          mediaType: null,
          byteSize: null,
          uploadedBy: null,
          uploadedAt: '2026-09-24T09:00:00Z',
          fileId: null,
          version: null,
          status: 'active',
        },
      ],
      (userId) =>
        userId === '00000000-0000-4000-8000-000000000009'
          ? 'Gareth P.'
          : userId,
    )

    expect(rows.map((row) => row.uploadedBy)).toEqual(['Gareth P.', '—'])
  })
})
